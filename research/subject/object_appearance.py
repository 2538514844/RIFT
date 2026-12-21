"""Optional local semantic evidence. Never produces pixels or ownership alone.

Two views of each independently segmented object compare how it looks
in isolation and at its point of contact. The text bank covers common
categories as well as false alternatives. Geometry and motion remain
available on installations without the neural refinement pack.
"""
from dataclasses import dataclass
import os
from pathlib import Path
import sys

import cv2
import numpy as np
from PIL import Image

from matte_motion import bgr8


PROMPTS = {
    'blade': 'a sword|a weapon held in a hand|a dagger or a blade|a wooden sword',
    'tool': 'a pickaxe|a bow and arrow|a small hand tool|a hammer|a held item',
    'block': 'a cube|a square block|a small box|a building block held in a hand',
    'racket': 'a tennis racket|a sports racket|a badminton racket',
    'stick': 'a hockey stick|a baseball bat|a lacrosse stick|a golf club|a ski pole',
    'bag': 'a backpack|a bag carried on the back|a handbag',
    'board': 'a skateboard|a snowboard|a longboard|a surfboard|a scooter',
    'gear': 'an accessory|a carried object|a shield|a ribbon|a camera|a musical instrument',
    'portable': 'a cellphone|a book|a cup|a bottle|a handbag|an umbrella|a suitcase|a flag',
    'weapon': 'a firearm|a rifle|a spear|a wand|a staff|an axe|a gun|a crossbow',
    'worn': 'a hat|a helmet|a pair of glasses|a scarf|a necklace|a watch|a glove',
    'hand': 'a human hand|a hand and fingers|a clenched fist|fingers|a wrist',
    'body': 'a body part|part of a person|an arm|a shoulder|a leg|a foot|a face|an eye|a head',
    'clothes': 'a shoe|a sneaker|a jacket|a shirt|a sleeve|a boot|pants|hair',
    'scene': 'a building|part of a wall|a patch of ground|a tree|a stripe in the background|'
             'a shadow|the sky|a floor|a crowd',
    'ui': 'text|an icon|a logo|a heart|a floating name|a label|a word|a number'
}
NEGATIVE = {'hand', 'body', 'clothes', 'scene', 'ui'}


@dataclass(frozen=True)
class Hint:
    kind: str
    score: float
    margin: float
    same: bool

    @property
    def supported(self):
        if self.kind in NEGATIVE or self.margin < .8 or not self.same:
            return False
        if self.kind == 'block':
            return self.score > -2.6 and self.margin > 1.9
        if self.kind in ('worn', 'portable', 'gear'):
            return self.score > -3.8 and self.margin > 1.8
        return self.score > -5.2

    @property
    def rejected(self):
        return self.kind in NEGATIVE and self.score > -6 and self.margin < -.75


def enable(pack):
    """Only import packages installed next to the fixed local models."""
    lib = str(pack/'lib')
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
    if lib not in sys.path:
        sys.path.insert(0, lib)


def local_pack(models):
    if not models:
        return None
    folder = Path(models).parent/'precision'
    if not (folder/'complete.txt').is_file():
        return None
    enable(folder)
    return folder


def prompt_list():
    return [(key, 'this is a photo of '+word) for key, phrases in PROMPTS.items()
            for word in phrases.split('|')]


def prepare_bank(folder, source):
    """Precompute fixed text features at install time; ship only the image network."""
    enable(folder)
    import torch
    import sentencepiece
    from safetensors.torch import save_file
    from transformers import SiglipModel
    sp = sentencepiece.SentencePieceProcessor(model_file=str(source/'tokenizer.model'))
    tokens = []
    for _, sentence in prompt_list():
        ids = sp.encode(sentence)+[sp.eos_id()]
        tokens.append(ids+[sp.pad_id()]*(64-len(ids)))
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    with torch.inference_mode():
        model = SiglipModel.from_pretrained(source, local_files_only=True, use_safetensors=True).eval()
        features = []
        for n in range(0,len(tokens),12):
            rows = model.get_text_features(torch.tensor(tokens[n:n+12]))
            features.append(torch.nn.functional.normalize(rows, dim=1))
        output = folder/'objects'
        output.mkdir(exist_ok=True)
        model.config.vision_config.save_pretrained(output)
        weights = {k:v.contiguous() for k,v in model.state_dict().items() if k.startswith('vision_model.')}
        save_file(weights, str(output/'model.safetensors'), metadata={'format':'pt'})
        save_file(dict(queries=torch.cat(features)*model.logit_scale.exp(), bias=model.logit_bias),
                  str(output/'queries.safetensors'))


def patches(image, mask):
    x, y, w, h = cv2.boundingRect(mask.view(np.uint8))
    for pad, hide in ((1.3, .94), (1.75, .38)):
        n = max(5, round(max(w,h)*pad))
        l, t = x+w//2-n//2, y+h//2-n//2
        a, b = max(0,l), max(0,t)
        sl = np.s_[b:t+n, a:l+n]
        frame = bgr8(image[sl])
        isolated = cv2.addWeighted(frame, 1-hide, frame, 0., 128*hide)
        isolated[mask[sl]] = frame[mask[sl]]
        tile = np.full((n,n,3), 128, np.uint8)
        tile[b-t:b-t+len(frame),a-l:a-l+frame.shape[1]] = isolated
        rgb = Image.fromarray(tile[:,:,::-1])
        yield np.asarray(rgb.resize((224, 224), Image.Resampling.BILINEAR))


def interpret(logits):
    words = [k for k, _ in prompt_list()]
    categories = list(PROMPTS)
    scores = np.stack([logits[:, np.array(words) == kind].max(1) for kind in categories], axis=1)
    avg = scores.mean(0)
    k = int(avg.argmax())
    minus = np.array([s in NEGATIVE for s in categories])
    margin = avg[~minus].max()-avg[minus].max()
    same = np.all(scores[:, k] >= scores[:, minus].max(1)-.75)
    return Hint(categories[k], float(avg[k]), float(margin), bool(same))


class ObjectReader:
    def __init__(self, pack, device):
        self.pack, self.device = pack, device
        self.net = None

    def __call__(self, frame, regions):
        if not regions:
            return []
        import torch
        if self.net is None:
            from safetensors.torch import load_file
            from transformers import SiglipVisionModel
            folder = self.pack/'objects'
            self.net = SiglipVisionModel.from_pretrained(folder, local_files_only=True,
                                                         use_safetensors=True).eval().to(self.device)
            bank = load_file(str(folder/'queries.safetensors'))
            self.queries = bank['queries'].to(self.device)
            self.bias = bank['bias'].to(self.device)
            if len(self.queries) != len(prompt_list()):
                raise ValueError('附属物模型版本已变更，请重新准备精修包')
        results = []
        with torch.inference_mode():
            for k in range(0, len(regions), 5):
                images = np.stack([v for m in regions[k:k+5] for v in patches(frame, m)])
                tiles = torch.as_tensor(images, device=self.device, dtype=torch.float32).permute(0,3,1,2)
                output = self.net(pixel_values=tiles/127.5-1).pooler_output
                z = torch.nn.functional.normalize(output, dim=1)
                scores = (z @ self.queries.T+self.bias).cpu().numpy()
                results.extend(interpret(p) for p in scores.reshape(-1,2,len(self.queries)))
        return results
