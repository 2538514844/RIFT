"""Confirm a slim implement seen in two poses of a disputed contour.

An isolated label, a hole or a new whole-body estimate cannot change the
track. Recover only a verified object and its point of contact, before the
common A/B edge pass. All estimates use the original image grid.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from attachments import lookup
from matte_motion import crop_box, region
from ownership import (appearance, contact_motion, contact_radius, describe, related,
                       semantic_hints, tool_views)
from resolve import iou, trim_alpha
from revisit_views import continuous
from source_frames import model_rgb8, native_crop

area = np.count_nonzero


@dataclass
class View:
    frame: int
    inside: float
    colors: np.ndarray
    item: str
    whole: str


def schedule(checks, visible, fps, limit=6):
    """Spend a bounded number of image queries on large disagreements."""
    disputed = [i for i, c in checks.items()
                if i in visible and c.area >= 800 and .3 < c.agree < .8]
    selected = []
    for i in sorted(disputed, key=lambda k: -checks[k].area*(1-checks[k].agree)):
        if all(abs(i-j) >= max(3, round(fps*.1)) for j in selected):
            selected.append(i)
            if len(selected) == limit:
                break
    return selected


def probe(job, contours, predictor, i):
    seed = unpack_alpha(contours.info[i], job.shape) >= 128
    x, y, w, h = cv2.boundingRect(seed.view(np.uint8))
    span = max(w, h)
    if span < 40 or span > 1280 or area(seed) < 350:
        return None
    image, (l, t) = native_crop(job.source[i], (x+w//2, y+h//2), max(288, round(1.6*span)))
    height, width = image.shape[:2]
    roi = l, t, l+width, t+height
    body = seed[region(roi)]
    refs = [track.read(i, roi) > .5 for track in job.tracks[:2]]
    groups = tool_views(predictor, image, body, refs)
    hints = semantic_hints(job.reader, image, groups)
    for k in sorted(hints, key=lambda j: -hints[j].margin):
        hint, group = hints[k], groups[k]
        if (not hint.supported or hint.kind not in ('weapon', 'blade', 'tool', 'racket', 'stick')
                or hint.margin < 2 or group['score'] < .75 or len(group['points']) < 2):
            continue
        part = group['mask']
        length = max(cv2.minAreaRect(cv2.findNonZero(part.view(np.uint8)))[1])
        if length < .22*span or length**2 < 5*group['area']:
            continue
        u, v = group['origin']
        item = np.zeros_like(body)
        item[v:v+len(part), u:u+part.shape[1]] = part
        inside = float(body[item].mean())
        support = describe(body & ~item, item)
        if inside < .1 or not support or not support.visible or support.near < .55:
            continue
        colors = appearance(image, body, item)
        if lookup(colors, image[item]).mean() < .45:
            continue
        # tool_views has already encoded this very tile. Keep an independent
        # full silhouette for the grip, if the box agrees with the actor.
        pad = round(.05*span)
        box = np.float32([max(0, x-l-pad), max(0, y-t-pad),
                          min(width-1, x-l+w+pad-1), min(height-1, y-t+h+pad-1)])
        masks, quality, _ = predictor.predict(box=box, multimask_output=False)
        whole = masks[0] > 0
        def encode(a):
            return pack_alpha(a.view(np.uint8)*255, (l, t), job.shape)
        full = encode(whole) if quality[0] >= .8 and iou(whole, body) >= .8 else ''
        return View(i, inside, colors, encode(item), full)
    return None


def pair(views, visible, fps):
    """Track from the more exposed pose back to independent inclusion evidence."""
    for j, view in enumerate(views):
        lo, hi = continuous(visible, view.frame, round(.8*fps))
        for other in views[:j]:
            if lo <= other.frame <= hi and max(view.inside, other.inside) > .6:
                return sorted((view, other), key=lambda p: p.inside)
    return None


def fresh_view(predictor, image, body, tool, hand, span):
    """Query a missing grip with independent prompts, on the same native tile."""
    from dominant import interior_points
    x, y, w, h = cv2.boundingRect(body.view(np.uint8))
    tile, (l, t) = native_crop(image, (x+w//2, y+h//2), max(288, round(1.6*span)))
    a, b = tile.shape[:2]
    sl = np.s_[t:t+a, l:l+b]
    points = interior_points(tool[sl], 2) + interior_points((body & ~tool)[sl], 3)
    if not points:
        return None
    pad = round(span*.05)
    box = np.float32([max(0, x-l-pad), max(0, y-t-pad),
                      min(b-1, x-l+w+pad-1), min(a-1, y-t+h+pad-1)])
    predictor.set_image(model_rgb8(tile))
    reference = (body | tool | hand)[sl]
    best, result = .90, None
    for prompt in (dict(box=box), dict(point_coords=np.float32(points),
                                        point_labels=np.ones(len(points), np.int32))):
        masks, scores, _ = predictor.predict(**prompt, multimask_output=False)
        candidate = masks[0] > 0
        overlap = iou(candidate, reference)
        if scores[0] > .7 and overlap > best:
            best, result = overlap, np.zeros_like(body)
            result[sl] = candidate
    return result


def grip(body, tool, whole, span, inspect=None):
    """Only add material local to a verified grip, never a whole estimate."""
    if whole is None or iou(whole > .5, body | tool) < .75:
        return np.zeros_like(body)
    hand = whole > .5
    if inspect is not None and span <= 1280 and whole[tool].mean() < .85:
        fresh = inspect(hand)
        if fresh is not None:
            hand |= fresh
    near = cv2.distanceTransform((~tool).view(np.uint8), cv2.DIST_L2, 5)
    extra = hand & ~body & ~tool & (near < .16*span)
    count, ids, stats, _ = cv2.connectedComponentsWithStats(extra.view(np.uint8))
    keep = np.zeros(count, bool)
    size = area(body)
    border = cv2.dilate(body.view(np.uint8), None, iterations=max(2, round(span*.01)))
    for k in range(1, count):
        x, y, w, h, a = stats[k]
        if not max(6, .0004*size) <= a < .14*size:
            continue
        sl = np.s_[y:y+h, x:x+w]
        part = ids[sl] == k
        # A still-only patch must bridge the tracked tool and the actor.
        tracked = (whole[sl][part] > .5).mean() >= .5
        contact = near[sl][part].min() <= max(3., span*.009)
        keep[k] = contact and (tracked or border[sl][part].any())
    verified = keep[ids]
    # An existing translucent grip can split the missing patch into many
    # small holes. Search nearby, but add only independently tracked pixels.
    close = cv2.dilate(verified.view(np.uint8), None, iterations=max(3, round(span*.05)))
    return verified | (extra & (whole > .5) & (close > 0))


def single_item(body, prob, span):
    """Keep disconnected parts at the grip, without taking a second object."""
    tool = prob > .5
    if not tool.any() or area(tool) > .28*area(body):
        return None
    # Competing objects can be returned in a single mask. Do not take
    # a second large instance along with the independently tracked one.
    count, ids, parts, _ = cv2.connectedComponentsWithStats(tool.view(np.uint8))
    main = 1 + np.argmax(parts[1:, 4])
    if parts[main, 4] < .7*area(tool):
        return None
    if count > 2:
        # A hand can separate a handle from its blade. Test that each
        # remaining fragment actually reaches the actor or the main piece.
        distance = cv2.distanceTransform((~body & (ids != main)).view(np.uint8),
                                         cv2.DIST_L2, 5)
        keep = np.zeros(count, bool)
        keep[ids[tool & (distance <= contact_radius(span))]] = True
        if not keep[1:].all():
            prob = np.where(tool & ~keep[ids], 0., prob)
    return prob


def addition(image, alpha, prob, whole, colors, predictor=None):
    """Test recognition, appearance and contact, independent of edge refinement."""
    body = alpha >= 128
    span = max(cv2.boundingRect(body.view(np.uint8))[2:])
    if not span:
        return None
    prob = single_item(body, prob, span)
    if prob is None:
        return None
    tool = prob > .5
    if max(cv2.boundingRect(tool.view(np.uint8))[2:]) > span:
        return None
    pixels = image[tool]
    match = min(float(lookup(c, pixels).mean()) for c in colors)
    if match < .4:
        return None
    # Motion must not depend on the new pixels we are about to test. A
    # recovered wrist can move the centroid of contact by more than the
    # swing itself. Prefer the unchanged contour and use the second video
    # observation only if an incomplete grip broke physical contact.
    inside = float(body[tool].mean())
    ev = describe(body & ~tool, tool, match=match, inside=inside)
    if not ev or not ev.visible:
        tracked = grip(body, tool, whole, span)
        ev = describe((body | tracked) & ~tool, tool, match=match, inside=inside)
        if not ev or not ev.visible:
            return None

    def inspect(hand):
        return fresh_view(predictor, image, body, tool, hand, span)
    extra = grip(body, tool, whole, span, inspect if predictor else None)
    p = np.where(extra, 1., prob)
    x, y, patch = trim_alpha(image, p)
    return ev, (x, y, patch)


def supported(rows, i):
    peers = [rows[j] for j in (i-1, i+1) if j in rows and related(rows[i], rows[j], 1.6)]
    return bool(peers and not contact_motion(rows[i], peers)[1])


def resolve(source, contours, views, item, whole, blocked, predictor=None):
    """Never extrapolate across missing evidence or replace a resolved pixel."""
    rows, patches = {}, {}
    for i, (_, _, _, _, size, logit) in sorted(item.info.items()):
        if i not in contours.info or i in blocked or not size or logit < 1:
            continue
        alpha = unpack_alpha(contours.info[i], contours.shape)
        box = crop_box(alpha >= 128)
        if box is None:
            continue
        x, y, r, b = box
        margin = max(r-x, b-y)
        roi = max(0, x-margin), max(0, y-margin), min(source.w, r+margin), min(source.h, b+margin)
        sl = region(roi)
        result = addition(source[i][sl], alpha[sl], item.read(i, roi),
                          whole.read(i, roi) if whole else None, [v.colors for v in views], predictor)
        if result is None:
            continue
        ev, (u, v, patch) = result
        for coord in (ev.center, ev.contact, ev.body):
            coord += roi[:2]
        rows[i] = ev
        patches[i] = pack_alpha(patch, (roi[0]+u, roi[1]+v), contours.shape)
    accepted = {i for i in rows if supported(rows, i)}
    # A rejected motion estimate must not cancel a verified span on
    # either side. Never cross a gap in the actual observation sequence.
    if not all(v.frame in rows for v in views):
        return {}
    lo, hi = continuous(rows, views[0].frame, len(item.info))
    if not lo <= views[1].frame <= hi:
        return {}
    keep = {}
    for view in views:
        if view.frame in accepted:
            start, end = continuous(accepted, view.frame, len(item.info))
            keep.update((i, patches[i]) for i in range(start, end+1))
    return keep


def review(job, contours, report):
    if (not job.reader or not job.checks or 'alpha' in job.req or
            job.model is None or len(contours.info) < 5):
        return {}
    fps = job.source.fps
    blocked = {job.pin, *(i-job.first for i in report.get('crossings', []))}
    visible = contours.info.keys() - blocked
    ids = schedule(job.checks, visible, fps)
    if len(ids) < 2:
        return {}
    from inference import Maps, sam_pass
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    predictor = SAM2ImagePredictor(job.model)
    views = []
    for j, i in enumerate(ids):
        job.status(f'复核手持物 · {j+1} / {len(ids)}', .72+.03*j/len(ids))
        view = probe(job, contours, predictor, i)
        if view is not None:
            views.append(view)
            found = pair(views, visible, fps)
            if found:
                break
    else:
        return {}
    predictor.reset_predictor()
    prop, ref = found
    margin = round(fps*.17)
    start, end = sorted((prop.frame, ref.frame))
    limits = (continuous(visible, start, margin)[0], continuous(visible, end, margin)[1])
    steps = max(1, limits[1]-limits[0])
    def follow(name, i, code, offset):
        maps = Maps(job.root/name, job.shape)
        count = 0
        def tick(_):
            nonlocal count
            count += 1
            if count%4 == 0 or count == steps:
                job.status(f'核对握持与遮挡 · {count} / {steps}', offset+.05*count/steps)
        sam_pass(job.model, job.source, i, unpack_alpha(code, job.shape) >= 128, limits, maps, tick)
        return maps
    item = follow('held', prop.frame, prop.item, .75)
    if iou(item.read(ref.frame) > .5, unpack_alpha(ref.item, job.shape) >= 128) < .6:
        return {}
    full = follow('grip', ref.frame, ref.whole, .80) if ref.whole else None
    job.status('正在复核手部与持物的接触区域', .85)
    return resolve(job.source, contours, found, item, full, blocked, predictor)
