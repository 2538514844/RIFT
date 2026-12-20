"""Independent Cutie passes. Context guides native-pixel detail windows.

There is never more than one permanent reference per pass. A low-confidence
correction therefore cannot overwrite the only clean memory of the subject.
"""
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
import torch

from source_frames import model_rgb8, native_crop


def load_cutie(checkpoint, config_dir, device='cuda', size='small'):
    from omegaconf import OmegaConf
    from cutie.model.cutie import CUTIE
    from cutie.model.utils import resnet
    cfg = OmegaConf.load(Path(config_dir) / 'eval_config.yaml')
    cfg.model = OmegaConf.load(Path(config_dir) / 'model/base.yaml')
    if size == 'small':
        cfg.model = OmegaConf.merge(cfg.model, OmegaConf.load(Path(config_dir) / 'model/small.yaml'))
    elif size != 'base':
        raise ValueError('Unknown Cutie model')
    cfg.mem_every = 4
    cfg.use_long_term = False
    cfg.max_mem_frames = 5

    # Cutie initializes the backbone from the internet even if a full
    # checkpoint is supplied. Strict loading below supplies every parameter.
    def local_only(fn):
        def create(*a, **kw):
            return fn(*a, **{**kw, 'pretrained': False})
        return create
    with patch.object(resnet, 'resnet18', local_only(resnet.resnet18)), \
            patch.object(resnet, 'resnet50', local_only(resnet.resnet50)):
        net = CUTIE(cfg)
    params = torch.load(str(checkpoint), map_location='cpu', weights_only=True)
    net.load_state_dict(params, strict=True)
    return net.to(device).eval()


def context_size(w, h, maximum=480):
    scale = min(1., maximum / min(w, h), (420000 / (h*w)) ** .5)
    return max(16, round(w * scale)), max(16, round(h * scale))


def center(prob):
    y, x = np.where(prob >= .5)
    if not len(x):
        return None
    return (float(np.median(x)), float(np.median(y)),
            float(max(x.max() - x.min() + 1, y.max() - y.min() + 1)))


@torch.inference_mode()
def compete(net, source, start, stop, instances):
    """Track separated hypotheses together so they must compete for pixels.

    Unlike independent tracking, multiple instances cannot all take the
    same foreground when they meet. Only the final frame is read back.
    """
    from cutie.inference.inference_core import InferenceCore
    w, h = source.w, source.h
    size = context_size(w, h)
    labels = np.zeros((h, w), np.uint8)
    for k, instance in enumerate(instances, 1):
        labels[instance] = k
    matte = cv2.resize(labels, size, interpolation=cv2.INTER_NEAREST_EXACT)
    if np.bincount(matte.ravel(), minlength=len(instances)+1)[1:].min() < 12:
        return None
    core = InferenceCore(net, net.cfg.copy())
    device = next(net.parameters()).device
    step = 1 if start < stop else -1
    for i in range(start, stop+step, step):
        rgb = model_rgb8(cv2.resize(source[i], size, interpolation=cv2.INTER_AREA))
        tensor = torch.from_numpy(rgb).to(device).permute(2, 0, 1).float()/255.
        if i == start:
            p = core.step(tensor, torch.from_numpy(matte).to(device),
                          objects=list(range(1, len(instances)+1)))
        else:
            p = core.step(tensor)
    logits = p[1:].cpu().numpy()
    if len(logits) != len(instances) or not np.isfinite(logits).all():
        return None
    return [cv2.resize(prob, (w, h), interpolation=cv2.INTER_LINEAR) for prob in logits]


def smooth_path(centers, w, h):
    """Use a short median to suppress outliers and bridge temporary gaps."""
    order = sorted(centers)
    valid = [i for i in order if centers[i] is not None]
    if not valid:
        return {}
    coords = np.array([centers[i] for i in valid])
    path = np.column_stack([np.interp(order, valid, v) for v in coords.T])
    path[:, 0] = path[:, 0].clip(0, w-1)
    path[:, 1] = path[:, 1].clip(0, h-1)
    return {i: np.median(path[max(0, j-2):j+3], axis=0)
            for j, i in enumerate(order)}


@torch.inference_mode()
def propagate(net, source, order, seed, *, windows=None, side=576, context=480,
              interval=4, cancel=lambda: None):
    """Yield (native frame, left, top, unquantized probabilities).

    The context pass sees the full field of view. Detail passes use only
    integer-indexed source pixels. The two never read each other's images.
    """
    from cutie.inference.inference_core import InferenceCore
    if seed.dtype != np.bool_ or seed.shape != (source.h, source.w) or not seed.any():
        raise ValueError('起始轮廓需要与原片等大且非空')
    cfg = net.cfg.copy()
    cfg.mem_every = interval
    core = InferenceCore(net, cfg)
    device = next(net.parameters()).device
    for j, i in enumerate(order):
        cancel()
        raw = source[i]
        h, w = raw.shape[:2]
        if windows is not None:
            pos = windows[i][:2]
            part, (l, t) = native_crop(raw, pos, side)
            a, b = part.shape[:2]
            rgb = model_rgb8(part)
            if j == 0:
                matte = seed[t:t+a, l:l+b]
        else:
            l, t = 0, 0
            a, b = h, w
            size = context_size(w, h, context)
            rgb = model_rgb8(cv2.resize(raw, size, interpolation=cv2.INTER_AREA))
            if j == 0:
                matte = cv2.resize(seed.view(np.uint8), size, interpolation=cv2.INTER_NEAREST_EXACT)
        tensor = torch.from_numpy(rgb).to(device).permute(2, 0, 1).float() / 255.
        if j == 0:
            if not matte.any():
                raise ValueError('目标在当前尺度不可见，请另选较清晰的帧')
            prompt = torch.from_numpy(matte.astype(np.uint8)).to(device)
            prob = core.step(tensor, prompt, objects=[1])
        else:
            prob = core.step(tensor)
        pred = prob[1].cpu().numpy()
        if pred.shape != (a, b):
            pred = cv2.resize(pred, (b, a), interpolation=cv2.INTER_LINEAR)
        if not np.isfinite(pred).all():
            raise ValueError(f'第 {i} 帧的跟踪结果无效')
        yield i, l, t, pred
