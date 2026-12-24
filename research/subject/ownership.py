"""Candidate objects and ownership, independent of edge and effect rendering.

Object masks are proposed by image segmentation, then followed separately.
A similar color or a box near the subject alone never establishes ownership.
No frame numbers, palette, class names or file names participate in scoring.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from attachments import histogram, lookup
from matte_motion import bgr8, crop_box, region
from resolve import iou
from source_frames import model_rgb8, native_crop

area = np.count_nonzero


@dataclass
class Proposal:
    mask: np.ndarray
    quality: float
    views: int
    enclosing: float
    colors: np.ndarray
    verified: bool = False
    slender: bool = False
    compact: bool = False
    rank: float = 0.
    support: float = 0.
    kind: str = ''
    strength: float = 0.


def appearance(frame, body, item):
    image = bgr8(frame)
    a, b = histogram(image, item), histogram(image, body & ~item)
    return a/(a+b+.001)


@dataclass
class Evidence:
    center: np.ndarray
    contact: np.ndarray
    body: np.ndarray
    scale: float
    size: int
    near: float
    gap: float
    agreement: float
    match: float
    inside: float
    extent: float
    visible: bool


def contact_radius(scale):
    return max(2.5, .033*scale)


def describe(body, item, origin=(0, 0), agreement=1., match=1., inside=0.):
    """Measure contact with visible foreground, not the person's rectangle."""
    count, size = area(body), area(item)
    if not count or not size:
        return None
    x, y, w, h = cv2.boundingRect(body.view(np.uint8))
    _, _, iw, ih = cv2.boundingRect(item.view(np.uint8))
    scale = max(w, h)
    reach = max(2., scale*.025)
    distance = cv2.distanceTransform((~body).view(np.uint8), cv2.DIST_L2, 5)
    yy, xx = np.where(item)
    dist = distance[yy, xx]
    gap = float(dist.min())
    contact = dist <= max(gap+1., reach)
    low = np.array([xx[contact].mean(), yy[contact].mean()])+origin
    center = np.array([xx.mean(), yy.mean()])+origin
    # Contact is proportional to local thickness, not the mass of a sword.
    thickness = min(iw, ih, 1.6*size/max(iw,ih))
    near = min(1., area(dist <= reach)/max(3., .44*thickness*reach))
    extent = max(iw, ih)/scale
    visible = (.0007*count <= size <= .48*count and extent < 1.16 and
               gap <= contact_radius(scale) and near > .19)
    return Evidence(center, low, np.array([x+w*.5, y+h*.5])+origin,
                    scale, size, near, gap, float(agreement), float(match),
                    float(inside), extent, visible)


def related(a, b, frames=1):
    """Compare object and contact motion in subject-relative coordinates."""
    if a is None or b is None or not a.visible or not b.visible:
        return False
    ratio = min(a.size, b.size)/max(a.size, b.size)
    size = min(a.scale, b.scale)
    if ratio < .27 or size < .55*max(a.scale, b.scale):
        return False
    relative = (a.center-a.body)/a.scale-(b.center-b.body)/b.scale
    grip = (a.contact-a.body)/a.scale-(b.contact-b.body)/b.scale
    drift = np.linalg.norm(relative)
    pivot = np.linalg.norm(grip)
    # A rotating tool can swing quickly about a stable hand. By contrast,
    # an object moving with the camera can be close for a frame but will
    # not retain its contact point across the approach and departure.
    return bool((drift < .112*frames and pivot < .16*frames)
                or (pivot < .075*frames and drift < .29*frames))


def contact_motion(here, peers):
    """Distinguish a moving grip from a surface the actor passes.

    Compare center, point of contact and actor over the same time span.
    A swinging object can move faster than its grip. No conclusion can be
    drawn from a still camera and a still actor alone.
    """
    samples = [here, *peers]
    center = np.asarray([v.center for v in samples])
    body = np.asarray([v.body for v in samples])
    hand = np.asarray([v.contact for v in samples])
    def span(p):
        return float(np.linalg.norm(np.ptp(p, axis=0)))
    travel = span(body)
    shift = span(center)
    drift = span(center-hand)
    moving = travel > max(2., .016*here.scale)
    coupled = moving and drift < max(3., .45*shift) and shift > max(1.5, .22*travel)
    # A stationary prop steadily slipping past a moving person should not
    # become theirs merely because a whole-object mask once included it.
    against = (len(peers) >= 2 and travel > max(6., .055*here.scale)
               and shift < .18*travel and span(hand-body) > .6*travel)
    return coupled, against


def solid_shape(mask):
    """Check whether a disputed compact extension looks like a rigid part.

    Measure rectangularity after rotation. A comb, glove or open palm has
    a different convex hull from a solid cuboid, even at the same aspect.
    This test only applies to an otherwise ambiguous compact protrusion.
    """
    _, _, w, h = cv2.boundingRect(mask.view(np.uint8))
    if min(w,h) < 5:
        return False
    contour = max(cv2.findContours(mask.view(np.uint8), cv2.RETR_EXTERNAL,
                                    cv2.CHAIN_APPROX_SIMPLE)[0], key=cv2.contourArea)
    mass = cv2.contourArea(contour)
    width, height = cv2.minAreaRect(contour)[1]
    return (mass > .78*width*height and mass > .91*cv2.contourArea(cv2.convexHull(contour))
            and mass > .70*area(mask))


def belongs(row, index, *, seed=False, known=False, static=False, enclosing=0., slender=False, reliable=False):
    here = row.get(index)
    if here is None or not here.visible or here.agreement < .48:
        return False
    if static:
        return bool(known or (here.agreement > .68 and here.near > .52
                    and (here.inside > .70 or enclosing > .72)))
    peers = []
    for direction in (-1, 1):
        previous = here
        for offset in range(1, 4):
            other = row.get(index+direction*offset)
            # Allow a wider arc only for strongly identified objects with
            # two independently confident trackers through the turn.
            swing = (reliable and other is not None and
                     min(previous.agreement, other.agreement) > .82 and
                     min(previous.match, other.match) > .32 and
                     min(previous.near, other.near) > .44)
            if (other is None or not related(previous, other, 1.6 if swing else 1.) or other.agreement < .5
                    or other.match < .13):
                break
            peers.append(other)
            previous = other
    coupled, against = contact_motion(here, peers)
    if against:
        return False
    if known and (seed or here.inside > .76 and here.match > .44):
        return bool(peers or here.agreement > .82 and here.inside > .82 and here.near > .55)
    if slender and here.inside > .84 and here.agreement > .64 and peers:
        return True
    if reliable and peers and here.near > .42 and here.agreement > .74:
        # An end of a swing can be valid on only one temporal side.
        # Require a tracked grip, a compatible pose and the actual object
        # appearance. Do not fill a gap between separated observations.
        if (here.match > .23 and (here.inside > .62 or enclosing > .72 or coupled)
                and (len(peers) > 1 or here.agreement > .84 and here.match > .42)):
            return True
    if len(peers) < 2 or here.match < .19 or here.near < .34:
        return False
    if here.inside > .5 and here.agreement > .65:
        return True
    if here.agreement < .68 or here.match < .36:
        return False
    # Omitted objects require evidence of a stable attachment, with
    # stronger motion dependence if no whole-object proposal included it.
    if enclosing >= .60 or known:
        return True
    return bool(coupled and here.near > .55)


def _votes(seed, masks, info):
    total = area(seed)
    if not total:
        return []
    keep = []
    for m, meta in zip(masks, info, strict=True):
        if meta['quality'] < .55:
            continue
        overlap = area(m & seed)
        if overlap >= .70*total and overlap >= .68*area(m):
            keep.append(m)
    return keep


def thin_projections(seed):
    """Find elongated tips for fresh recognition, never for direct painting.

    A point on either side of the boundary will miss a narrow rod entirely.
    Trace the part of the foreground extending furthest beyond its thick
    core. Recheck open shapes and narrow shafts at several distances.
    """
    _, _, w, h = cv2.boundingRect(seed.view(np.uint8))
    span = max(w, h)
    if span < 32:
        return []
    width = cv2.distanceTransform(seed.view(np.uint8), cv2.DIST_L2, 5)
    radius = max(2.5, min(.04*span, float(width.max())*.45))
    core = width >= radius
    if not core.any():
        return []
    reach = cv2.distanceTransform((~core).view(np.uint8), cv2.DIST_L2, 5)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(
        (seed & (reach > radius*1.25)).view(np.uint8))
    pieces = []
    for k in np.flatnonzero((stats[:,4] > max(10, .0015*area(seed))) &
                            (stats[:,4] < .22*area(seed))):
        if not k:
            continue
        x,y,dx,dy,mass = stats[k]
        long = max(dx,dy)
        if long < .12*span or long**2 < 3.5*mass:
            continue
        sl = np.s_[y:y+dy, x:x+dx]
        v, u = np.where(labels[sl] == k)
        distance = reach[sl][v,u]
        if distance.max() < .09*span:
            continue
        thickness = width[sl][v,u]
        points = []
        for depth in (.85,.53,.22):
            factor = abs(distance/max(1.,distance.max())-depth)
            j = np.argmax(thickness/(1+12*factor))
            points.append((int(x+u[j]),int(y+v[j])))
        pieces.append((long,points))
    return [pt for _,pts in sorted(pieces,reverse=True)[:3] for pt in pts]


def _prompts(seed, views, maximum):
    """Target disputed projections and perimeter contacts in all directions."""
    from dominant import interior_points
    y, x = np.where(seed)
    if len(x) < 125:
        return []
    scale = max(np.ptp(x), np.ptp(y))
    outside = cv2.distanceTransform((~seed).view(np.uint8), cv2.DIST_L2, 5)
    inside = cv2.distanceTransform(seed.view(np.uint8), cv2.DIST_L2, 5)
    out = thin_projections(seed)
    if views:
        freq = np.zeros_like(inside)
        for v in views:
            freq += v
        freq /= len(views)
        for m in ((freq >= .13) & ~seed & (outside < .32*scale),
                  (freq < .84) & seed & (inside < .16*scale)):
            out.extend(interior_points(m, 6))
    # Uniformly cover contact neighborhoods. Both the outside and inside
    # are useful, including items that every full-body mask already kept.
    contours = cv2.findContours(seed.view(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
    if not contours:
        return out
    line = max(contours, key=cv2.contourArea).reshape(-1, 2)
    radius = max(4, round(.048*scale))
    samples = min(len(line), maximum)
    for k in range(samples):
        j = k*len(line)//samples
        a, b = line[(j-radius)%len(line)], line[(j+radius)%len(line)]
        direction = np.float32((b[1]-a[1], a[0]-b[0]))
        direction /= max(np.linalg.norm(direction), .001)
        for orientation in (1, -1):
            u, v = np.rint(line[j]+direction*orientation*radius).astype(int)
            if 0 <= v < seed.shape[0] and 0 <= u < seed.shape[1]:
                if not any((u-p)**2+(v-q)**2 < .42*radius**2 for p, q in out):
                    out.append((u, v))
    return out


def _candidates(predictor, image, body, points, *, sides=None):
    """Aggregate proposal agreement across independent prompts and views."""
    from reframe import point_masks
    x, y, dx, dy = cv2.boundingRect(body.view(np.uint8))
    span = max(dx, dy)
    total = area(body)
    groups = []
    visited = set()
    for side in sides or (round(2.4*span), round(1.46*span)):
        view, (l, t) = native_crop(image, (x+dx//2, y+dy//2), max(64, side))
        vh, vw = view.shape[:2]
        key = (l, t, vw, vh)
        if key in visited:
            continue
        visited.add(key)
        local = np.float32([(a-l, b-t) for a,b in points if l <= a < l+vw and t <= b < t+vh])
        if not len(local):
            continue
        predictor.set_image(model_rgb8(view))
        for raw, prompt, quality in point_masks(predictor, local, vw, vh):
            if quality < .54:
                continue
            size = area(raw)
            if not max(15, .0012*total) < size < .32*total:
                continue
            a, b, sw, sh = cv2.boundingRect(raw.view(np.uint8))
            if min(a, b, vw-a-sw, vh-b-sh) < 2 or max(sw, sh) < .068*span:
                continue
            # Keep compact crops. A full grid for every small object can
            # retain hundreds of megabytes on a single 4K frame.
            mask = raw[b:b+sh, a:a+sw]
            left, top = l+a, t+b
            for group in groups:
                if min(size, group['area']) < .65*max(size, group['area']):
                    continue
                prior = group['mask']
                gx, gy = group['origin']
                u, v = max(left, gx), max(top, gy)
                r, d = min(left+sw, gx+prior.shape[1]), min(top+sh, gy+prior.shape[0])
                if r <= u or d <= v:
                    continue
                overlap = area(prior[v-gy:d-gy, u-gx:r-gx] & mask[v-top:d-top, u-left:r-left])
                if overlap > .67*(size+group['area']-overlap):
                    group['points'].add(tuple(local[prompt]+[l,t]))
                    group['views'].add(key)
                    if quality > group['score']:
                        group.update(mask=mask.copy(), origin=(left, top), area=size, score=quality)
                    break
            else:
                if len(groups) < 40:
                    groups.append(dict(mask=mask.copy(), origin=(left, top), area=size, views={key}, score=quality,
                                       points={tuple(local[prompt]+[l,t])}))
    return groups


def tool_views(predictor, image, body, references):
    """Query the perimeter and interior gaps on one native detail view."""
    from dominant import interior_points
    points = _prompts(body, references, 30)
    # The grip may be fully inside the silhouette. Use gaps for prompts
    # only, never as pixels to be filled.
    hull = np.zeros_like(body, dtype=np.uint8)
    cv2.fillConvexPoly(hull, cv2.convexHull(cv2.findNonZero(body.view(np.uint8))), 1)
    points.extend(interior_points(hull.view(bool) & ~body, 6))
    return _candidates(predictor, image, body, points, sides=[max(body.shape)])


def semantic_hints(reader, image, groups):
    """Batch the small crops, not a 4K plane for every SAM proposal."""
    hints = {}
    if reader is None:
        return hints
    indices, regions = [], []
    def flush():
        for k, hint in zip(indices, reader(image, regions), strict=True):
            hints[k] = hint
        indices.clear()
        regions.clear()
    for k, group in enumerate(groups):
        count, n = len(group['points']), len(group['views'])
        if (count < 2 and n < 2) or group['score'] < .63:
            continue
        x, y = group['origin']
        dy, dx = group['mask'].shape
        part = np.zeros(image.shape[:2], bool)
        part[y:y+dy, x:x+dx] = group['mask']
        indices.append(k)
        regions.append(part)
        if len(indices) == 5:
            flush()
    if indices:
        flush()
    return hints


def discover(predictor, frame, seed, masks=(), info=(), static=False, maximum=18, reader=None):
    """Offer independently segmented attachments for motion tests."""
    x, y, w, h = cv2.boundingRect(seed.view(np.uint8))
    span = max(w, h)
    if span < 32 or area(seed) < 350:
        return []
    roi = crop_box(seed, round(.78*span))
    sl = region(roi)
    image = bgr8(frame[sl])
    body = seed[sl]
    views = _votes(body, [m[sl] for m in masks], info)
    points = _prompts(body, views, maximum)
    if not points:
        return []
    groups = _candidates(predictor, image, body, points)
    hints = semantic_hints(reader, image, groups)
    selected = []
    total = area(body)
    for k, group in enumerate(groups):
        quality = group['score']
        size = group['area']
        count, n = len(group['points']), len(group['views'])
        if (count < 2 and n < 2) or quality < .63:
            continue
        hint = hints.get(k)
        recognized = hint is not None and hint.supported
        x1, y1 = group['origin']
        sh, sw = group['mask'].shape
        part = np.zeros_like(body)
        part[y1:y1+sh, x1:x1+sw] = group['mask']
        kept = body & ~part
        inside = area(body & part)/size
        coverage = [area(v & part)/size for v in views]
        enclosing = max(coverage, default=0.)
        support = float(np.mean(coverage)) if coverage else 0.
        disputed = (min(coverage, default=1.) < .36 and enclosing > .72
                    and (.16 < support < .93 or len(coverage) <= 3))
        evidence = describe(kept, part, inside=inside)
        if evidence is None or not evidence.visible or evidence.near < (.23 if recognized else .44):
            continue
        # A segmentation of an interior arm, face or jacket has no right to
        # become an independent item merely because it has a distinct color.
        exposed = cv2.dilate(part.view(np.uint8), K3) > 0
        ring = exposed & ~part
        touching = area(ring & kept)/max(1, area(ring))
        slender = max(sw, sh)**2 > 3.2*size
        repeat = n >= 2 or count >= 3
        long_tip = (max(sw, sh)**2 > 7.*size and max(sw,sh) > .21*span and
                    repeat and count >= 2 and inside > .78 and touching < .52)
        # A compact protrusion can share the actor's colors. Consensus on
        # its shape, a narrow connection and motion can disambiguate it.
        # Restrict this fallback to a substantial independent object with
        # an exposed perimeter. Skin, fabric and interior patches stay put.
        compact = (not static and repeat and quality >= .79 and
                   min(sw, sh) >= .48*max(sw, sh) and size > .56*sw*sh
                   and .009*total < size < .19*total and touching < .74
                   and solid_shape(group['mask']))
        if hint and hint.kind == 'block':
            recognized = recognized and compact
        if hint and (hint.rejected or not recognized and not disputed and
                     hint.kind in ('hand','body','clothes','scene','ui')):
            continue
        if hint and not recognized:
            if compact and not disputed:
                continue
            if (not long_tip and not (slender and .10 < support < .92 and
                                      touching < .47 and count >= 2 and quality > .74)):
                continue
            if hint.score < -6.6 or not disputed and not long_tip:
                continue
        if (touching < .024 and not long_tip and not (repeat and evidence.gap <= 2 and evidence.near > .6)
                or touching > .60 and not (compact or disputed or recognized)):
            continue
        if inside < .2 and not disputed and touching < .04 and not compact:
            continue
        if recognized:
            # A semantic hint can re-open a shape that the whole-person
            # segmentation missed. It cannot validate a tiny interior patch.
            if (touching > .83 and not disputed and inside > .7 and not slender or
                    inside < .3 and (quality < .72 or n < 2 or touching < .06)):
                continue
            if static and not disputed and inside < .76:
                continue
        elif inside > .70:
            if not disputed and not compact and not long_tip and not (slender and quality > .84 and count >= 2 and touching < .28):
                continue
            if count < 2 and quality < .82:
                continue
        elif static and (not disputed or n < 2 and count < 3):
            continue
        elif inside < .30 and not disputed:
            if quality < .76 or (n < 2 and count < 3) or size > total*.22:
                continue
        colors = appearance(image, body, part)
        unique = lookup(colors, image[part]).mean()
        if compact:
            # A similar-looking sleeve, boot or face on a low-resolution
            # character may be cuboid as well. Check for a distinct material
            # boundary around the actual grip instead of trusting a class.
            border = (cv2.dilate(part.view(np.uint8), K3, iterations=3) > 0) & kept
            if (not border.any() or unique-lookup(colors, image[border]).mean() < .36
                    or not disputed and inside >= .75 and area(border) < .24*area(
                        cv2.dilate(part.view(np.uint8), K3, iterations=3).view(bool) & ~part)):
                continue
        if unique < (.12 if long_tip else .24 if recognized else .28 if compact else .52 if disputed else .66):
            continue
        # Prefer objects that explain a whole-instance disagreement over a
        # named semantic class. No prompt or fixed color identifies a tool.
        score = (quality+.16*disputed+.08*n+.04*min(count,4)+.09*slender+
                 .1*unique+.21*compact+.38*long_tip+.16*support)
        kind = hint.kind if recognized else ''
        strength = min(1., max(0., (hint.score+5.)/6.)+.06*hint.margin) if recognized else 0.
        if recognized:
            score += .30+.23*strength
        selected.append((float(score), group, quality, n, enclosing, colors, long_tip, compact,
                         kind, strength, support))
    out = []
    for row in sorted(selected, key=lambda x:-x[0]):
        rank, group, quality, n, enclosing, colors, thin, compact, kind, strength, support = row
        full = np.zeros_like(seed)
        x1, y1 = group['origin']
        sh, sw = group['mask'].shape
        full[sl][y1:y1+sh, x1:x1+sw] = group['mask']
        if any(area(full & p.mask) > .3*min(area(full), area(p.mask)) for p in out):
            continue
        out.append(Proposal(full, float(quality), n, float(enclosing), colors,
                            slender=bool(thin), compact=bool(compact), rank=rank,
                            support=support, kind=kind, strength=strength))
        if len(out) >= 3:
            break
    return out


K3 = np.ones((3, 3), np.uint8)


def choose_views(records, pin, length, fps, limit=2):
    """Samples for a fresh recognition pass if the prompt view misses an item."""
    candidates = []
    for i, record in records.items():
        state, score, code = record[:3]
        if state not in ('auto', 'found') or score < 78 or abs(pin-i) < max(3, fps*.13) or not code:
            continue
        candidates.append((score, i))
    # Prefer reliable views separated in time. No cached label or frame id
    # determines which object the image model is asked about.
    chosen = []
    for _, i in sorted(candidates, key=lambda a: -(a[0]+4*abs(a[1]-pin)/max(1,length))):
        if any(abs(j-i) < max(4, min(.25*length,fps*.6)) for j in chosen):
            continue
        chosen.append(i)
        if len(chosen) >= limit:
            break
    return chosen


def diverse_views(records, pin, shape, fps, limit=6):
    """Search different poses on both sides, including short occlusions.

    A high tracker score alone strongly favors several nearly identical
    profiles. Use a small silhouette for diversity and a native-distance
    protrusion score. Never replace a frame or resample a matte with it.
    """
    from alpha_codec import unpack_alpha
    candidates = []
    low, high = min(records), max(records)
    gap = max(3, round(.14*fps))
    step = max(1, (high-low)//96)
    for i in sorted(records):
        state, score, code = records[i][:3]
        if (not code or state in ('lost', 'hidden') or abs(pin-i) < gap
                or score < 54 or (i-low) % step):
            continue
        matte = unpack_alpha(code, shape)
        roi = crop_box(matte, 2)
        body = matte[region(roi)] >= 128
        if min(body.shape) < 24 or area(body) < 350:
            continue
        feature = cv2.resize(body.view(np.uint8)*255, (32, 32), interpolation=cv2.INTER_AREA) > 127
        density = area(body)/body.size
        extension = len(thin_projections(body)) > 0
        candidates.append((i, feature, score, area(body), density, extension))
    if not candidates:
        return []
    size = np.median([r[3] for r in candidates])
    span = max(1, high-low)
    selected, features = [pin], []
    while len(selected) <= limit:
        options = []
        for i, feature, score, mass, density, extension in candidates:
            delta = min(abs(j-i) for j in selected)
            if delta < gap:
                continue
            novelty = 1-max((iou(feature, v) for v in features), default=1.)
            quality = min(score/88, 1.)*min(1., mass/size, 2.*size/mass)
            # Spacing is saturated, so a change of pose within the same
            # shot can be more useful than a distant, near-duplicate view.
            spacing = min(1., delta/max(gap, span/(1.3*limit)))
            rank = (.43*quality+.14*spacing+.22*novelty+.09*extension+
                    .12*min(1., (1-density)*1.55))
            options.append((rank, i, feature))
        if not options:
            break
        _, i, feature = max(options, key=lambda row:row[0])
        selected.append(i)
        features.append(feature)
    return selected[1:]


def follow(net, source, pin, item, limits, windows, side, tracks, progress):
    """Track independently, never use a carried object as the body template."""
    from inference import directions
    from propagate import context_size, propagate
    x, y, w, h = cv2.boundingRect(item.view(np.uint8))
    # If the detail view would cut a tool in half, use the whole context
    # and a local native-pixel view centered on the actor instead.
    choices = []
    if windows:
        for edge in (side, max(192, round(.68*side/16)*16)):
            tile, (l, t) = native_crop(source[pin], windows[pin][:2], edge)
            if l <= x and t <= y and x+w <= l+tile.shape[1] and y+h <= t+tile.shape[0]:
                choices.append(dict(windows=windows, side=edge))
    # The pixel budget often caps 480 and 672 at the same actual size.
    # Require two different views and skip a scale that lost the prompt.
    size = context_size(source.w, source.h)
    seen = set()
    for scale in (480, max(16, round(.78*min(size))), max(16, round(.62*min(size)))):
        if len(choices) >= 2:
            break
        shape = context_size(source.w, source.h, scale)
        if shape in seen or not cv2.resize(item.view(np.uint8), shape, interpolation=cv2.INTER_NEAREST_EXACT).any():
            continue
        seen.add(shape)
        choices.append(dict(context=scale))
    if len(choices) < 2:
        return
    for out, cfg in zip(tracks, choices, strict=True):
        for order in directions(pin, *limits):
            for i, l, t, p in propagate(net, source, order, item, **cfg):
                if i != pin:
                    out.add(i, l, t, p)
                    progress()


def ownership_series(source, records, pin, proposal, tracks, shape, avoid=(), exclusions=None):
    """Track-based membership in the original coordinate system.

    The output is a sparse part mask. An empty observation is transparent,
    even between two visible ones. Pixels outside the person's segmentation
    need the appearance of the original object and two independent views.
    """
    from alpha_codec import pack_alpha, unpack_alpha
    from object_motion import RigidView, independent_motion
    from resolve import edge_alpha
    rows, masks = {}, {}
    trusted = bool(proposal.kind and not proposal.compact)
    rigid = RigidView(source[pin], proposal.mask) if proposal.compact else None
    seed_area = area(proposal.mask)
    for i in sorted(records):
        _, _, base, combined = records[i]
        if not base:
            continue
        original = unpack_alpha(combined or base, shape)
        if pin == i:
            roi = crop_box((original > 0) | proposal.mask, 5)
            sl = region(roi)
            item = proposal.mask[sl].copy()
            agreement = match = 1.
            prob = item.astype(np.float32)
        else:
            if len(tracks) != 2 or any(i not in v.info or not v.info[i][4] for v in tracks):
                continue
            x, y, r, b = crop_box(original, 5)
            boxes = [v.info[i] for v in tracks]
            if any(not .025*seed_area <= v[4] <= 9*seed_area for v in boxes):
                continue
            l = max(0, min(x, *(v[0]-5 for v in boxes)))
            t = max(0, min(y, *(v[1]-5 for v in boxes)))
            roi = l, t, min(shape[1], max(r, *(v[0]+v[2]+5 for v in boxes))), min(shape[0], max(b, *(v[1]+v[3]+5 for v in boxes)))
            sl = region(roi)
            a, z = [v.read(i, roi) for v in tracks]
            agreement = iou(a > .5, z > .5)
            if agreement < .45:
                continue
            prob = .5*(a+z)
            item = (prob > .51) & (np.minimum(a, z) > .13)
            if not item.any():
                continue
            color = lookup(proposal.colors, source[i][sl][item])
            match = float(color.mean())
            if ((match < .17 or (color > .10).mean() < .20) and not combined
                    and not (proposal.slender and (original[sl][item] >= 128).mean() > .78)):
                continue
            # A tracker can drift to the camera weapon or a similarly
            # textured surface. Never extend the matte with weak new pixels.
            outside = item & (original[sl] < 128)
            if outside.any():
                likeness = lookup(proposal.colors, source[i][sl][outside])
                item[outside] = (prob[outside] > .73) & (likeness > .08)
            if rigid is not None and agreement > .72:
                item = rigid.align(source[i][sl], item)
        if not item.any():
            continue
        mask = original[sl] >= 128
        inside = area(item & mask)/area(item)
        if i in avoid:
            item &= mask
        support = describe(mask & ~item, item, roi[:2], agreement, match, inside)
        if support is None:
            continue
        rows[i] = support
        # An independently tracked bag can occupy most of the visible
        # torso when the legs are outside the image. Partition only the
        # existing foreground, never expand onto such a large new object.
        if (not support.visible and trusted and support.inside > .92 and
                support.match > .5 and support.agreement > .84 and support.near > .7 and
                support.size < .62*area(mask) and support.extent < 1.12):
            support.visible = True
            item &= mask
        if not support.visible:
            continue
        # The edge belongs to one layer. Keep the original estimate on
        # overlapping pixels to make toggling the layers exactly reversible.
        prob = np.where(item, np.maximum(prob, .56), np.minimum(prob, .40))
        alpha = edge_alpha(source[i][sl], prob)
        alpha[item & mask] = original[sl][item & mask]
        alpha[~item & mask] = 0
        if i in avoid or trusted and support.size > .34*area(mask):
            alpha[~mask] = 0
        masks[i] = pack_alpha(alpha, roi[:2], shape)
    static = len(records) == 1
    opposed = set()
    if not static and rigid is not None:
        opposed = independent_motion(rows, getattr(source, 'fps', 30))
        if exclusions is not None:
            for i in opposed:
                if masks.get(i):
                    candidate = unpack_alpha(masks[i], shape) >= 128
                    bounded = rigid.align(source[i], candidate, removal=True)
                    if bounded.any():
                        exclusions.setdefault(i, []).append(pack_alpha(bounded.view(np.uint8)*255))
    reliable = trusted and sum(v.visible and v.agreement > .7 and v.match > .22
                               for v in rows.values()) >= min(6, max(2, len(records)*.18))
    result = {i:code for i, code in masks.items() if code and
              i not in opposed and
              belongs(rows, i, seed=i == pin, known=proposal.verified, static=static,
                      enclosing=proposal.enclosing, slender=proposal.slender, reliable=reliable)}
    # Reject transient ornament-like matches on a moving backdrop. A short
    # independent match needs actual inclusion evidence or a usable range
    # of motion on both sides before it can add pixels to a long sequence.
    if not static and not proposal.verified and result:
        seen = sum(bool(row[2]) for row in records.values())
        extras = [i for i in result if rows[i].inside < .35]
        if proposal.compact and len(result) < min(10, max(2, .25*seen)):
            return {}
        if (len(extras) > .65*len(result) and proposal.enclosing < .60 and
                (len(result) < min(10, max(2, .25*seen)) or proposal.support < .08 and
                 len(result) < .4*seen and not (reliable and proposal.strength > .60))):
            return {}
    return result


def family(proposal):
    """Group alternative readings of a tool before allocating editable layers."""
    if proposal.kind in ('blade', 'weapon', 'tool'):
        return 'tool'
    return proposal.kind


def shortlist(candidates, pin, fps, limit=4):
    """Reserve tracking passes for different objects and complementary poses."""
    pick, extra = [], []
    for i, proposal in candidates:
        if not (proposal.verified or proposal.kind) and i != pin and not proposal.slender:
            continue
        weight = (5*proposal.verified + proposal.rank + .13*(i == pin) +
                  .12*bool(proposal.kind) + .12*proposal.strength)
        extra.append((weight,i,proposal))
    spare = []
    for _, i, p in sorted(extra, key=lambda v:-v[0]):
        kind = family(p)
        if kind and any(family(q)==kind and k!=i for k,q in pick):
            if not p.compact and p.quality >= .68 and (p.support > .25 or p.strength > .65):
                spare.append((i,p))
            continue
        if not kind and not p.verified and (pick and i != pin or p.slender and any(q.slender for _,q in pick)):
            continue
        if not p.verified and p.support < .09 and p.strength < .58 and i != pin:
            continue
        pick.append((i,p))
        if len(pick) >= limit:
            return pick
    # A second reading is helpful when the first is small, spinning or
    # missing from the user-selected frame. Avoid re-tracking every pose.
    for i,p in spare:
        priors = [(k,q) for k,q in pick if family(q)==family(p)]
        if len(priors) != 1:
            continue
        k,q = priors[0]
        if abs(k-i) < .18*fps or (k == pin and q.support > .75 and q.strength > .5):
            continue
        pick.append((i,p))
        if len(pick) >= limit:
            break
    return pick


def merge_series(channels, candidate, shape):
    """Match object identities on overlapping observations, never by label alone.

    Preserve the preferred independent mask wherever it exists. A second
    pose can fill a missed observation but not enlarge every edge.
    """
    from alpha_codec import unpack_alpha
    for _, prior in channels:
        keys = sorted(set(prior) & set(candidate))
        if not keys:
            continue
        overlap = []
        for i in keys[::max(1,len(keys)//24)]:
            a = unpack_alpha(prior[i], shape) >= 128
            b = unpack_alpha(candidate[i], shape) >= 128
            overlap.append(area(a&b)/max(1,min(area(a), area(b))))
        if np.median(overlap) >= .48 or np.mean(np.array(overlap) > .65) >= .45:
            for i, code in candidate.items():
                prior.setdefault(i,code)
            return True
    return False


def partition(alpha, parts):
    """Partition a matte into editable object layers, with an exact union."""
    body = alpha.copy()
    result = []
    for part in parts:
        if part is None:
            result.append(None)
            continue
        claim = part > 0
        item = np.where(claim, body, np.uint8(0))
        body[claim] = 0
        result.append(item)
    return [body]+result
