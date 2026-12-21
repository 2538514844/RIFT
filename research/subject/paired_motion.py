"""Short native-view dual-instance tracks with no feedback into the tracker."""
from dataclasses import dataclass

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from matte_motion import crop_box, region
from resolve import iou
from revisit_views import continuous
from source_frames import model_rgb8, native_crop


@dataclass
class Pair:
    origin: tuple
    shape: tuple
    codes: tuple

    def read(self, roi):
        """Read joint probabilities into the requested native bounds."""
        x, y, r, b = roi
        u, v = self.origin
        h, w = self.shape
        data = np.zeros((len(self.codes), b-y, r-x), np.uint8)
        l, t, e, f = max(x, u), max(y, v), min(r, u+w), min(b, v+h)
        if l < e and t < f:
            for k, code in enumerate(self.codes):
                if code:
                    data[k, t-y:f-y, l-x:e-x] = unpack_alpha(
                        code, self.shape)[t-v:f-v, l-u:e-u]
        return data


def crop(origin, planes):
    """Keep enough dynamic range to reject ties, discard the unobserved field."""
    active = np.any(planes > .055, axis=0)
    box = crop_box(active)
    if box is None:
        return None
    sl = region(box)
    codes = []
    for layer in planes:
        a = np.rint(layer[sl]*255).clip(0, 255).astype(np.uint8)
        a[a < 12] = 0
        a[a > 243] = 255
        codes.append(pack_alpha(a))
    return Pair((origin[0]+box[0], origin[1]+box[1]), a.shape, tuple(codes))


def dual(net, source, path, side, index, stop, labels, size):
    """Use one joint label space. The two labels cannot occupy the same pixel."""
    from cutie.inference.inference_core import InferenceCore
    import torch
    core = InferenceCore(net, net.cfg.copy())
    device = next(net.parameters()).device
    step = 1 if stop >= index else -1
    for i in range(index, stop+step, step):
        tile, (x, y) = native_crop(source[i], path[i][:2], side)
        tensor = torch.from_numpy(model_rgb8(tile)).to(device).permute(2, 0, 1).float()/255.
        if i == index:
            h, w = tile.shape[:2]
            seed = labels[y:y+h, x:x+w].copy()
            if np.bincount(seed.ravel(), minlength=len(size))[1:].min() < 12:
                return
            scores = core.step(tensor, torch.from_numpy(seed).to(device),
                               objects=list(range(1, len(size))))
        else:
            scores = core.step(tensor)
        planes = scores[1:].cpu().numpy()
        if (len(planes) != len(size)-1 or not np.isfinite(planes).all() or
                planes.shape[1:] != tile.shape[:2]):
            return
        yield i, crop((x, y), planes)


@dataclass
class Track:
    proposal: object
    labels: list

    def at(self, i, roi):
        values = [m[i].read(roi) for m in self.labels if m.get(i) is not None]
        if len(values) != 2:
            return None
        return values


def paths(data, shape):
    from propagate import smooth_path
    return smooth_path({i:(*p.center, p.span) for i, p in data.items()}, shape[1], shape[0])


def track(net, source, data, path, proposal, base, pulse=lambda: None):
    pin = proposal.frame
    mode = proposal.mode
    bound = {'split': 1.65, 'branch': 1.4, 'object': 2.45, 'outside': .60, 'recover': .30}[mode]
    low, high = continuous(data, pin, max(9, round(bound*source.fps)))
    if high-low < 4:
        return None
    body = base >= 128
    labels = body.view(np.uint8).copy()
    if proposal.code:
        instance = unpack_alpha(proposal.code, base.shape) >= 128
        if mode == 'split':
            labels[body & ~instance] = 2
        else:
            labels[instance] = 2
    sizes = np.bincount(labels.ravel())
    if len(sizes) < 2 or (proposal.code and len(sizes) < 3) or min(sizes[1:]) < 22:
        return None
    # Cover the original silhouette as well as an external observation.
    span = np.percentile([data[j].span for j in range(low, high+1)], 88)
    px, py = path[pin][:2]
    x, y, r, b = crop_box(labels)
    reach = max(px-x, py-y, r-px, b-py)
    ceiling = min(800, source.w, source.h)
    small = max(224, int(np.ceil(max(reach*2.08, span*1.52)/16))*16)
    large = min(ceiling, max(small+80, int(round(2.4*span/32))*32))
    small = min(small, large-48)
    if small < 144 or 2*reach > small+1:
        return None
    result = []
    for side in (large, small):
        store = {}
        for edge in (high, low):
            if pin == edge:
                continue
            empty = 0
            for i, pair in dual(net, source, path, side, pin, edge, labels, sizes):
                if pair:
                    store[i] = pair
                # A vanishing object is never propagated through an extended
                # occlusion. Its reappearance needs a fresh proposal.
                empty = empty+1 if pair is None or not all(pair.codes) else 0
                if empty >= max(3, round(.10*source.fps)):
                    break
                if (i-pin) % 8 == 0:
                    pulse()
        if len(store) < 3:
            return None
        result.append(store)
    return Track(proposal, result)


def consensus(values, channel):
    """Return foreground votes, coverage agreement and rejected disagreements."""
    left, right = values[0][channel], values[1][channel]
    average = (left.astype(np.float32)+right)*.5
    strength = np.minimum(left, right)
    return average, strength, iou(left >= 128, right >= 128)
