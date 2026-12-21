"""Recheck unexplained parts against an independent image segmentation.

Only for tracks without a detail window. A contrary video mask is a reason
to look again, never a reason to union the masks. The image model cannot
reassign the whole instance and never changes the memory of a video model.
"""
import cv2
import numpy as np

from resolve import iou, mix

area = np.count_nonzero


def components(mask, left=0, top=0):
    """Small isolated shapes. Keep local estimates in native coordinates."""
    size = area(mask)
    if size < 800:
        return
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask.view(np.uint8), 8)
    main = np.argmax(stats[1:, 4])+1
    for j in np.argsort(-stats[:, 4]):
        x, y, w, h, count = (int(t) for t in stats[j])
        if j and j != main and max(40, .006*size) < count < .055*size:
            yield (x+left, y+top, w, h, count), labels, j


def nearby(a, b):
    x, y, w, h, r = a
    u, v, f, g, s = b
    if min(s, r) < .40*max(s, r):
        return False
    if np.hypot((x+w/2)-(u+f/2), (y+h/2)-(v+g/2)) > max(5, .42*max(w, h)):
        return False
    dx = max(0, min(x+w, u+f)-max(x, u))
    dy = max(0, min(y+h, v+g)-max(y, v))
    return min(w*h, f*g)*.45 < dx*dy


def persistent(history, i, rect):
    count = 0
    for direction in (-1, 1):
        previous = rect
        for offset in range(1, 7):
            choices = history.get(i+direction*offset, ())
            ref = next((r for r in choices if nearby(previous, r)), None)
            if ref is None:
                break
            previous = ref
            count += 1
    return count >= 4


def disputes(prob, votes):
    size = area(prob > .5)
    if size < 800:
        return []
    weak = (np.maximum.reduce(votes) > .52) & (prob < .51)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(weak.view(np.uint8), 8)
    result = []
    for j in np.argsort(-stats[:, 4]):
        x, y, w, h, count = stats[j]
        if (not j or not max(42, .0045*size) <= count <= .1*size or
                min(w, h) < 6 or max(w, h) < .18*np.sqrt(size)):
            continue
        dist = cv2.distanceTransform((labels[y:y+h, x:x+w] == j).view(np.uint8), cv2.DIST_L2, 5)
        if dist.max() >= 2.6:
            result.append(labels == j)
            if len(result) == 3:
                break
    return result


def gray(image):
    if image.dtype == np.uint16:
        image = np.rint(image/257.).astype(np.uint8)
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), cv2.GaussianBlur(image, (3, 3), 0).astype(np.float32)


def motion_votes(source, layers, i, region):
    """Color + forward/backward flow check, in the same crop in all frames."""
    x, y, r, b = region
    shape = b-y, r-x
    votes = np.zeros(shape, np.uint8)
    if min(shape) < 48 or max(shape) > 1024:
        return votes
    flow = cv2.DISOpticalFlow.create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    flow.setFinestScale(0)
    flow.setVariationalRefinementIterations(3)
    current, raw = gray(source[i][y:b, x:r])
    v, u = np.indices(shape, dtype=np.float32)
    coords = np.dstack((u, v))
    for step in (-1, 1):
        for j in (i+step, i+2*step):
            if any(j not in a.info or not a.info[j][4] for a in layers):
                break
            neighbor, color = gray(source[j][y:b, x:r])
            field = flow.calc(current, neighbor, None)
            grid = coords+field
            def warp(a):
                return cv2.remap(a, grid, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
            err = np.linalg.norm(field+warp(flow.calc(neighbor, current, None)), axis=2)
            diff = np.sqrt(np.mean((raw-warp(color))**2, axis=2))
            support = warp(mix([layer.read(j, region) for layer in layers]))
            sure = (err < 8) & (diff < 19.) & (support > .62)
            density = cv2.boxFilter(sure.astype(np.float32), -1, (7, 7))
            votes += (support > .58) & (diff < 24.) & (density > .28) & (err < 10.)
    return votes


def corroborated(parts, support):
    return [p for p in parts if (support[p] >= 2).mean() > .33 and support[p].mean() > 1.15]


def detail_parts(prob, forward, reverse):
    """Local tracking in both directions can see a limb missed at full view."""
    if len(forward) != 3 or len(reverse) != 3:
        return []
    fg = prob > .5
    total = area(fg)
    if total < 500:
        return []
    likely = ~fg & (forward[2] > .70) & (reverse[2] > .70)
    if area(likely) < .014*total:
        return []
    rim = cv2.dilate(fg.view(np.uint8), np.ones((7, 7), np.uint8)) > 0
    _, ids, stats, _ = cv2.connectedComponentsWithStats(likely.view(np.uint8))
    result = []
    for j in np.argsort(-stats[:, 4]):
        if not j or not max(40, total*.014) < stats[j, 4] < .18*total:
            continue
        part = ids == j
        if area(part & rim) >= 6:
            result.append(part)
            if len(result) == 3:
                break
    return result


def recover_detail(prob, parts, support, inspect):
    """Ask for a fresh image mask. Only admit pixels within the dispute."""
    if support is None:
        return prob
    parts = [p for p in parts if (support.matches[p] >= 1).mean() >= .22
             and (support.difference[p] < 16).mean() > .7]
    if not parts:
        return prob
    original = prob > .5
    proposal = inspect(original | np.logical_or.reduce(parts))
    if (proposal is None or iou(original, proposal) < .78
            or area(proposal & original) < .90*area(original)):
        return prob
    add = np.zeros_like(original)
    for part in parts:
        if proposal[part].mean() >= .83:
            add |= part & proposal
    if not add.any() or area(add) > .18*area(original):
        return prob
    return np.where(add, .87, prob)


def reconcile(prob, detected, missing, isolated):
    """Bound changes to the specific local evidence that triggered the check."""
    original = prob > .5
    total = area(original)
    if detected is None or not total or iou(original, detected) < .78:
        return prob
    add = np.zeros_like(original)
    remove = np.zeros_like(original)
    for part in missing:
        if detected[part].mean() < .72:
            continue
        near = cv2.dilate(part.view(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (37, 37)))
        candidate = (near > 0) & detected & ~original
        if area(candidate) <= min(total*.085, 4*area(part)):
            add |= candidate
    for part in isolated:
        if detected[part].mean() < .25:
            remove |= part
    if not (add.any() or remove.any()) or area(add | remove) > .10*total:
        return prob
    return np.where(remove, 0., np.where(add, .84, prob))


class ShapeReview:
    def __init__(self, source, layers, detect):
        self.source = source
        self.layers = layers
        self.detect = detect
        self.history = {}
        self.probes = self.changes = 0

    def record(self, i, region, mask):
        self.history[i] = [r for r, _, _ in components(mask, *region[:2])]

    def correct(self, i, roi, prob, votes, check):
        if check.agree < .74 or check.logit < 1:
            return prob
        x, y, r, b = roi
        isolated = [ids == j for rect, ids, j in components(prob > .5, x, y)
                    if persistent(self.history, i, rect)]
        missing = disputes(prob, votes)
        if missing:
            # Give flow enough context when a missing hand reaches beyond
            # the other predictions. Work only in a bounded source window.
            if max(self.source.w, self.source.h) <= 1024:
                # The wider context stabilizes the flow when a textured
                # patch or a moving limb reaches a crop boundary.
                support = motion_votes(self.source, self.layers, i, (0, 0, self.source.w, self.source.h))
                missing = corroborated(missing, support[y:b, x:r])
            else:
                verified = []
                for part in missing:
                    u, v, w, h = cv2.boundingRect(part.view(np.uint8))
                    a, b0 = max(0, x+u-128), max(0, y+v-128)
                    crop = (a, b0, min(x+u+w+128, self.source.w), min(y+v+h+128, self.source.h))
                    support = motion_votes(self.source, self.layers, i, crop)
                    hit = support[y+v-b0:y+v+h-b0, x+u-a:x+u+w-a]
                    if corroborated([part[v:v+h, u:u+w]], hit):
                        verified.append(part)
                missing = verified
        if not (missing or isolated):
            return prob
        seed = np.zeros((self.source.h, self.source.w), bool)
        seed[y:b, x:r] = prob > .5
        self.probes += 1
        fresh = self.detect(self.source[i], seed)
        if fresh is None:
            return prob
        result = reconcile(prob, fresh[y:b, x:r], missing, isolated)
        if result is not prob:
            self.changes += 1
        return result
