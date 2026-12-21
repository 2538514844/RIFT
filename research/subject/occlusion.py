"""Recognize a brief external foreground crossing, independent of track memory."""
from dataclasses import dataclass

import cv2
import numpy as np

from recheck import gray
from resolve import mix, subtract

area = np.count_nonzero


def seen_apart(source, layers, i, rect, part):
    """Find two neighboring views of this patch clearly away from the actor.

    Match in both directions. A similar patch elsewhere, a gap in tracking,
    or a limb that simply disappeared cannot establish a separate object.
    """
    x, y, w, h = rect
    height, width = layers[0].shape
    margin = max(3, min(w, h)//8)
    if min(x, y, width-x-w, height-y-h) < margin:
        return False
    radius = min(160, max(48, 3*min(w, h)))
    l, t = max(0, x-radius), max(0, y-radius)
    r, b = min(width, x+w+radius), min(height, y+h+radius)
    ref = source[i][t:b, l:r]
    u, v = x-l-margin, y-t-margin
    target = ref[v:v+h+2*margin, u:u+w+2*margin]
    if ref.dtype == np.uint16:
        ref = np.rint(ref/257.).astype(np.uint8)
        target = ref[v:v+h+2*margin, u:u+w+2*margin]
    if target.std(axis=(0, 1)).max() < 10:
        return False
    def match(image, needle):
        _, score, _, xy = cv2.minMaxLoc(cv2.matchTemplate(image, needle, cv2.TM_CCOEFF_NORMED))
        return score, xy
    for step in (-1, 1):
        last = None
        for j in range(i+step, i+5*step, step):
            if any(j not in layer.info or not layer.info[j][4] for layer in layers):
                break
            tile = source[j][t:b, l:r]
            if tile.dtype == np.uint16:
                tile = np.rint(tile/257.).astype(np.uint8)
            score, (a, d) = match(tile, target)
            previous, last = last, None
            if score < .60:
                continue
            back, (p, q) = match(ref, tile[d:d+target.shape[0], a:a+target.shape[1]])
            if back < .60 or np.hypot(p-u, q-v) > max(2, .10*min(w, h)):
                continue
            x1, y1 = l+a+margin, t+d+margin
            pad = max(8, min(w, h)//3)
            left, top = max(0, x1-pad), max(0, y1-pad)
            roi = left, top, min(width, x1+w+pad), min(height, y1+h+pad)
            votes = [layer.read(j, roi) for layer in layers]
            sl = np.s_[y1-top:y1-top+h, x1-left:x1-left+w]
            if votes[0][sl][part].mean() > .14 or votes[-1][sl][part].mean() > .20:
                continue
            dist = cv2.distanceTransform((mix(votes) < .45).view(np.uint8), cv2.DIST_L2, 3)
            if (dist[sl][part] > pad*.75).mean() < .85:
                continue
            if previous and np.hypot(previous[0]-a, previous[1]-d) < .8*max(w, h):
                return True
            last = a, d
    return False


def detached_intruder(source, layers, i, roi, prob, forward, reverse):
    """Challenge only compact, detached objects rejected in the global view."""
    mask = prob > .5
    total = area(mask)
    if (len(forward) != 3 or total < 1000
            or area(mask & (forward[0] < .20)) < max(60, .024*total)):
        return prob
    _, ids, stats, _ = cv2.connectedComponentsWithStats(mask.view(np.uint8))
    for j in np.argsort(-stats[:, 4]):
        x, y, w, h, n = (int(v) for v in stats[j])
        if (not j or not max(60, .024*total) < n < .20*total or min(w, h) < 10
                or min(w, h) < .50*max(w, h) or n < .48*w*h):
            continue
        sl = np.s_[y:y+h, x:x+w]
        part = ids[sl] == j
        if forward[0][sl][part].mean() >= .16 or any(p[sl][part].mean() > .52 for p in reverse):
            continue
        if seen_apart(source, layers, i, (roi[0]+x, roi[1]+y, w, h), part):
            prob = np.where(ids == j, 0., prob)
    return prob


@dataclass(frozen=True)
class Support:
    matches: np.ndarray
    membership: np.ndarray
    difference: np.ndarray


def temporal_support(source, layers, i, roi):
    """Match the current image to three source frames on each side.

    A gap or cut invalidates this check. Optical flow alone cannot tell an
    occluder from a limb, so it only supplies evidence for the object test.
    """
    if any(j not in layer.info or not layer.info[j][4]
           for j in range(i-3, i+4) for layer in layers):
        return None
    x, y, r, b = roi
    if min(r-x, b-y) < 48 or max(r-x, b-y) > 1024:
        return None
    h, w = layers[0].shape
    u, v = max(0, x-60), max(0, y-60)
    bounds = u, v, min(w, r+60), min(h, b+60)
    sl = np.s_[y-v:b-v, x-u:r-u]
    def crop(n):
        return gray(source[n][v:bounds[3], u:bounds[2]])
    current, raw = crop(i)
    flow = cv2.DISOpticalFlow.create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    flow.setFinestScale(0)
    flow.setVariationalRefinementIterations(3)
    gy, gx = np.indices(current.shape, dtype=np.float32)
    grid = np.dstack((gx, gy))
    light = np.zeros((b-y, r-x), np.float32)
    votes = np.zeros_like(light)
    difference = np.full_like(light, 255.)
    for j in (i-1, i+1, i-2, i+2, i-3, i+3):
        target, color = crop(j)
        motion = flow.calc(current, target, None)[sl]
        coords = grid[sl]+motion
        def warp(a):
            return cv2.remap(a, coords, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        error = np.linalg.norm(motion+warp(flow.calc(target, current, None)), axis=2)
        diff = np.sqrt(np.mean((raw[sl]-warp(color))**2, axis=-1))
        hit = warp(mix([layer.read(j, bounds) for layer in layers]))
        light += (hit > .5) & (diff < 20) & (error < 9)
        votes += np.exp(-np.square(diff/24)-.5*np.square(error/11))*hit
        np.minimum(difference, diff, out=difference)
    return Support(cv2.boxFilter(light, -1, (5, 5)), cv2.GaussianBlur(votes/6., (7, 7), 2), difference)


def competing_region(fg, weak, support, guesses, guided=False):
    """Look for a distinct, larger object mostly outside the selected subject."""
    size, dispute = area(fg), area(weak)
    votes = np.zeros_like(support.membership)
    total = 0.
    for mask, quality, mass in guesses:
        if mass < (1.20 if guided else 1.35)*size or quality < (.45 if guided else .42):
            continue
        overlap = mask & fg
        count = area(overlap)
        if not .18*size < count < .74*size or count > (.55 if guided else .46)*mass:
            continue
        conflicted = area(weak & overlap)
        if conflicted < (.74 if guided else .58)*dispute or conflicted < .38*count:
            continue
        if (area(overlap & (support.matches > 2.)) > .18*count or
                support.membership[overlap].mean() > .22 or
                support.difference[overlap].mean() < (23. if guided else 17.)):
            continue
        votes[overlap] += quality
        total += quality
    return votes > .5*total if total else None


def resolve_crossing(prob, support, propose, guided=None):
    """Limit edits to pixels inside the same crossing in both native crops."""
    if support is None:
        return prob
    fg = prob > .5
    size = area(fg)
    weak = fg & (support.membership < .11)
    if not .24*size < area(weak) < .78*size or area(fg & (support.difference > 24)) < .15*size:
        return prob
    outside = competing_region(fg, weak, support, propose(4.))
    detail = competing_region(fg, weak, support, propose(2.4)) if outside is not None else None
    if outside is None or detail is None:
        # A grid may miss a thin edge. Re-query only if many pixels suddenly
        # have no explanation on either side, with separate keep prompts.
        if guided is None or area(weak) < .32*size:
            return prob
        from dominant import interior_points
        positive = interior_points(weak & (support.difference > 20), 4)
        negative = interior_points(fg & (support.membership > .29) & (support.matches >= 2.), 3)
        if len(positive) < 2 or len(negative) < 2:
            return prob
        def ask(scale):
            return competing_region(fg, weak, support, guided(scale, positive, negative), guided=True)
        outside = ask(4.)
        if outside is None:
            return prob
        detail = ask(2.4)
        if detail is None:
            return prob
    exclude = outside & detail
    if area(exclude) < .62*area(outside | detail) or area(exclude) > .67*size:
        return prob
    # Keep a supported edge touching the visible subject. Isolated patches
    # of matching color inside the occluder cannot override both views.
    stable = (support.matches > 3.5) & (support.membership > .55)
    if (exclude & stable).any():
        _, labels = cv2.connectedComponents((fg & (~exclude | stable)).view(np.uint8))
        keep = np.unique(labels[fg & ~exclude])
        exclude &= ~np.isin(labels, keep)
    return subtract(prob, exclude)
