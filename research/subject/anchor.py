"""Use neighboring frames to check a model-generated drag before committing memory.

An object and nearby scenery may touch on the very frame the user chose.
Look for them separately a short time away, restart each visible component
in isolation and compare the predictions back on the user's actual frame.
"""
from dataclasses import dataclass
from itertools import islice

import cv2
import numpy as np

from reframe import placement
from resolve import iou

area = np.count_nonzero


def pieces(mask):
    x, y, w, h = cv2.boundingRect(mask.view(np.uint8))
    if not w:
        return
    sl = np.s_[y:y+h, x:x+w]
    _, ids, stats, _ = cv2.connectedComponentsWithStats(mask[sl].view(np.uint8), 8)
    for j in np.argsort(-stats[1:, 4])+1:
        yield stats[j], ids, j, sl


def components(mask):
    """Staging hypotheses only. Never filter small parts out of a final matte."""
    minimum = max(360, .11*area(mask))
    for k, (stat, ids, j, sl) in enumerate(pieces(mask)):
        if k >= 3 or stat[4] < minimum:
            break
        if min(stat[2:4]) < 12:
            continue
        result = np.zeros_like(mask)
        result[sl] = ids == j
        yield result


def fragmented(seed):
    items = list(islice(pieces(seed), 5))
    # Protect a detached limb. Require substantial extras AND fragmentation.
    return len(items) >= 5 and items[0][0][4] < .90*area(seed)


def suspect(seed, box):
    """Do not 'correct' a small drag that already expanded into a whole subject."""
    mass = area(seed)
    if mass < 800 or mass > .10*seed.size:
        return False
    _, _, w, h = cv2.boundingRect(seed.view(np.uint8))
    if max(w, h) >= .43*min(seed.shape):
        return False
    retained, fill, center = placement(seed, box)
    if retained < .56 or fill > .69:
        return False
    return bool(retained < .93 or center < .83 or fill > .51 or fragmented(seed))


def views(track, n, fps):
    """Seek up to 0.6 seconds in each direction without stepping over a gap."""
    gap = round(.2*fps)
    for sign in (-1, 1):
        for d in range(1, 3*gap+1):
            i = n+sign*d
            if i not in track.info or not track.info[i][4]:
                break
            if d % gap == 0:
                yield i


@dataclass
class Return:
    origin: int
    probability: np.ndarray
    mask: np.ndarray
    rank: float


def resolve_seed(seed, box, trips):
    """A return must describe the same core within the original drag.

    Compare in a shared crop, counting a source frame only once regardless
    of how many components it produced. Keep uncertain extremities supported
    by both the original silhouette and a subset of the return views.
    """
    x, y, w, h = cv2.boundingRect(seed.view(np.uint8))
    sl = np.s_[max(0, y-12):y+h+12, max(0, x-12):x+w+12]
    size = area(seed)
    if not size:
        return None
    options = []
    for i, prob, stable in trips:
        if stable < .48:
            continue
        mask = prob > .5
        mass = area(mask)
        common = area(seed[sl] & mask[sl])
        if common < .32*size or common < .85*mass:
            continue
        retained, fill, center = placement(mask, box)
        if retained < .9 or fill < .09 or center < .48:
            continue
        rank = (.50*center + .60*retained + .12*min(1., fill/.22)
                + .12*common/mass + .14*stable + .15*min(1., common/(.58*size)))
        options.append(Return(i, prob[sl].copy(), mask[sl].copy(), rank))
    best = None
    for v in options:
        matches = {}
        for u in options:
            overlap = iou(v.mask, u.mask)
            if overlap >= .765 and (u.origin not in matches or overlap > matches[u.origin][0]):
                matches[u.origin] = overlap, u
        if len(matches) < 2:
            continue
        group = [m for _, m in matches.values()]
        score = .72*v.rank + .28*np.mean([m.rank for m in group]) + .055*min(3, len(group)-1)
        if best is None or score > best[0]:
            best = score, group
    if best is None:
        return None
    group = best[1]
    avg = np.mean([m.probability for m in group], axis=0)
    candidate = np.zeros_like(seed)
    candidate[sl] = (avg > .46) | (seed[sl] & (avg > .32))
    common = area(seed & candidate)
    if not .34*size < common < .84*size or common < .88*area(candidate):
        return None
    retained, fill, center = placement(candidate, box)
    old_in, _, old_center = placement(seed, box)
    if retained < .96 or center < .71 or fill < .10:
        return None
    # Shrink only when the change explains an actual problem. Agreement
    # alone is insufficient: several views may all miss the same hand.
    spill = old_in < .93 and retained-old_in > .07 and center-old_center > .13
    off_center = len(group) >= 3 and center > .86 and center-old_center > .105
    debris = len(group) >= 3 and fragmented(seed) and center >= old_center-.035
    # The return views saw a reduced context image. They may reject a
    # distractor, but cannot paint new pixels over the high-resolution edge.
    return candidate & seed if spill or off_center or debris else None


def review(model, source, n, seed, box, track, status):
    if not suspect(seed, box):
        return None
    selected = list(views(track, n, source.fps))
    if len(selected) < 2:
        return None

    def returns():
        from propagate import propagate
        step = max(1, round(source.fps/30))
        for index, i in enumerate(selected):
            status(index+1, len(selected))
            order = [*range(i, n, step if i < n else -step), n]
            for part in components(track.read(i) > .5):
                confidence = []
                for j, _, _, prob in propagate(model, source, order, part):
                    if j == i:
                        continue
                    size = area(prob > .5)
                    if size < 36:
                        break
                    confidence.append(area(prob > .86)/size)
                    if j == n:
                        yield i, prob, float(np.mean(confidence))

    return resolve_seed(seed, box, returns())
