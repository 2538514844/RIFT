"""Find a clearer video memory when a large occluder covers the drag.

The user's frame remains the only anchor in the draft. An automatic memory
cannot cross a cut or a missing observation, and requires independent support
from more than one moment in the same shot.
"""
from dataclasses import dataclass
from itertools import combinations

import cv2
import numpy as np

from anchor import components, suspect
from reframe import placement
from resolve import iou

area = np.count_nonzero


@dataclass
class Memory:
    frame: int
    seed: np.ndarray
    support: np.ndarray
    rank: float


def sample_times(track, n, fps):
    gap = round(.1*fps)
    for sign in (-1, 1):
        for d in range(1, 6*gap+1):
            i = n+sign*d
            if i not in track.info or not track.info[i][4]:
                break
            if d >= 2*gap and d % gap == 0:
                yield i


def gap_ratio(instances, index):
    """Minimum distance to another instance relative to the selected size."""
    m = instances[index]
    x, y, w, h = cv2.boundingRect(m.view(np.uint8))
    pad = max(w, h)
    if not pad:
        return 0.
    sl = np.s_[max(0, y-pad):y+h+pad, max(0, x-pad):x+w+pad]
    other = np.logical_or.reduce([v[sl] for k, v in enumerate(instances) if k != index])
    distance = cv2.distanceTransform((~other).view(np.uint8), cv2.DIST_L2, 3)
    return min(1., float(distance[m[sl]].min())/pad)


def identify(i, instances, returned, seed, box):
    """Identify a candidate by where it returns on the *original* frame."""
    rows = []
    size = area(seed)
    for k, p in enumerate(returned):
        m = p > .5
        count = area(m)
        if count < .08*size:
            continue
        hit = area(m & seed)
        if hit < .08*size:
            continue
        retained, fill, center = placement(m, box)
        stable = area(p > .85)/count
        score = .70*retained + .8*center + .20*min(fill/.2, 1.) + .14*stable
        rows.append((score, k, m, retained, center, hit/count, hit/size, stable))
    if len(rows) < 2:
        return None
    rows.sort(key=lambda r: -r[0])
    score, k, mask, retained, center, inside, fraction, stable = rows[0]
    if (score-rows[1][0] < .22 or retained < .93 or center < .59 or inside < .90
            or stable < .46 or not .15 < fraction < .81):
        return None
    if sum(r[6] for r in rows[1:]) < .16:
        return None
    gap = gap_ratio(instances, k)
    if gap < .25:
        return None
    # Prefer the moment where objects are well apart. A returning shape
    # with more distinct competitors has explained more of the occlusion.
    return Memory(i, instances[k], mask & seed, score+.44*gap+.13*len(rows))


def choose(candidates, verify):
    """Require two distinct frames and a fresh image-only segmentation."""
    votes = set()
    for a, b in combinations(candidates, 2):
        if a.frame == b.frame or iou(a.support, b.support) < .70:
            continue
        # A held video frame supplies no additional evidence.
        if iou(a.seed, b.seed) >= .9:
            continue
        votes.update([a.frame, b.frame])
    eligible = [v for v in candidates if v.frame in votes]
    for v in sorted(eligible, key=lambda a: -a.rank)[:2]:
        shape = verify(v.frame, v.seed)
        if shape is None or iou(v.seed, shape) < .76:
            continue
        return Memory(v.frame, shape, v.support, v.rank)
    return None


def separate(model, source, n, seed, box, track, status, verify):
    retained, fill, _ = placement(seed, box)
    if retained < .90 or fill < .51 or not suspect(seed, box):
        return None
    frames = []
    for i in sample_times(track, n, source.fps):
        if sum(1 for _ in components(track.read(i) > .5)) >= 2:
            frames.append(i)
    if len(frames) < 2:
        return None
    from propagate import compete
    candidates = []
    for k, i in enumerate(frames):
        status(k+1, len(frames))
        group = list(components(track.read(i) > .5))
        returned = compete(model, source, i, n, group)
        if returned is not None:
            v = identify(i, group, returned, seed, box)
            if v is not None:
                candidates.append(v)
    return choose(candidates, verify)
