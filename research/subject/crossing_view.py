"""Identify a nearby occluder independently from the subject's memory.

A foreground object can pass directly in front of an equally colored
background and split the visible actor into separate pieces. Optical
correspondence is least trustworthy here. Compare segmentation proposals
at two spatial scales and actual, local samples of the actor on both
sides of the event. Never synthesize texture behind an occluder.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from matte_motion import bgr8, crop_box, different_shot, region
from resolve import iou
from revisit_views import continuous, exterior
from source_frames import model_rgb8

area = np.count_nonzero
K3 = np.ones((3, 3), np.uint8)


@dataclass
class Crossing:
    # Definite intrusion, ambiguous contour, and matching actor appearance.
    front: np.ndarray
    uncertain: np.ndarray
    actor: np.ndarray
    novel: np.ndarray


def flanks(data, i, fps):
    """Use only the first well-observed views of the same visible run."""
    pose = data[i]
    if pose.risk < .30:
        return None
    low, high = continuous(data, i, max(3, round(.10*fps)))
    def clear(indices):
        return next((j for j in indices if data[j].size > 1.21*pose.size
                     and data[j].risk < .40 and data[j].score >= 25), None)
    a, b = clear(range(i-1, low-1, -1)), clear(range(i+1, high+1))
    if a is None or b is None or max(data[a].score, data[b].score) < 60:
        return None
    return a, b


def survey(model, local, body, span):
    """Re-query the source outside the shrunken actor. Each prompt is independent."""
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    from reframe import point_masks
    total = area(body)
    for pad in (.75, 1.18):
        roi = crop_box(body, round(pad*span))
        sl = region(roi)
        m = body[sl]
        pts, distance = exterior(m, span)
        if not pts:
            continue
        predictor = SAM2ImagePredictor(model)
        predictor.set_image(model_rgb8(local[sl]))
        found = []
        for raw, _, score in point_masks(predictor, np.float32(pts), m.shape[1], m.shape[0]):
            if score < .44 or not .07*total < area(raw) < 10*total or m[raw].mean() > .32:
                continue
            reach = distance[raw]
            if reach.min() > .11*span or reach.max() < .18*span:
                continue
            if reach.min() > .055*span and (score < .66 or area(raw) < total*.33):
                continue
            if any(iou(raw, v) > .83 for v in found):
                continue
            found.append(raw)
            full = np.zeros_like(body)
            full[sl] = raw
            yield full, score, pad
        del predictor


def intercept(body, span, candidates):
    """Look for a surface that penetrates a real gap in the current actor.

    The far edges can be cropped very differently by the two views. Compare
    only the gap and its immediate surroundings. An exterior object that
    merely stands next to the actor cannot validate itself this way.
    """
    points = cv2.findNonZero(body.view(np.uint8))
    if points is None:
        return None
    hull = np.zeros(body.shape, np.uint8)
    cv2.fillConvexPoly(hull, cv2.convexHull(points), 1)
    dist = cv2.distanceTransform((~body).view(np.uint8), cv2.DIST_L2, 5)
    gap = (hull > 0) & (dist > 2)
    total = area(body)
    if area(gap) < .055*total:
        return None
    near = cv2.dilate(hull, K3, iterations=max(3, round(span*.06))) > 0
    fields = {}
    exterior = {}
    for part, score, view in candidates:
        if (score > .58 and area(part) > .09*total and
                area(part & body) < .15*area(part) and
                area(part & near) > .012*total):
            exterior.setdefault(view, []).append(part)
        if (area(part & gap) < max(.035*total, .12*area(gap)) or
                area(part) < .32*total or dist[part].max() < .26*span or
                area(part & body) > min(.22*total, .12*area(part))):
            continue
        local = part & near
        fields.setdefault(view, []).append((part, local, score))
    if len(fields) != 2:
        return None
    best, quality = None, 0.
    left, right = fields.values()
    for a, here, sa in left:
        for b, there, sb in right:
            match = iou(here, there)
            if match < .54 or max(sa, sb) < .56:
                continue
            common = a & b
            coverage = area(gap & common)/area(gap)
            if coverage < .15:
                continue
            rank = match+.64*coverage+.4*(sa+sb)-.75*area(body & common)/total
            if rank > quality:
                best, quality = (common, a | b), rank
    if best is None:
        return None
    # A third surface can be almost the same color as a missing limb.
    # Recognize its boundary independently; a close color sample may
    # never override this exclusion by itself.
    solid, envelope = best
    outside = np.zeros_like(body)
    if len(exterior) == 2:
        first, second = exterior.values()
        for a in first:
            if area(a & envelope) > area(a)*.35:
                continue
            for b in second:
                if area(b & envelope) > area(b)*.35:
                    continue
                if iou(a, b) > .52:
                    outside |= a & b
    return solid, envelope, outside


def _distance(current, sample, selected, skin, span, displacement):
    """5-D nearest samples. A matching color across the shot is not evidence."""
    def features(image, pos, shift):
        y, x = np.where(pos)
        colors = image[y, x]
        scale = 116./max(52, span)
        return np.float32(np.column_stack((colors, (x-shift[0])*scale, (y-shift[1])*scale)))
    q = features(current, selected, (0., 0.))
    values = features(sample, skin, displacement)
    out = np.full(selected.shape, np.inf, np.float32)
    if len(values) < 18 or not len(q):
        return out
    # FLANN KDTreeSingleIndex has no random forest initialization.
    index = cv2.flann_Index(values, dict(algorithm=4))
    _, distance = index.knnSearch(q, 1, params=dict(checks=48))
    out[selected] = np.sqrt(np.maximum(0., distance[:, 0]))
    return out


def verify(frame, body, span, candidates, neighbors):
    pair = intercept(body, span, candidates)
    if pair is None or len(neighbors) != 2:
        return None
    solid, envelope, outside = pair
    near = cv2.dilate(body.view(np.uint8), K3, iterations=max(8, round(span*.25))) > 0
    samples, competing = [], []
    for image, alpha, shift in neighbors:
        if different_shot(frame, image):
            return None
        skin = cv2.erode((alpha > 188).view(np.uint8), K3) > 0
        if area(skin) < .60*area(body):
            return None
        samples.append(_distance(frame, image, near, skin, span, shift))
        back = cv2.erode((alpha < 16).view(np.uint8), K3) > 0
        # A nearby static patch and a patch following the actor are two
        # different explanations of a matching sample. Test both.
        competing.append(np.minimum(_distance(frame, image, near, back, span, shift),
                                    _distance(frame, image, near, back, span, (0., 0.))))
    lo, hi = np.minimum(*samples), np.maximum(*samples)
    fits = (hi < 28) & (lo < 19)
    changed = near & (lo > 34) & (hi > 45)
    # A model's outer boundary can fall on compressed or motion-blurred
    # pixels. A sample matching both adjacent views is not a sure occluder.
    interior = cv2.erode(solid.view(np.uint8), K3) > 0
    front = solid & (changed | (interior & ~fits))
    margin = np.minimum(*(np.subtract(b, a, where=near, out=np.zeros_like(hi))
                          for a, b in zip(samples, competing, strict=True)))
    # Do not let a crossing on one side of the silhouette authorize
    # unrelated growth on the opposite side.
    contour = cv2.dilate(envelope.view(np.uint8), K3,
                         iterations=max(4, round(.045*span))) > 0
    actor = fits & contour & ~interior & ~outside & (margin > 3.) & (~envelope | (hi < 18))
    return Crossing(front, envelope, actor, changed)


def inspect(model, source, data, i, roi, alpha, read, detector=survey):
    sides = flanks(data, i, source.fps)
    if sides is None:
        return None
    visible = alpha >= 128
    span = max(cv2.boundingRect(visible.view(np.uint8))[2:])
    if span < 40 or area(visible) < 480:
        return None
    bounds = crop_box(visible, int(1.25*span))
    sl = region(bounds)
    frame, body = bgr8(source[i][sl]), visible[sl]
    a, b = sides
    speed = (np.array(data[b].center)-np.array(data[a].center))/(b-a)
    if np.linalg.norm(speed) > span*.43:
        return None
    peers = [(bgr8(source[j][sl]), read(j)[0][sl], (j-i)*speed) for j in sides]
    if any(different_shot(frame, v[0]) for v in peers):
        return None
    cut = verify(frame, body, span, detector(model, frame, body, span), peers)
    if cut is None:
        return None
    x, y, r, h = roi
    u, v, right, bottom = bounds
    if u > x or v > y or r > right or h > bottom:
        return None
    target = np.s_[y-v:h-v, x-u:r-u]
    return Crossing(*(m[target].copy() for m in (cut.front, cut.uncertain, cut.actor, cut.novel)))
