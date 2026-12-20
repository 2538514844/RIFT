"""Separate a small, independently recognizable object held by the subject.

A dropped limb is worse than a retained object. Never infer an attachment
from minority votes alone. The unsplit result is always available for review.
"""
import cv2
import numpy as np

from source_frames import model_rgb8, native_crop

area = np.count_nonzero


def candidates(seed, masks, info):
    """Use only alternatives that identified the same, nearly complete object."""
    x, y, w, h = cv2.boundingRect(seed.view(np.uint8))
    size = area(seed)
    if size < 800 or max(w, h) >= min(seed.shape)*.43 or size >= .115*seed.size:
        return
    region = np.s_[max(0, y-3):y+h+3, max(0, x-3):x+w+3]
    body = seed[region]
    compatible = []
    for m, data in zip(masks, info, strict=True):
        if data['multi'] or data['quality'] < .55:
            continue
        overlap = area(m[region] & body)
        if overlap >= .70*size and area(m)-overlap <= .09*size:
            compatible.append(m[region])
    if len(compatible) < 3:
        return
    pool = np.stack(compatible)
    optional = body & (pool.mean(0) < .81)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(optional.view(np.uint8), 8)
    radius = cv2.distanceTransform(body.view(np.uint8), cv2.DIST_L2, 5)
    for j in np.argsort(-stats[:, 4]):
        if not j or not .019*size < stats[j, 4] < .18*size:
            continue
        part = labels == j
        votes = pool[:, part].mean(-1)
        if votes.min() >= .32 or votes.mean() > .74 or radius[part].max() > .45*radius.max():
            continue
        dist = cv2.distanceTransform(part.view(np.uint8), cv2.DIST_L2, 5)
        if dist.max() < 2.5:
            continue
        # Start inside the disputed region and add separated interior points.
        Y, X = np.where(part)
        prompts = []
        for _ in range(4):
            v, u = np.unravel_index(dist.argmax(), dist.shape)
            if not prompts:
                peak = dist[v, u]
            elif dist[v, u] < peak*.37:
                break
            prompts.append((region[1].start+u, region[0].start+v))
            dist[Y, X] *= np.minimum(np.hypot(X-u, Y-v)/max(5., peak*2.5), 1.)
        yield region, pool, part, np.asarray(prompts, dtype=np.float32)


def proposals(predictor, frame, seed, region, points):
    """Ask about the small object itself in different native-pixel windows."""
    x, y, w, h = cv2.boundingRect(seed.view(np.uint8))
    size = area(seed)
    seen = set()
    for scale in (4., 2.4, 1.48):
        tile, (l, t) = native_crop(frame, (x+w//2, y+h//2), round(max(w, h)*scale))
        u, v = tile.shape[:2]
        window = (l, t, u, v)
        if window in seen:
            continue
        seen.add(window)
        predictor.set_image(model_rgb8(tile))
        coords = points-np.float32([l, t])
        queries = [coords[:, None, :]]
        if len(points) > 1:
            queries.append(coords)
        for query in queries:
            masks, conf, _ = predictor.predict(point_coords=query,
                point_labels=np.ones(query.shape[:-1], np.int32), multimask_output=True)
            for raw, quality in zip(masks.reshape(-1, u, v), conf.ravel(), strict=True):
                if quality < .45:
                    continue
                m = raw > 0
                mass = area(m)
                if .012*size < mass < .26*size:
                    r = np.zeros_like(seed)
                    r[t:t+u, l:l+v] = m
                    yield r[region].copy(), mass, float(quality), window


def select(body, pool, part, guesses, image=None):
    """A retained part must explain an actual full-object alternative."""
    size = area(body)
    eligible = []
    for mask, mass, quality, window in guesses:
        inside = mask & body
        count = area(inside)
        if not .02*size < count < .18*size or count < .8*mass:
            continue
        eligible.append((inside, quality, count/size, count/mass, window))
    best = None
    top = -1.
    enclosing = []
    for mask, quality, ratio, coverage, _ in eligible:
        if quality < .61 or not .03 <= ratio <= .16 or coverage < .84:
            continue
        hit = area(mask & part)/area(part)
        votes = pool[:, mask].mean(-1)
        if hit < .75 or votes.min() >= .32 or votes.mean() > .78:
            continue
        # Explain both the missing pixels and the shape of the proposed object.
        match = max(area(mask & ~v)/max(area(mask), area(body & ~v)) for v in pool)
        if match < .50:
            continue
        similar = [(conf, window) for other, conf, _, _, window in eligible
                   if area(mask & other) >= .7*area(mask | other)]
        if len(similar) < 4 or len({v for _, v in similar}) < 2:
            continue
        keep = body & ~mask
        _, _, st, _ = cv2.connectedComponentsWithStats(keep.view(np.uint8), 8)
        if st[1:, 4].max() < .94*area(keep):
            continue
        score = (.43*match + .14*quality + .25*hit + .12*coverage
                 + .08*max(c for c, _ in similar) + .20*min(ratio/.09, 1.))
        if (image is not None and quality > .72 and coverage > .89 and hit > .84
                and len(similar) >= 8 and len({v for _, v in similar}) >= 3):
            enclosing.append((quality, mask))
        if match >= .66 and score > top:
            top, best = score, mask
    if best is not None and enclosing:
        # A partial proposal (e.g. just a blade) can match the disputed
        # area perfectly. A larger object must also explain those pixels,
        # and the extension must resemble the item more than the subject.
        fg = histogram(image, best)
        for quality, mask in sorted(enclosing, key=lambda a: -a[0]):
            extra = mask & ~best
            if (area(mask & best) < .88*area(best)
                    or not .28*area(best) < area(extra) < .92*area(best)):
                continue
            bg = histogram(image, body & ~mask)
            match = lookup(fg/(fg+bg+.001), image[extra])
            if match.mean() > .70 and (match > .5).mean() > .76:
                return mask
    return best


def histogram(image, mask):
    h = cv2.calcHist([image], [0, 1, 2], mask.view(np.uint8), [16]*3, [0, 256]*3)
    total = max(1, h.sum())
    for axis in range(3):
        v = np.pad(h, [(1, 1) if i == axis else (0, 0) for i in range(3)], 'edge')
        h = (np.take(v, range(16), axis=axis) + 2*h + np.take(v, range(2, 18), axis=axis))*.25
    return h/total


def lookup(colors, pixels):
    if pixels.dtype == np.uint16:
        pixels = np.rint(pixels/257.).astype(np.uint8)
    return colors[tuple((pixels//16).T)]


def find(predictor, frame, seed, masks, info):
    """Return one highly distinctive attachment, never a new subject."""
    for attempt, (region, pool, part, points) in enumerate(candidates(seed, masks, info)):
        if attempt >= 2:
            break
        tile = frame[region]
        if tile.dtype == np.uint16:
            tile = np.rint(tile/257.).astype(np.uint8)
        found = select(seed[region], pool, part, proposals(predictor, frame, seed, region, points), tile)
        if found is None:
            continue
        body = seed[region] & ~found
        fg, bg = histogram(tile, found), histogram(tile, body)
        colors = fg/(fg+bg+.001)
        if lookup(colors, tile[found]).mean() < .74 or lookup(colors, tile[body]).mean() > .20:
            continue
        mask = np.zeros_like(seed)
        mask[region] = found
        return mask, colors
    return None


def filter_prediction(image, colors, foreground, a, b):
    """Require two local trackers and prompt appearance. Treat drift as unknown."""
    mask = foreground > .5
    size = area(mask)
    lower = np.minimum(a, b)
    prob = (a+b)*.5
    candidate = (prob > .57) & (lower > .20)
    hit = area(candidate & mask)
    if not .003*size < hit < .23*size or hit < .60*area(candidate):
        return foreground
    _, ids, stats, _ = cv2.connectedComponentsWithStats(candidate.view(np.uint8), 8)
    exclude = np.zeros_like(mask)
    for j in np.argsort(-stats[:, 4]):
        if not j or stats[j, 4] < max(10, .1*hit, .006*size):
            continue
        sub = ids == j
        if lower[sub].mean() < .76:
            continue
        match = lookup(colors, image[sub])
        if match.mean() > .58 and (match > .52).mean() > .5:
            exclude[sub] = ((match > .16) & (prob[sub] > .7)) | ((match > .035) & (lower[sub] > .97))
    from resolve import subtract
    return subtract(foreground, exclude)
