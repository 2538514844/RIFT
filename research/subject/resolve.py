"""Spatial and temporal checks on source-pixel predictions, independent of labels."""
from dataclasses import dataclass
from itertools import combinations

import cv2
import numpy as np


def bounds(layers, i, pad=12):
    h, w = layers[0].shape
    boxes = np.array([a.info[i][:4] for a in layers if i in a.info and a.info[i][4]])
    if not len(boxes):
        return 0, 0, 1, 1
    x, y = np.maximum(0, boxes[:, :2].min(0) - pad)
    r, b = np.minimum([w, h], (boxes[:, :2]+boxes[:, 2:4]).max(0) + pad)
    return int(x), int(y), int(r), int(b)


def iou(a, b):
    return np.count_nonzero(a & b) / max(1, np.count_nonzero(a | b))


def mix(maps):
    if len(maps) == 2:
        return .68 * maps[0] + .32 * maps[1]
    return .34 * maps[0] + .23 * maps[1] + .43 * maps[2]


@dataclass(frozen=True)
class Check:
    area: int
    agree: float
    stable: float
    logit: float
    change: float

    @property
    def clean(self):
        return self.area > 36 and self.agree > .84 and self.stable > .79 and self.logit > 3 and self.change > .66

    @property
    def risk(self):
        return bool(self.area and (self.agree < .78 or self.stable < .72 or self.logit < 2 or self.change < .58))


def survey(layers, n, tick=lambda: None, review=None):
    result = {}
    def inspect(i, prev):
        region = bounds(layers, i)
        probs = [a.read(i, region) for a in layers]
        q = mix(probs)
        fg = q > .5
        area = int(np.count_nonzero(fg))
        if review is not None:
            review.record(i, region, fg)
        votes = [a > .5 for a in probs]
        agree = min(iou(a, b) for a, b in combinations(votes, 2))
        stable = np.count_nonzero(q > .83) / max(1, area)
        ratio = min(prev, area) / max(prev, area, 1) if prev is not None else 1.
        result[i] = Check(area, agree, stable, layers[0].info[i][5], ratio)
        tick()
        return area
    base = inspect(n, None)
    for ids in [range(n+1, max(layers[0].info)+1), range(n-1, min(layers[0].info)-1, -1)]:
        area = base
        for i in ids:
            area = inspect(i, area)
    return result


def reverse_intervals(checks, n, fps):
    """Return from a reliable later observation to challenge a drifting mask.

    A gap, even if bracketed by confident masks, is not a request to fill it.
    Keep the closest visible group and never walk through a manual prompt.
    """
    ranges = []
    patience = max(3, round(fps*.16))
    for step, end in [(1, max(checks)), (-1, min(checks))]:
        start = None
        good = []
        last_risk = None
        for i in range(n+step, end+step, step):
            c = checks[i]
            if not c.area:
                good.clear()
                start = None
            elif c.risk:
                if start is None:
                    start = i
                good.clear()
                last_risk = i
            elif start is not None:
                if c.clean:
                    good.append(i)
                if (len(good) >= 3 and abs(i-last_risk) >= patience) or i == end:
                    if good:
                        seed = max(good, key=lambda x: checks[x].agree + checks[x].stable*.5 + min(checks[x].logit, 8)*.015)
                        ranges.append((seed, start))
                    start = None
                    good.clear()
    return ranges


def reanchor(layers, i):
    """Keep the original prompt immutable. This guess lives in a separate pass."""
    roi = bounds(layers, i)
    x, y, r, b = roi
    mask = np.zeros(layers[0].shape, bool)
    mask[y:b, x:r] = mix([a.read(i, roi) for a in layers]) > .5
    return mask


def edge_alpha(image, prob):
    """Estimate coverage only inside a narrow unknown band in the original RGB.

    Extrapolate both colors independently from nearby definite pixels. When
    either side is missing or the contrast is weak, keep the silhouette.
    Work in strips so a large 4K subject cannot multiply working memory.
    """
    if prob.shape != image.shape[:2]:
        raise ValueError('轮廓和原片区域尺寸不一致')
    inside = (prob > .5).astype(np.uint8)
    alpha = inside * 255
    if not inside.any() or inside.all():
        return alpha
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    front = cv2.erode(inside, kernel)
    back = 1 - cv2.dilate(inside, kernel)
    unknown = (front + back == 0)
    kernel1 = np.ones((3, 3), np.uint8)
    narrow = cv2.morphologyEx(inside, cv2.MORPH_GRADIENT, kernel1)
    for start in range(0, len(inside), 192):
        end = min(start+192, len(inside))
        y, x = np.where(unknown[start:end])
        if not len(x):
            continue
        top = max(0, start-7)
        sl = slice(top, end+7)
        raw = image[sl].astype(np.float32)
        if image.dtype == np.uint16:
            raw /= 257.
        u = y + start
        local = (u-top, x)

        def colors(region):
            field = region[sl].astype(np.float32)
            def blur(mat):
                return cv2.GaussianBlur(mat, (15, 15), 3., borderType=cv2.BORDER_REPLICATE)[local]
            mass = blur(field)
            rgb = blur(raw * field[:, :, None]) / np.maximum(mass[:, None], 1.e-6)
            return rgb, mass

        fg, fa = colors(front)
        bg, ba = colors(back)
        diff = fg - bg
        color = raw[local]
        norm = np.sum(diff * diff, axis=1)
        coverage = np.clip(np.sum((color-bg)*diff, axis=1) / np.maximum(norm, 1.), 0, 1)
        err = np.sum((color - (bg + coverage[:, None]*diff))**2, axis=1)
        # Reject the two-color assumption at textured corners and crossings.
        weight = (norm / (norm + 420. + 2.8*err)) * np.minimum(1., np.minimum(fa, ba)*18)
        value = inside[u, x].astype(np.float32)
        near = narrow[u, x] > 0
        prior = value*.76 + .24*prob[u, x]
        prior = np.where(near, prior, value)
        weight *= np.where(near, 1., .68)
        matte = np.rint(255 * (prior + weight * (coverage-prior)))
        alpha[u, x] = np.where(matte < 10, 0, np.where(matte > 245, 255, matte)).astype(np.uint8)
    return alpha


def trim_alpha(image, q):
    x, y, w, h = cv2.boundingRect((q > .5).view(np.uint8))
    if not w:
        return 0, 0, np.zeros((0, 0), np.uint8)
    l, t = max(0, x-10), max(0, y-10)
    sl = np.s_[t:y+h+10, l:x+w+10]
    return l, t, edge_alpha(image[sl], q[sl])


def subtract(q, exclude):
    """Trim thin residual islands directly touching a verified exclusion.

    Never apply a global minimum component size. A separate fingertip,
    a strap or a visible patch across an occluder can be a valid component.
    """
    inside = q > .5
    removed = inside & exclude
    if not removed.any():
        return q
    keep = inside & ~exclude
    result = np.where(exclude, 0., q)
    if not keep.any():
        return result
    _, ids, stats, _ = cv2.connectedComponentsWithStats(keep.view(np.uint8), 8)
    limit = min(112, max(5, .0035*np.count_nonzero(keep)))
    small = np.flatnonzero(stats[1:, 4] <= limit)+1
    if not len(small):
        return result
    near = cv2.dilate(removed.view(np.uint8), np.ones((3, 3), np.uint8)) > 0
    band = cv2.dilate(removed.view(np.uint8), np.ones((9, 9), np.uint8)) > 0
    for j in small:
        x, y, w, h, count = stats[j]
        sl = np.s_[y:y+h, x:x+w]
        part = ids[sl] == j
        if not (part & near[sl]).any() or np.count_nonzero(part & band[sl]) < count*.95:
            continue
        if count <= 5 or cv2.erode(part.view(np.uint8), np.ones((3, 3), np.uint8),
                                   borderType=cv2.BORDER_CONSTANT, borderValue=0).max() == 0:
            result[sl][part] = 0.
    return result


def cut_points(source):
    """Flag sustained hard cuts. A flash returning to the same image is exempt."""
    history = []
    def changed(a, b):
        return (np.mean(cv2.absdiff(a[0], b[0])) > 48 and
                np.minimum(a[1], b[1]).sum() < .32)
    cuts = set()
    for i in range(source.count):
        pic = cv2.resize(source[i], (80, 48), interpolation=cv2.INTER_AREA)
        if pic.dtype != np.uint8:
            pic = (pic / 257.).astype(np.uint8)
        hist = cv2.calcHist([pic], [0, 1, 2], None, [8, 8, 8], [0, 256]*3) / (80 * 48)
        history.append((pic, hist))
        if len(history) == 4:
            a, b, c, d = history
            if changed(b, c) and changed(a, c) and changed(b, d) and changed(a, d):
                cuts.add(i-1)
            history.pop(0)
    return cuts


def competitor_votes(proposals, q):
    """Only carve out a repeatedly identified *external* object.

    A second person, carried object or limb inside the primary silhouette
    is not negative evidence. Require most of each proposal to be outside.
    """
    inside = q > .5
    total = np.count_nonzero(inside)
    strong = q > .86
    if not total:
        return None
    votes = np.zeros_like(q)
    count = high = 0
    for part, score in proposals:
        if score < .54:
            continue
        overlap = np.count_nonzero(part & inside)
        if not total*.04 < overlap < total*.38 or overlap > np.count_nonzero(part)*.064:
            continue
        if np.count_nonzero(part & strong) > overlap*.33:
            continue
        votes[part] += score
        count += 1
        high = max(high, score)
    if count < 2 or high < .70:
        return None
    other = votes > .44 * votes.max()
    if np.count_nonzero(inside & other) > total*.38:
        return None
    return other


def consensus(front, back):
    q = mix(front)
    if not back:
        return q
    a, b = q > .5, mix(back) > .5
    agreement = iou(a, b)
    if agreement < .42 or not b.any():
        return q
    # Correlated forward passes sometimes attach a background region. Use
    # the return trip only if its independent predictions support each other.
    reverse = mix(back)
    f = min(iou(x > .5, y > .5) for x, y in combinations(front, 2))
    r = min(iou(x > .5, y > .5) for x, y in combinations(back, 2))
    if r < .58 or r < f - .08:
        return q
    weight = float(np.clip(.34 + 1.4*(r-f), .18, .73))
    result = q*(1.-weight) + reverse*weight
    # A thin part seen in the original and one return view may survive even
    # when the other two disagree. A wholly separate detection cannot.
    supported = (np.maximum.reduce(back) > .72) & (q > .78)
    return np.where(supported, np.maximum(result, .55), result)


def usable_range(cuts, n, length):
    """Prevent tracking the wrong person after an unrelated shot change."""
    first = max((x for x in cuts if x <= n), default=0)
    last = min((x for x in cuts if x > n), default=length)-1
    return first, last


def observation(source, layers, returned, checks, i, n, challenge=None, background=None, separate=None,
                review=None, rivals=None, crossing=None, detail_check=None):
    """Resolve one frame. Missing means transparent, never hold the previous pose."""
    c = checks[i]
    if i != n and (not c.area or c.logit <= 0 and c.agree < .2):
        return None
    rev = returned if returned and all(i in v.info for v in returned) else []
    roi = bounds(layers+rev, i, 26 if review else 12)
    x, y, r, b = roi
    forward = [layer.read(i, roi) for layer in layers]
    back = [layer.read(i, roi) for layer in rev]
    q = consensus(forward, back)
    mask = q > .5
    if not mask.any():
        return None
    checked = False
    if review is not None:
        before = q
        q = review.correct(i, roi, q, forward, c)
        checked = q is not before
    if i != n:
        # The local window has no view of the rest of the scene. Require
        # independent full-image evidence before declaring a reappearance.
        context = np.maximum(forward[0], forward[1])
        if np.count_nonzero(mask & (context > .4)) < max(4, .18*mask.sum()):
            return None
        if rivals and i in rivals and len(back) == 3:
            refine, tracks = rivals[i]
            before = q
            q = refine(q, forward, back, *[v.read(i, roi) for v in tracks])
            checked = checked or q is not before
        if detail_check and rev and c.agree < .84:
            before = q
            q = detail_check(i, roi, q, forward, back)
            checked = checked or q is not before
        other = None
        if challenge and c.risk and (c.change < .74 or c.stable < .54) and c.agree < .85:
            other = challenge(source[i], roi, q)
            if other is not None:
                q = np.where(other, 0., q)
        if other is None and crossing and c.risk and c.agree < .80 and c.stable < .85:
            before = q
            q = crossing(i, roi, q)
            checked = checked or q is not before
        if len(forward) == 3 and c.agree < .96:
            from occlusion import detached_intruder
            before = q
            q = detached_intruder(source, layers, i, roi, q, forward, back)
            checked = checked or q is not before
    if background is not None:
        q = background.correct(source[i], i, roi, q)
    im = source[i][y:b, x:r]
    if separate is not None:
        q = separate(im, i, roi, q)
    l, t, alpha = trim_alpha(im, q)
    if not alpha.size:
        return None
    score = round(100 * min(1., .48*c.agree+.36*c.stable+.16*np.clip(c.logit/6, 0, 1)))
    status = 'review' if c.risk or checked else 'auto'
    if i == n:
        score, status = 100, 'anchor'
    return x+l, y+t, alpha, status, score
