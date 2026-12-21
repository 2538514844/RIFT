"""Generate independent segmentation prompts from a visible track.

The same scan can find an over-merged silhouette, a compact carried
object, or a nearby surface that will enter the silhouette. No candidate
can change the result until tested in the other frames.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from attachments import histogram
from matte_motion import bgr8, crop_box, region
from resolve import iou
from source_frames import model_rgb8

area = np.count_nonzero
K3 = np.ones((3, 3), np.uint8)


@dataclass
class Proposal:
    frame: int
    mode: str
    rank: float
    code: str
    quality: float
    kind: str = ''


@dataclass
class Pose:
    center: tuple
    span: int
    size: int
    score: int
    risk: float = 0.


def poses(records, shape):
    """Split at every lost observation. Mark abrupt area and confidence dips."""
    result = {}
    for i, (state, score, code, combined) in records.items():
        if not code or state in ('lost', 'hidden'):
            continue
        matte = unpack_alpha(combined or code, shape)
        x, y, w, h = cv2.boundingRect(matte)
        sl = np.s_[y:y+h, x:x+w]
        v, u = np.where(matte[sl] >= 128)
        if len(u) < 64 or min(w, h) < 6:
            continue
        center = float(x+np.median(u)), float(y+np.median(v))
        result[i] = Pose(center, max(w, h), len(v), score)
    for i, p in result.items():
        near = [p.size]
        for direction in (-1, 1):
            for d in range(1, 5):
                other = result.get(i+d*direction)
                if other is None:
                    break
                near.append(other.size)
        change = abs(np.log(p.size/np.median(near)))
        p.risk = min(1., change) + .36*max(0., 1-p.score/90)
    return result


def continuous(data, pin, length):
    """Never use a competitor's memory across a gap in the main subject."""
    low = high = pin
    while low-1 in data and pin-low < length:
        low -= 1
    while high+1 in data and high-pin < length:
        high += 1
    return low, high


def schedule(data, pin, fps, limit=34):
    # Both ends may have a better view than the original prompt, especially
    # when the person walks away from a surface with similar texture.
    step = max(3, round(.10*fps), len(data)//limit)
    selected = set()
    for i in sorted(data):
        if i-1 not in data:
            start = i
        if (i-start) % step == 0 or i+1 not in data:
            selected.add(i)
    for i in sorted(data, key=lambda n: -data[n].risk):
        if data[i].risk < .32 or len(selected) >= 2*limit:
            break
        for n in (i, i-2, i+2):
            if n in data and min((abs(n-j) for j in selected), default=step) >= 2:
                selected.add(n)
    if len(selected) > limit:
        ordered = sorted(selected)
        selected = {ordered[k] for k in np.rint(np.linspace(0, len(ordered)-1, limit)).astype(int)}
    if pin in data:
        selected.add(pin)
    return sorted(selected)


def interior(mask, span):
    depth = cv2.distanceTransform(mask.view(np.uint8), cv2.DIST_L2, 5)
    pts = []
    for _ in range(10):
        _, score, _, (x, y) = cv2.minMaxLoc(depth)
        if score < 2:
            break
        pts.append([x, y])
        cv2.circle(depth, (x, y), max(3, int(span*.145)), 0, -1)
    return pts


def exterior(mask, span):
    distance = cv2.distanceTransform((~mask).view(np.uint8), cv2.DIST_L2, 5)
    step = max(4, round(span*.14))
    y, x = np.where((distance > step*.35) & (distance < step*2) &
                    (np.arange(len(mask))[:, None] % step == 0) &
                    (np.arange(mask.shape[1]) % step == 0))
    return np.column_stack((x, y)).tolist(), distance


def _compact(m, size, total, quality, contact, inside):
    x, y, w, h = cv2.boundingRect(m.view(np.uint8))
    return (quality >= .78 and .008*total < size < .26*total and inside > .57
            and min(w, h) >= max(6, .54*max(w, h)) and size > .57*w*h
            and .035 <= contact < .82)


def _cluster(pool, raw, quality, idx):
    for group in pool:
        if iou(group[0], raw) > .76:
            group[2].add(idx)
            if quality > group[1]:
                group[:2] = raw, quality
            return
    pool.append([raw, quality, {idx}])


def probe(model, reader, i, image, primary, protected):
    """Independent point prompts, evaluated on the unresized source crop."""
    from reframe import point_masks
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    visible = primary >= 128
    total = area(visible)
    _, _, w, h = cv2.boundingRect(visible.view(np.uint8))
    span = max(w, h)
    if total < 350 or min(w, h) < 14 or span > min(800, *visible.shape)-48:
        # Both views must contain the entire seed. A close-up which cannot
        # fit the smaller view is handled by the original wide-frame pass.
        return []
    roi = crop_box(visible, round(.70*span))
    sl = region(roi)
    body = visible[sl]
    pixels = bgr8(image[sl])
    pts = interior(body, span)
    if not pts:
        return []
    outer, distance = exterior(body, span)
    predictor = SAM2ImagePredictor(model)
    predictor.set_image(model_rgb8(pixels))
    candidates, rivals = [], []
    for raw, idx, quality in point_masks(predictor, np.float32(pts+outer), body.shape[1], body.shape[0]):
        size = area(raw)
        if not .007*total < size < 3*total or quality < .61:
            continue
        inside = float(body[raw].mean())
        if idx < len(pts):
            if inside > .56 and size < .9*total:
                _cluster(candidates, raw, quality, idx)
        elif (.075*total < size and inside < .16 and
              distance[raw].min() < .12*span and (quality >= .64 or size > total)):
            _cluster(rivals, raw, quality, idx)
    del predictor
    proposals = []
    def add(mode, mask, rank, quality, kind=''):
        code = pack_alpha(mask.view(np.uint8)*255, roi[:2], visible.shape)
        proposals.append(Proposal(i, mode, float(rank), code, float(quality), kind))
    compact = []
    key = tuple(reversed(pts[0]))
    lock = protected[sl]
    for part, quality, ids in candidates:
        size = area(part)
        inside = float(body[part].mean())
        ring = cv2.dilate(part.view(np.uint8), K3).view(bool) & ~part
        contact = area(ring & body)/max(1, area(ring))
        if (part[key] and .37*total < size < .85*total and inside > .93
                and quality > .79 and contact < .46):
            a, b, u, v = cv2.boundingRect(part.view(np.uint8))
            # A convincing helmet or face can itself be the deepest point.
            # Require a full-size articulated silhouette, not an interior tile.
            covers = sum(bool(part[y, x]) for x, y in pts)
            if (max(u, v) > .36*span and min(u, v) >= .31*min(w, h)
                    and size < .84*u*v and covers >= 2 and
                    (not lock.any() or cv2.dilate(part.view(np.uint8), K3)[lock].mean() > .58)):
                rank = quality+.06*min(len(ids), 3)+.16*(1-contact)+.08*inside
                add('split', part & body, rank, quality)
        if (not part[key] and .06*total < size < .40*total and quality > .84 and
                contact < .44 and inside > .85 and lock[part].mean() < .10):
            # A different pose may expose the real extent of a disputed
            # surface. A branch is only a countercheck for an existing split.
            rank = quality+.12*(1-contact)+.02*min(len(ids), 3)
            add('branch', part & body, rank, quality)
        if (reader is not None and not part[key] and
                _compact(part, size, total, quality, contact, inside)):
            compact.append((part, quality, contact))
    if compact:
        hints = reader(pixels, [p[0] for p in compact])
        for (part, quality, contact), hint in zip(compact, hints, strict=True):
            if (hint.supported and hint.kind in ('block','portable','bag','gear') and
                    hint.margin > 3.25 and hint.score > -1.9):
                rank = quality + .07*min(8., hint.margin) + .12*(1-contact)
                add('object', part, rank, quality, hint.kind)
    # A surface outside the actor matters if the two are difficult to
    # distinguish or it has already crossed the proposed boundary.
    colors = histogram(pixels, body)
    for part, quality, ids in rivals:
        size = area(part)
        inside = float(body[part].mean())
        close = float(np.mean(distance[part] < .04*span))
        similarity = float(np.minimum(colors, histogram(pixels, part)).sum())
        if close < .04 or (similarity < .16 and inside < .05):
            continue
        separate = part & ~body
        _, _, u, v = cv2.boundingRect(separate.view(np.uint8))
        if size < .13*u*v or min(u, v) < 9:
            continue
        rank = .42*quality+.67*similarity+.37*min(.5, close)+.025*min(len(ids), 5)
        add('outside', separate, rank, quality)
    return proposals


def select(proposals, fps):
    """Allocate separate budgets to whole splits, outside views and props."""
    result = []
    for mode, budget, spacing in [('split', 3, .09), ('object', 3, .20), ('outside', 6, .14)]:
        picks = []
        order = sorted((p for p in proposals if p.mode == mode), key=lambda p: -p.rank)
        for p in order:
            if all(abs(p.frame-q.frame) >= max(3, round(fps*spacing)) for q in picks):
                picks.append(p)
                if len(picks) == budget:
                    break
        result.extend(picks)
        if mode == 'split' and len(picks) >= 2:
            branches = [p for p in proposals if p.mode == 'branch']
            near = [p.frame for p in picks]
            for _ in range(3):
                if not branches:
                    break
                def rank(p):
                    spacing = min(abs(p.frame-t) for t in near)
                    return p.rank+.38*min(1., spacing/max(4, .8*fps))
                best = max(branches, key=rank)
                if min(abs(best.frame-t) for t in near) < .11*fps:
                    break
                near.append(best.frame)
                result.append(best)
                branches.remove(best)
    return result


def recoveries(data, fps):
    """Offer two independent memories around sharp dips in visible area."""
    picks, events = [], []
    reach = max(4, round(.16*fps))
    for i, current in sorted(data.items(), key=lambda row: -row[1].risk):
        if current.risk < .34 or len(events) >= 5:
            break
        if any(abs(i-k) < reach for k in events):
            continue
        low, high = continuous(data, i, reach)
        if i-low < 2 or high-i < 2:
            continue
        def quality(n):
            return data[n].score/100-data[n].risk-.024*abs(i-n)
        left = max(range(low, i-1), key=quality)
        right = max(range(i+2, high+1), key=quality)
        if min(data[left].size, data[right].size) > 1.21*current.size:
            events.append(i)
            for n in (left, right):
                if not any(n == p.frame for p in picks):
                    picks.append(Proposal(n, 'recover', quality(n), '', 1.))
    return picks
