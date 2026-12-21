"""Review a large ambiguous drag when there is little context outside it.

Compare independent clicks and clicks constrained by the original drag.
Only use a full-resolution model prediction for the replacement. In
particular, never turn a selected background into a subject by inversion.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from reframe import point_masks, queries
from source_frames import model_rgb8

area = np.count_nonzero


def occupancy(tile):
    """Mean foreground in the middle third and in the four corners."""
    h, w = tile.shape
    x, y = max(1, w//9), max(1, h//9)
    corners = tile[:y, :x], tile[:y, -x:], tile[-y:, :x], tile[-y:, -x:]
    return tile[h//3:2*h//3, w//3:2*w//3].mean(), np.mean([p.mean() for p in corners])


def needs_review(seed, box):
    h, w = seed.shape
    l, t, r, b = box
    if min(r-l, b-t) < 12 or min((r-l)/w, (b-t)/h) < .25 or (r-l)*(b-t) < .10*w*h:
        return False
    inside = seed[t:b, l:r]
    core, corners = occupancy(inside)
    if inside.size > .6*seed.size and corners > .65 and core < .3:
        return True
    # A part prompt that already expanded to a larger object is protected.
    if area(inside) < .9*area(seed):
        return False
    return bool(core < .45 or corners > .08 or inside.mean() > .40 or inside.size > .6*seed.size)


def candidates(predictors, frame, box):
    h, w = frame.shape[:2]
    rgb = model_rgb8(frame)
    points = queries(box)
    bounds = np.float32(box)-np.float32([0, 0, 1, 1])
    for model, predictor in enumerate(predictors):
        predictor.set_image(rgb)
        for mask, point, quality in point_masks(predictor, points, w, h):
            yield mask, model, point, False, quality
        # A sleeve or a spoke can dominate a point query. The same point
        # with a broad box gives the model a second scale interpretation.
        for point in (0, 1, 2, 3, 6):
            masks, conf, _ = predictor.predict(point_coords=points[point:point+1],
                point_labels=np.ones(1, np.int32), box=bounds, multimask_output=True)
            for raw, quality in zip(masks, conf, strict=True):
                yield raw > 0, model, point, True, float(quality)


@dataclass
class Vote:
    bits: np.ndarray
    model: int
    point: int
    boxed: bool
    quality: float


def collect(box, guesses):
    l, t, r, b = box
    rows = []
    for mask, model, point, boxed, quality in guesses:
        if not np.isfinite(quality) or quality < .35:
            continue
        hit = area(mask[t:b, l:r])
        if hit < .05*(r-l)*(b-t) or hit < .65*area(mask):
            continue
        rows.append(Vote(np.packbits(mask, axis=1), model, point, boxed, quality))
    return rows


def sample_votes(rows, width, step):
    return np.stack([np.unpackbits(row.bits[::step], axis=1, count=width)[:, ::step].copy()
                     for row in rows]).view(bool)


def elect(shape, box, rows):
    if not rows:
        return None
    l, t, r, b = box
    h, w = shape
    step = max(1, min(max(w, h)//180, min(r-l, b-t)//12))
    samples = sample_votes(rows, w, step)
    # Use small samples only for ranking. Keep outside pixels in the IoU.
    flat = samples.reshape(len(rows), -1).astype(np.float32)
    inter = flat @ flat.T
    sizes = inter.diagonal()
    iou = inter / np.maximum(1, sizes[:, None]+sizes[None, :]-inter)
    confidence = np.float32([row.quality for row in rows])
    x, y, a, d = [round(v/step) for v in box]
    best = None
    for i, sample in enumerate(samples):
        inside = sample[y:d, x:a]
        dy, dx = inside.shape
        hit = area(inside)
        if hit < .07*inside.size or hit < .77*sizes[i] or confidence[i] < .48:
            continue
        linked = np.flatnonzero(iou[i] > .78)
        # Three masks at one click are one vote. Both networks must agree.
        if len({rows[j].model for j in linked}) < 2 or confidence[linked].max() < .66:
            continue
        points = {rows[j].point for j in linked}
        unboxed = {rows[j].point for j in linked if not rows[j].boxed}
        if len(points) < 3:
            continue
        u, v, sw, sh = cv2.boundingRect(inside.view(np.uint8))
        core, corners = occupancy(inside)
        center = 1.-np.hypot((2*u+sw-dx)/dx, (2*v+sh-dy)/dy)
        extent = np.sqrt(sw*sh/inside.size)
        if core < .22 or center < .35 or extent < .3 or corners > .6:
            continue
        agreement = np.average(iou[i, linked], weights=confidence[linked]**2)
        # A silhouette that reappears without any box is less likely to
        # include a printed border simply because the drag contained it.
        score = (.32*confidence[i] + .35*agreement + .042*min(5, len(points)) + .05*(len(unboxed) >= 3)
                 + .10*extent + .09*center + .22*core + .10*min(1., inside.mean()/.25)
                 - .42*corners - .95*max(0., inside.mean()-.72) - .68*(1.-hit/sizes[i]))
        if best is None or score > best[0]:
            best = score, linked, len(unboxed)
    if best is None:
        return None
    score, linked, support = best
    # Select a representative of the winning cluster. Its most expansive
    # member can contain extra scenery, even if its box fit was very good.
    agreement = np.average(iou[np.ix_(linked, linked)], axis=1, weights=confidence[linked]**2)
    j = linked[np.argmax(agreement+.55*confidence[linked])]
    return np.unpackbits(rows[j].bits, axis=1, count=w).view(bool), score, support


def replace(seed, box, result):
    if result is None:
        return seed
    mask, score, support = result
    common = area(seed & mask)
    size, mass = area(seed), area(mask)
    if not mass or score < 1.05 or common > .82*(size+mass-common):
        return seed
    l, t, r, b = box
    old, new = seed[t:b, l:r], mask[t:b, l:r]
    core, corners = occupancy(old)
    middle, outer = occupancy(new)
    # The ambiguous output surrounded a hole. Require a clear reversal of
    # the center/corner balance, rather than a mere change of area.
    if corners > .45 and middle-outer > core-corners+.45 and middle > .5:
        return mask
    # A complete object contains the initial part. Protect a neighboring
    # object when only box-conditioned predictions ever join the two.
    if (common >= .90*size and middle > core+.18 and old.mean() < .35
            and (support >= 3 or old.mean() < .15 and core < .3 and mass <= 10*size)):
        return mask
    if old.size > .6*seed.size and score > 1.16:
        # On a close portrait an outer garment may reach a corner. It
        # must extend the same connected silhouette, keep the core, and
        # also be found repeatedly without a box. Avoid a second subject.
        if (support >= 5 and common >= .98*size and 1.22*size < mass < 2*size
                and middle >= max(.65, core-.02) and outer < .32):
            _, ids, stats, _ = cv2.connectedComponentsWithStats(new.view(np.uint8))
            j = 1+int(np.argmax(stats[1:, 4]))
            _, _, sw, sh = cv2.boundingRect(old.view(np.uint8))
            _, _, nw, nh, main = stats[j]
            if (main > .97*mass and area(old & (ids == j)) > .96*size
                    and max((nw-sw)/(r-l), (nh-sh)/(b-t)) > .16):
                return mask
        # A torso can already cover the center. Check for an extension of
        # the same silhouette into a large empty margin (e.g. the head).
        if (support >= 4 and common >= .96*size and mass < 2.5*size
                and outer < .2 and middle > .65):
            _, _, sw, sh = cv2.boundingRect(old.view(np.uint8))
            _, _, nw, nh = cv2.boundingRect(new.view(np.uint8))
            if max((nw-sw)/(r-l), (nh-sh)/(b-t)) > .15:
                return mask
        # Fine line art may have produced disconnected specks instead of
        # a body. Do not expand an intact small object using this test.
        if (old.mean() < .15 and core < .2 and middle > .58 and common > .72*size
                and outer < .25 and mass > 2*size):
            _, _, stats, _ = cv2.connectedComponentsWithStats(old.view(np.uint8))
            if len(stats) > 2 and stats[1:, -1].max() < .45*size:
                return mask
    # Reject an enclosing graphic only if independent point masks explain
    # the central subject without it. Preserve a partly framed body.
    if (support >= 4 and score > 1.14 and common > .88*mass and old.mean() > .36
            and middle > .70 and corners-outer > .08):
        return mask
    return seed


def complexity(mask):
    """Approximate normalized inner perimeter, including holes and specks."""
    data = mask.view(np.uint8)
    return area(data != cv2.erode(data, np.ones((3, 3), np.uint8)))/np.sqrt(max(1, area(mask)))


def remove_spill(frame, seed, rows):
    """Prefer a corroborated, cleaner silhouette of the same large subject.

    Similarity to the background may support a complete model prediction,
    but it cannot erase a light item of clothing or fill holes by itself.
    """
    if len(rows) < 3 or area(seed) < .20*seed.size:
        return seed
    baseline = complexity(seed)
    if baseline < 10:
        return seed
    step = max(1, max(seed.shape)//300)
    small = seed[::step, ::step]
    mass = area(small)
    if not mass or mass > .95*small.size:
        return seed
    rgb = model_rgb8(frame[::step, ::step]).astype(np.float32)
    near = np.abs(rgb-np.median(rgb[~small], axis=0)).max(axis=2) < 16
    flat = near[~small].mean() > .70 and near[small].mean() < .35
    samples = sample_votes(rows, seed.shape[1], step)
    sizes = np.count_nonzero(samples, axis=(1, 2))
    hits = np.count_nonzero(samples & small, axis=(1, 2))
    pool = np.flatnonzero((hits >= .75*mass) & (hits >= .80*sizes))
    best, result = -np.inf, seed
    for i in pool:
        vote, sample = rows[i], samples[i]
        if vote.quality < .84 or hits[i] < .84*mass or hits[i] < .88*sizes[i]:
            continue
        linked = [rows[j] for j in pool if rows[j].quality > .45
                  and area(sample & samples[j]) > .8*area(sample | samples[j])]
        if len({v.point for v in linked}) < 3 or len({v.model for v in linked}) < 2:
            continue
        mask = np.unpackbits(vote.bits, axis=1, count=seed.shape[1]).view(bool)
        ratio = complexity(mask)/baseline
        removed = small & ~sample
        matches = area(near & removed)/max(1, area(removed))
        less_noise = baseline > 15 and ratio < .6
        less_spill = (flat and area(removed) > .035*mass and matches > .78
                      and sizes[i]-hits[i] < .02*mass and ratio < 1.6)
        score = vote.quality - .17*ratio + .12*matches*flat
        if (less_noise or less_spill) and score > best:
            best, result = score, mask
    return result


def review(predictors, frame, seed, box):
    rows = collect(box, candidates(predictors, frame, box))
    chosen = replace(seed, box, elect(seed.shape, box, rows))
    if chosen is seed:
        chosen = remove_spill(frame, seed, rows)
    if chosen is seed:
        chosen = retry_background(predictors[-1], frame, seed, box)
    return complete_part(predictors[-1], chosen, box, rows)


def opposing_views(seed, box, rows):
    """Find independent proposals for the backdrop AND a connected parent.

    Agreement on a part (e.g. a garment) does not rule out a whole person.
    A large parent on one network alone is not sufficient evidence either.
    Other views have to account for the surrounding negative space.
    """
    l, t, r, b = box
    if (len(rows) < 6 or (r-l)*(b-t) < .5*seed.size
            or not .08 < seed.mean() < .54):
        return None
    step = max(1, max(seed.shape)//240)
    part = seed[::step, ::step]
    n = area(part)
    if not n:
        return None
    samples = sample_votes(rows, seed.shape[1], step)
    masks = samples.reshape(len(rows), -1).astype(np.float32)
    hits = masks @ masks.T
    sizes = hits.diagonal()
    agreement = hits / np.maximum(1., sizes[:, None]+sizes[None, :]-hits)
    overlap = np.count_nonzero(samples & part, axis=(1, 2))
    large, outside = [], []
    for i, (row, m) in enumerate(zip(rows, samples, strict=True)):
        if row.quality < .78:
            continue
        linked = np.flatnonzero(agreement[i] > .78)
        refs = [rows[j] for j in linked]
        if len({v.point for v in refs}) < 3 or len({v.point for v in refs if not v.boxed}) < 2:
            continue
        mid, corners = occupancy(m)
        if (overlap[i] < .04*n and corners > .58 and mid < .46 and
                len({v.model for v in refs}) >= 2 and sizes[i] > .18*part.size):
            outside.append(i)
        if (overlap[i] >= .95*n and 1.35*n < sizes[i] < 4*n and
                corners < .30 and mid > .48 and sizes[i] < .86*part.size):
            large.append(i)
    pairs = []
    for i in large:
        for j in outside:
            overlap_ratio = hits[i, j]/sizes[i]
            if overlap_ratio > .18 or sizes[i]-hits[i, j] < .82*(part.size-sizes[j]):
                continue
            pairs.append((rows[i].quality+rows[j].quality-.35*overlap_ratio, i, j))
    for _, i, j in sorted(pairs, reverse=True):
        # Avoid adding a second isolated object elsewhere on the canvas.
        region = samples[i] & ~samples[j]
        _, ids = cv2.connectedComponents(region.view(np.uint8))
        support = np.bincount(ids[part])
        support[0] = 0
        idx = int(support.argmax())
        if support[idx] < .91*n or area(ids == idx) < .91*area(region):
            continue
        def full(k):
            return np.unpackbits(rows[k].bits, axis=1, count=seed.shape[1]).view(bool)
        return full(i), full(j)
    return None


def interior_points(mask, count):
    dist = cv2.distanceTransform(mask.view(np.uint8), cv2.DIST_L2, 5)
    points = []
    for _ in range(count):
        _, peak, _, point = cv2.minMaxLoc(dist)
        if peak < 2:
            break
        points.append(point)
        cv2.circle(dist, point, int(max(.13*min(mask.shape), peak*1.7)), 0, -1)
    return points


def complete_part(predictor, seed, box, rows):
    views = opposing_views(seed, box, rows)
    if views is None:
        return seed
    parent, bg = views
    positive = interior_points(seed, 1) + interior_points(parent & ~bg & ~seed, 4)
    negative = interior_points(bg & ~parent, 6)
    if len(positive) < 3 or len(negative) < 3:
        return seed
    bounds = np.float32(box)-np.float32([0, 0, 1, 1])
    expected = parent & ~bg
    votes = []
    # Different positive subsets must explain both old and new regions.
    # Reuse the last predictor's embedding, never an inverted background.
    for k in range(2, len(positive)+1):
        masks, quality, _ = predictor.predict(point_coords=np.float32(positive[:k]+negative),
            point_labels=np.int32([1]*k+[0]*len(negative)), box=bounds, multimask_output=True)
        for raw, score in zip(masks, quality, strict=True):
            if not np.isfinite(score) or score < .60:
                continue
            mask = raw > 0
            hit = area(mask & expected)
            if (area(seed & mask) < .94*area(seed) or hit < .83*area(expected)
                    or hit < .88*area(mask) or area(mask & bg) > .04*hit):
                continue
            votes.append((float(score)+hit/area(mask | expected), k, mask))
    for _, k, mask in sorted(votes, key=lambda v: -v[0]):
        if any(j != k and area(v & mask) > .88*area(v | mask) for _, j, v in votes):
            return mask
    return seed


def background_points(frame, seed, box):
    """Find interior and exclusion prompts only for a nearly solid backdrop."""
    l, t, r, b = box
    selected = seed[t:b, l:r]
    if selected.size < .6*seed.size or not .22 < selected.mean() < .86:
        return None
    core, corners = occupancy(selected)
    if corners < .75 or core > .32:
        return None
    step = max(1, max(seed.shape)//320)
    sample = selected[::step, ::step]
    if not sample.any() or sample.all():
        return None
    colors = model_rgb8(frame[t:b:step, l:r:step]).astype(np.float32)
    typical = np.median(colors[sample], axis=0)
    similar = np.max(np.abs(colors-typical), axis=2) < 22
    # A monochrome drawing can have the same paper tone on both sides of
    # the outline. Look for concentration and separation, not an absolute
    # ceiling on how much of the subject can resemble its background.
    background = similar[sample].mean()
    if background < .85 or background-similar[~sample].mean() < .50:
        return None
    h, w = selected.shape
    dist = cv2.distanceTransform((~selected).view(np.uint8), cv2.DIST_L2, 5)
    y, x = np.ogrid[:h, :w]
    dist *= np.maximum(0., 1.-np.hypot((x/w-.5)*1.5, (y/h-.5)*1.5))
    peak = dist.max()
    positive = []
    for _ in range(5):
        _, score, _, (u, v) = cv2.minMaxLoc(dist)
        if score < max(2, peak*.28):
            break
        positive.append((u+l, v+t))
        cv2.circle(dist, (u, v), int(max(.12*min(w, h), peak*1.6)), 0, -1)
    if len(positive) < 3:
        return None
    dist = cv2.distanceTransform(selected.view(np.uint8), cv2.DIST_L2, 5)
    negative = []
    for left, top in ((0, 0), (.78, 0), (0, .78), (.78, .78)):
        u, v = round(w*left), round(h*top)
        _, score, _, (x, y) = cv2.minMaxLoc(dist[v:v+round(h*.22), u:u+round(w*.22)])
        if score > 2:
            negative.append((x+u+l, y+v+t))
    if len(negative) >= 3:
        return positive, negative


def retry_background(predictor, frame, seed, box):
    """Ask the image model again. Never return the inverse as a prediction."""
    points = background_points(frame, seed, box)
    if points is None:
        return seed
    positive, negative = points
    # Reuse the full image embedding from the final predictor in candidates().
    bounds = np.float32(box)-np.float32([0, 0, 1, 1])
    total = seed.size-area(seed)
    votes = []
    for count in range(2, len(positive)+1):
        masks, scores, _ = predictor.predict(point_coords=np.float32(positive[:count]+negative),
            point_labels=np.int32([1]*count+[0]*len(negative)), box=bounds, multimask_output=True)
        for raw, quality in zip(masks, scores, strict=True):
            if not np.isfinite(quality) or quality < .48:
                continue
            mask = raw > 0
            overlap = area(mask & seed)
            hit = area(mask)-overlap
            if hit < .70*total or overlap > .06*hit:
                continue
            if any(not mask[y, x] for x, y in positive[:count]) or any(mask[y, x] for x, y in negative):
                continue
            votes.append((count, float(quality)+hit/(total+overlap), mask))
    for count, _, mask in sorted(votes, key=lambda a: -a[1]):
        if any(other != count and area(mask & v) > .80*area(mask | v) for other, _, v in votes):
            return mask
    return focus_foreground(predictor, seed, box, positive, negative)


def focus_foreground(predictor, seed, box, positive, negative):
    """A wide drag can return a smooth backdrop even with signed prompts.

    Ask about the dominant enclosed object at its own scale. The enclosing
    shape only proposes a new box. Never return the negative of the initial
    prediction. Require a fresh consensus across boxed and unboxed prompts.
    """
    l, t, r, b = box
    selected = seed[t:b, l:r]
    if selected.mean() < .45 or min(r-l, b-t) < 32:
        return seed
    _, labels, stats, _ = cv2.connectedComponentsWithStats((~selected).view(np.uint8))
    if len(stats) < 2:
        return seed
    main = 1+int(np.argmax(stats[1:, 4]))
    x, y, w, h, size = (int(v) for v in stats[main])
    if size < .72*area(~selected) or w*h > .85*selected.size or min(w,h) < 20:
        return seed
    inside = [(u,v) for u,v in positive if labels[v-t,u-l] == main]
    if len(inside) < 3:
        return seed
    crop = np.float32([x+l,y+t,x+l+w-1,y+t+h-1])
    proposals = []
    for points, bounds in [(inside, None), (inside[:2], crop), (inside, crop)]:
        masks, scores, _ = predictor.predict(point_coords=np.float32(points+negative),
            point_labels=np.int32([1]*len(points)+[0]*len(negative)), box=bounds, multimask_output=True)
        for raw, score in zip(masks, scores, strict=True):
            if not np.isfinite(score) or score < .57:
                continue
            mask = raw > 0
            hit = area(mask[t:b,l:r] & (labels == main))
            if (hit < .78*size or hit < .88*area(mask)
                    or any(not mask[v,u] for u,v in inside)
                    or any(mask[v,u] for u,v in negative)):
                continue
            proposals.append((float(score)+hit/(area(mask)+size-hit), bounds is None, mask))
    for _, free, mask in sorted(proposals, key=lambda v:-v[0]):
        if any(free != other and area(mask & m) > .83*area(mask | m) for _,other,m in proposals):
            return mask
    return seed
