"""Recover visible material from independent native-resolution observations.

Masks propose *where* to search. Source colors, local texture and competing
surfaces decide which original pixels can be used. No RGB is synthesized.
"""
from collections import Counter, deque
from dataclasses import dataclass

import cv2
import numpy as np

from matte_motion import bgr8, correspondence, crop_box, different_shot, region


_K = np.ones((3, 3), np.uint8)


def _inside(mask, radius=1):
    return cv2.erode(mask.view(np.uint8), _K, iterations=radius) > 0


def _near(mask, radius=1):
    return cv2.dilate(mask.view(np.uint8), _K, iterations=radius) > 0


def _difference(a, b):
    return cv2.absdiff(a, b).max(axis=2)


def _regions(mask, seeds, minimum, limit):
    _, ids, stats, _ = cv2.connectedComponentsWithStats(mask.view(np.uint8))
    count = stats[:, 4]
    hits = np.bincount(ids[seeds], minlength=len(count))
    use = (count >= minimum) & (count <= limit) & (hits >= np.maximum(1, count*.18))
    use[0] = False
    return use[ids]


def _texture(image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    return cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, _K)


class Palette:
    """Compare local samples in a common, motion-compensated coordinate system.

    The spatial terms give each visible part its own neighborhood even for
    colors shared by multiple parts. Keep the texture term separate from RGB.
    """
    def __init__(self, image, selected, span, *, crossing=False):
        self.scale = np.clip(175./span, .6, 1.7) if crossing else np.clip(210./span, .7, 2.6)
        self.weight = .18 if crossing else .23
        self.query = self.features(image, *np.where(selected))
        self.roi = _near(selected, 32 if crossing else max(10, round(36/self.scale)))

    def features(self, image, y, x):
        return np.float32(np.column_stack((image[y, x], _texture(image)[y, x]*self.weight,
                                           x*self.scale, y*self.scale)))

    def distance(self, image, mask):
        y, x = np.where(mask & self.roi)
        if not len(y):
            return np.full(len(self.query), 255., np.float32)
        stride = max(1, (len(x)+17999)//18000)
        samples = self.features(image, y[::stride], x[::stride])
        index = cv2.flann_Index(samples, dict(algorithm=4))
        _, ds = index.knnSearch(self.query, 1, params=dict(checks=64))
        return np.sqrt(np.maximum(0., ds[:, 0]))


@dataclass
class View:
    image: np.ndarray
    alpha: np.ndarray
    confidence: np.ndarray
    error: np.ndarray


def _align(image, peer):
    other, alpha = peer
    motion = correspondence(image, other)
    if motion is None:
        return None
    rgb = motion.warp(other)
    mask = motion.warp(alpha)
    # Interpolating a moving one-pixel feature with the background fades it.
    similar = _difference(image, motion.warp(other, nearest=True)) < 9
    mask[similar] = motion.warp(alpha, nearest=True)[similar]
    return View(rgb, mask, motion.confidence, _difference(image, rgb))


def _flanks(image, left, right):
    """Estimate position through a brief occlusion without following the occluder."""
    motion = correspondence(left[0], right[0], precise=True)
    if motion is None:
        return None
    h, w = image.shape[:2]
    grid = np.dstack(np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)))

    def warp(values, coords):
        return cv2.remap(values, coords, None, cv2.INTER_LINEAR)

    half = (motion.coords-grid)*.5
    delta = half
    for _ in range(3):
        delta = warp(half, grid-delta)
    confidence = warp(motion.confidence, grid-delta)

    def sample(peer, coords):
        rgb = warp(peer[0], coords)
        return View(rgb, warp(peer[1], coords), confidence, _difference(image, rgb))
    return sample(left, grid-delta), sample(right, grid+delta)


def _recover(image, alpha, guard, views, *, distant=False):
    """Find missing patches including pixels with exactly zero current alpha."""
    left, right = views
    consensus = np.minimum(left.alpha, right.alpha)
    confidence = np.minimum(left.confidence, right.confidence)
    residual = np.maximum(left.error, right.error)
    possible = (consensus > 179) & (alpha < 185) & ~guard
    possible &= (confidence > (.48 if distant else .26)) & (residual < (24 if distant else 40))
    density = cv2.boxFilter((consensus > 130).view(np.uint8), cv2.CV_16U, (5, 5), normalize=False)
    possible &= density >= 10
    size = int((alpha >= 128).sum())
    if not 4 <= possible.sum() <= min(90000, max(100, size*.35)):
        return np.zeros_like(guard)

    palette = Palette(image, possible, max(cv2.boundingRect(alpha)[2:]))
    dist = palette.distance
    samples = [dist(v.image, _inside(v.alpha > 205) & (v.confidence > .33)) for v in views]
    current = dist(image, _inside(alpha > 230, 2) & ~guard)
    lo, hi = np.minimum(*samples), np.maximum(*samples)
    score = .5*(lo+hi)
    bg = np.minimum.reduce([dist(image, _inside((alpha < 16) & (consensus < 50), 2)),
                            *[dist(v.image, _inside(v.alpha < 22) & (v.confidence > .3))
                              for v in views]])
    novel = (np.minimum(left.error, right.error) > 34) & (alpha < 65) & (confidence > .27)
    rival = dist(image, _inside(novel))
    strong = (bg > score+10) & (hi < 21) & (lo < 14) & (rival > score+12)
    match = (hi < 29) & (lo < 21) & (bg > score+8) & (rival > score+5)
    grow = np.zeros_like(guard)
    seeds = grow.copy()
    grow[possible] = match & (current < 29)
    seeds[possible] = strong
    support = (consensus >= 175) & (alpha >= 195) & ~guard & (confidence > .33) & (residual < 24)
    limit = max(40, size*(.09 if distant else .18))
    linked = _regions(grow, seeds, 6, limit)
    result = _regions(linked, _near(support, 3), 6, limit)
    # A small gap can split the observed shape. Never flood a detached color
    # island solely on the strength of the two predicted masks.
    isolated = _regions(linked, seeds & (confidence > .72) & (residual < 13), 45, limit)
    result |= isolated & _near(support, 7)
    return result & _near(_inside((alpha > 200) & ~guard, 2), 9)



def _material(image, alpha, guard, views, size):
    """Follow a visible, spatially coherent swatch beyond a truncated mask.

    Two agreeing projections can recover a whole patch even when its center is
    far from the surviving core. Check that the *current* contiguous material
    touches a core, and reject matching colors present in nearby surroundings.
    """
    left, right = views
    valid = (np.minimum(left.confidence, right.confidence) > .42)
    visible = np.minimum(left.alpha, right.alpha) > 204
    residual = np.maximum(left.error, right.error)
    match = valid & visible & (residual < 30) & ~guard
    unknown = match & (alpha < 155)
    if not 10 <= unknown.sum() <= min(size*.65, 90000):
        return np.zeros_like(guard)
    core = _inside(alpha > 217) & ~guard
    palette = Palette(image, unknown, max(cv2.boundingRect(alpha)[2:]))
    dist = palette.distance
    # Compare against a background sample in either view and the incoming
    # object. The latter is not present at all in the two reference shots.
    background = _inside((alpha < 20) & (~visible | (np.minimum(left.error, right.error) > 37)))
    negative = np.minimum.reduce([dist(image, background),
                                  *[dist(v.image, _inside(v.alpha < 22)) for v in views]])
    short = np.minimum(*[dist(v.image, _inside(v.alpha > 215)) for v in views])
    specific = (negative > short+13) & (short < 22)
    candidate = np.zeros_like(guard)
    candidate[unknown] = specific
    # Grow on the current grid only. A high-contrast cut separates equal
    # colors on opposite sides of a boundary, even inside one projected mask.
    reach = core & _near(candidate, 2)
    same = []
    for axis in (0, 1):
        gap = np.abs(np.diff(image.astype(np.int16), axis=axis)).max(axis=2)
        same.append(gap <= 24)
    down, rightward = same
    eligible = candidate | (match & (alpha >= 155))
    for _ in range(40):
        expand = np.zeros_like(reach)
        expand[1:] |= reach[:-1] & down
        expand[:-1] |= reach[1:] & down
        expand[:, 1:] |= reach[:, :-1] & rightward
        expand[:, :-1] |= reach[:, 1:] & rightward
        expand &= eligible & ~reach
        if not expand.any():
            break
        reach |= expand
    return _regions(reach & candidate, valid & (residual < 18), 9, max(32, size*.25))

def _diffuse(image, score):
    """Diffuse local decisions along similar pixels, with fixed observation costs."""
    weights = []
    for axis in (0, 1):
        gap = np.abs(np.diff(image.astype(np.float32), axis=axis)).max(axis=2)
        weights.append(1/(1+(gap/11)**2))
    down, right = weights
    confidence = .25+np.abs(score)*.60
    denom = confidence.copy()
    denom[:-1] += down
    denom[1:] += down
    denom[:, :-1] += right
    denom[:, 1:] += right
    fused = score
    for _ in range(10):
        acc = score*confidence
        acc[:-1] += down*fused[1:]
        acc[1:] += down*fused[:-1]
        acc[:, :-1] += right*fused[:, 1:]
        acc[:, 1:] += right*fused[:, :-1]
        fused = acc/denom
    return fused

def _crossing(image, alpha, guard, views, size):
    """Use a separate palette for a surface that appears between clear views."""
    left, right = views
    empty = np.zeros_like(guard)
    expected = (left.alpha > 160) & (right.alpha > 160)
    novel = (np.minimum(left.error, right.error) > 34) & expected
    solid = _inside(novel & (alpha < 38), 2)
    if solid.sum() < 60 or (expected & (left.confidence > .32)).sum() < .32*size:
        return empty, empty
    near = _near(solid, 18)
    check = (near | expected) & ~guard & _near(alpha > 127, 25)
    if not 1 <= check.sum() <= 180000:
        return empty, empty
    palette = Palette(image, check, max(cv2.boundingRect(alpha)[2:]), crossing=True)
    dist = palette.distance
    foreign = dist(image, solid)
    current = dist(image, _inside((alpha > 222) & ~novel & ~guard, 2))
    peers = [dist(v.image, _inside(v.alpha > 205)) for v in views]
    lo, hi = np.minimum(*peers), np.maximum(*peers)
    back = dist(image, _inside((alpha < 30) & ~expected, 3))
    bg = np.minimum(*[dist(v.image, _inside(v.alpha < 20)) for v in views])
    fg = .35*lo+.45*hi+.20*np.minimum(current, hi+9)
    negative = np.minimum(np.minimum(bg, back), foreign)

    def field(local):
        mask = np.zeros_like(guard)
        mask[check] = local
        return mask

    barrier = field(((foreign+6 < fg) & (foreign < 24)) | ((bg < 16) & (bg+6 < fg)))
    support = field((lo < 19) & (hi < 34) & (negative > fg+5))
    score = np.zeros_like(alpha, dtype=np.float32)
    score[check] = np.clip((negative-fg)/15, -1, 1)
    score[(alpha > 210) & ~barrier & ~novel] = 1
    score[(alpha < 35) & ~_near(expected, 3)] = -1
    score[support] = 1
    score[solid | barrier] = -1
    score[guard] = 0
    fused = _diffuse(image, score)
    remove = check & (alpha > 5) & (fused < -.47) & near
    remove = _regions(remove, barrier, 5, max(16, size*.045))
    intruder = field((foreign+3 < fg) & (foreign < 36) & (lo > 19))
    remove |= _regions(intruder & (alpha > 0) & near, _near(solid, 7), 7, max(20, size*.07))
    remove &= ~support

    actor = field((lo < 24) & (hi < 37) & (current < 42) & (foreign > fg+8) & (bg > fg+3))
    part = field((lo < 25) & (current < 23) & (hi < 43) & (foreign > current+13)
                 & (bg > current+10) & (back > current+7))
    candidate = (actor | part) & (fused > .34) & _near(expected, 2)
    candidate |= part & expected & (fused > .14)
    candidate &= (alpha < 170) & ~_near(solid) & ~remove
    grow = _regions(candidate, support | part, 6, max(20, size*.15))
    anchor = _near((alpha > 205) & ~remove & ~guard, 4)
    grow = _regions(grow, anchor, 5, max(20, size*.15))
    # Discard a large destructive edit even if the candidate additions
    # look convincing. Check removals against both visible observations.
    observed = max(size, int(expected.sum()))
    if remove.sum() > min(.08*size, .06*observed):
        remove = empty
    if grow.sum() > .12*size:
        grow = empty
    return grow, remove


def _steady(alpha, guard, views, stats):
    left, right = views
    center = (left.alpha.astype(np.float32)+right.alpha)*.5
    confidence = np.minimum(left.confidence, right.confidence)
    consistent = (confidence > .54) & (np.maximum(left.error, right.error) < 20)
    consistent &= (cv2.absdiff(left.alpha, right.alpha) < 55) & ~guard
    band = cv2.morphologyEx((alpha >= 128).view(np.uint8), cv2.MORPH_GRADIENT, _K, iterations=3)
    delta = center-alpha
    update = consistent & (band > 0) & (alpha > 4) & (alpha < 251)
    update &= (np.abs(delta) > 5) & (np.abs(delta) < 105)
    result = alpha.copy()
    result[update] = np.uint8(np.rint(alpha[update]+delta[update]*.52*confidence[update]))
    stats['steady'] += int(update.sum())
    return result


def recover(image, alpha, guard, peers, stats, *, farther=None, steady=True, colors=True,
            crossing=True):
    """Read-only peers, in temporal order. Never use an output as a new sample."""
    size = int((alpha >= 128).sum())
    if (size < 80 or min(alpha.shape) < 18 or len(peers) != 2 or
            any(not a.any() or different_shot(image, rgb) for rgb, a in peers)):
        return alpha
    views = [_align(image, peer) for peer in peers]
    if any(v is None for v in views):
        return alpha
    out = _steady(alpha, guard, views, stats) if steady else alpha.copy()
    if not colors:
        return out
    # In a sudden area drop the closest motion may belong to a crossing
    # surface. Do not copy direct-flow proposals through this surface.
    dip = min(np.count_nonzero(a >= 128) for _, a in peers) > 1.12*size
    edits = Counter()
    if dip and crossing:
        pair = _flanks(image, *peers)
        if pair is None:
            return out
        add, cut = _crossing(image, alpha, guard, pair, size)
        patch = _material(image, alpha, guard, pair, size) & ~cut
        if patch.sum() <= size*.4:
            edits['materialAdded'] += int((patch & ~add & (alpha < 128)).sum())
            add = add | patch
        stats['crossingFrames'] += 1
        edits['crossingAdded'] += int((add & (alpha < 128)).sum())
        edits['crossingCut'] += int((cut & (alpha >= 128)).sum())
    else:
        cut = np.zeros_like(guard)
        add = _recover(image, alpha, guard, views)
        edits['localAdded'] += int((add & (alpha < 128)).sum())
        if farther is not None and not dip:
            distant = [_align(image, peer) for peer in farther]
            if all(v is not None for v in distant):
                patch = _recover(image, alpha, guard, distant, distant=True)
                # A closer conflicting surface vetoes long-range propagation.
                for v in views:
                    patch &= (v.error < 24) & (v.confidence > .31)
                edits['distantAdded'] += int((patch & ~add & (alpha < 128)).sum())
                add |= patch
    if add.sum()+cut.sum() > (.45 if dip and crossing else .18)*size:
        stats['areaRollback'] += 1
        return out
    stats.update(edits)
    out[add] = 255
    out[cut] = 0
    stats['recovered'] += int((add & (alpha < 128)).sum())
    stats['removed'] += int((cut & (alpha >= 128)).sum())
    return out

def review(rows, source, pinned=(), stats=None, *, radius=3, **options):
    """Bound lookahead and history, including when a native frame is missing.

    Input rows are (frame, (base, independent parts, automatic alpha, tint)).
    Return only new alpha and invalidate old tint where ownership changed.
    """
    if stats is None:
        stats = Counter()
    if radius not in (1, 3):
        raise ValueError('前景参考范围无效')
    future = deque()
    history = deque(maxlen=radius)
    incoming = iter(rows)

    def revise(i, row):
        if row is None or i in pinned:
            return row
        base, parts, alpha, tint = row
        if not alpha.any():
            return row
        sl = region(crop_box(alpha, 52))
        mask = alpha[sl]
        if mask.size > 1150000:
            stats['largeFallback'] += 1
            return row
        guard = np.zeros_like(mask, bool)
        for part in parts:
            if part is not None:
                guard |= part[sl] > 0
        image = bgr8(source[i][sl])

        def pair(distance):
            if min(len(history), len(future)) < distance:
                return None
            peers = []
            for side, direction in ((history, -1), (future, 1)):
                last = image
                for d in range(1, distance+1):
                    j, other = side[-d if direction < 0 else d-1]
                    if other is None or j != i+direction*d:
                        return None
                    rgb = bgr8(source[j][sl])
                    if distance > 1 and different_shot(last, rgb):
                        return None
                    last = rgb
                target = other if direction < 0 else other[2]
                if not target[sl].any():
                    return None
                peers.append((rgb, target[sl]))
            return peers

        neighbors = pair(1)
        if neighbors is None:
            return row
        farther = pair(radius) if radius > 1 and mask.size < 640000 and options.get('colors', True) else None
        new = recover(image, mask, guard, neighbors, stats, farther=farther, **options)
        if np.array_equal(new, mask):
            return row
        if tint is not None:
            stale = ((new >= 128) != (mask >= 128)) | (new == 0) | (cv2.absdiff(new, mask) > 40)
            if tint[sl][stale].any():
                tint = tint.copy()
                tint[sl][stale] = 0
                if not tint.any():
                    tint = None
        out = alpha.copy()
        out[sl] = new
        stats['revisedFrames'] += 1
        return base, parts, out, tint

    while True:
        while len(future) <= radius:
            item = next(incoming, None)
            if item is None:
                break
            future.append(item)
        if not future:
            return
        i, row = future.popleft()
        output = revise(i, row)
        history.append((i, None if row is None else row[2]))
        yield i, output
