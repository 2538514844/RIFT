"""Independent whole-object proposals for drags that include scenery or cut a subject.

The drag describes where to look. It is not a hard foreground constraint.
No label, class name, game HUD position or reference frame is used here.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from box_prompt import check_box
from source_frames import model_rgb8, native_crop

area = np.count_nonzero


def extent(mask, fraction=.025):
    """Suppress specks only for estimating a new box, never in the alpha."""
    x, y, w, h = cv2.boundingRect(mask.view(np.uint8))
    if not w:
        return (0, 0, 0, 0)
    tile = mask[y:y+h, x:x+w]
    _, ids, stats, _ = cv2.connectedComponentsWithStats(tile.view(np.uint8), 8)
    sizes = stats[:, -1]
    sizes[0] = 0
    large = sizes >= max(5, fraction*sizes.max())
    a, b, w, h = cv2.boundingRect(large[ids].view(np.uint8))
    return x+a, y+b, x+a+w, y+b+h


def frame_box(mask, margin=.04, spread=0.):
    """Add room on the short axis for a limb protruding from a compact core."""
    h, w = mask.shape
    x, y, r, b = extent(mask)
    span = max(r-x, b-y)
    pad = round(span*margin)
    dx = pad+round((span-(r-x))*spread)
    dy = pad+round((span-(b-y))*spread)
    return [max(0, x-dx), max(0, y-dy), min(w, r+dx), min(h, b+dy)]


def placement(mask, box):
    """Fractions inside the drag, covered by foreground and close to its center."""
    l, t, r, b = box
    dx, dy = r-l, b-t
    x, y, a, d = extent(mask)
    hit = area(mask[t:b, l:r])
    center = max(0., 1.-np.hypot((x+a-r-l)/dx, (y+d-b-t)/dy))
    return hit/max(1, area(mask)), hit/(dx*dy), center


def central_proposal(mask, box, click):
    """An isolated patch at the side of a loose drag can be a nearby wall.

    Only ask about the middle when the *entire* selection is off to one
    side. A hollow subject, a loose drag or a clipped limb alone is fine.
    """
    l, t, r, b = box
    dx, dy = (r-l)//3, (b-t)//3
    retained, fill, center = placement(mask, box)
    if retained < .9 or fill > .28 or center > .42 or mask[t+dy:b-dy, l+dx:r-dx].mean() > .16:
        return None
    point = [(l+r)//2, (t+b)//2]
    guess = click(point)
    if guess is None or not guess[point[1], point[0]]:
        return None
    retained, fill, center = placement(guess, box)
    if (retained < .95 or fill < .075 or center < .68
            or area(guess & mask) > .27*min(area(mask), area(guess))):
        return None
    x, y, a, d = extent(guess)
    if min(a-x, d-y) < 8:
        return None
    return guess


def confirms_center(guess, candidate, proof, box):
    if candidate is None or proof.agreement < .69 or proof.quality < .66:
        return False
    l, t, r, b = box
    common = area(candidate & guess)
    retained, fill, center = placement(candidate, box)
    return bool(candidate[(t+b)//2, (l+r)//2] and retained > .95 and center > .62
                and fill >= .085 and common >= .84*area(guess) and common >= .61*area(candidate))


def queries(box):
    l, t, r, b = box
    grid = [(x, y) for y in (0, -.17, .17) for x in (0, -.17, .17)]
    grid += [(0, -.33), (0, .33), (-.33, 0), (.33, 0)]
    return np.float32([((l+r)*.5+x*(r-l), (t+b)*.5+y*(b-t)) for x, y in grid])


def point_masks(predictor, points, width, height):
    """Keep automatic clicks independent and bound the full-resolution logits."""
    batch = min(5, max(1, (12 << 20)//(width*height)))
    for j in range(0, len(points), batch):
        coords = points[j:j+batch, None, :]
        masks, conf, _ = predictor.predict(point_coords=coords,
            point_labels=np.ones(coords.shape[:-1], np.int32), multimask_output=True)
        count = conf.size//len(coords)
        for k, (raw, score) in enumerate(zip(masks.reshape(-1, height, width), conf.ravel(), strict=True)):
            if np.isfinite(score) and score >= .35:
                yield raw > 0, j+k//count, float(score)


def probe(predictor, frame, box):
    """One user prompt. Never mix the automatic point queries in one mask."""
    check_box(frame.shape, box)
    l, t, r, b = box
    span = max(r-l, b-t)
    h, w = frame.shape[:2]
    points = queries(box)
    seen = set()
    for side in (max(w, h), round(2.15*span), round(1.35*span)):
        image, (x, y) = native_crop(frame, ((l+r)//2, (t+b)//2), side)
        ch, cw = image.shape[:2]
        window = x, y, cw, ch
        if window in seen:
            continue
        seen.add(window)
        predictor.set_image(model_rgb8(image))
        for m, location, score in point_masks(predictor, points-np.float32([x, y]), cw, ch):
            if ((x and m[:, 0].any()) or (y and m[0].any()) or
                    (x+cw < w and m[:, -1].any()) or (y+ch < h and m[-1].any())):
                continue
            yield m, window, location, score


@dataclass
class Proposal:
    mask: np.ndarray
    support: int
    views: int
    quality: float


def locate(shape, box, guesses):
    """Rank by geometry and agreement across distinct locations and scales."""
    h, w = shape
    l, t, r, b = box
    dx, dy = r-l, b-t
    total = dx*dy
    stride = max(1, max(dx, dy)//110)
    rows = []
    for tile, window, location, quality in guesses:
        u, v, cw, ch = window[:4]
        size = area(tile)
        if not np.isfinite(quality) or not .03*total < size < 2.7*total:
            continue
        # All probe windows contain the drag, including at a canvas edge.
        inside = tile[t-v:b-v, l-u:r-u]
        hit = area(inside)
        if hit < .44*size or hit < .025*total:
            continue
        x, y, a, d = extent(tile, .02)
        sw, sh = a-x, d-y
        if (min(sw, sh) < 4 or sw > 2.2*dx or sh > 2.2*dy or size < .1*sw*sh):
            continue
        edge = max(1, round(.012*min(w, h)))
        border = sum((x+u <= edge, y+v <= edge, a+u >= w-edge, d+v >= h-edge))
        cx = abs(x+a+2*u-l-r)/dx
        cy = abs(y+d+2*v-t-b)/dy
        center = max(0., 1.-np.hypot(cx, cy))
        cover = np.sqrt(max(0, min(a+u, r)-max(x+u, l))*max(0, min(d+v, b)-max(y+v, t))/total)
        prior = (.32*min(1., quality)+.26*cover+.14*center+.10*min(1., hit/(total*.22))
                 +.04*min(1., size/(sw*sh*.45))-.40*max(0., .97-hit/size)
                 -.04*max(0., sw/dx-1.)-.04*max(0., sh/dy-1.)-.13*max(0, border-1))
        # Keep packed masks in their own crop. The sample is used for
        # ranking only. Return full-resolution pixels from the chosen view.
        sample = inside[::stride, ::stride].ravel().copy()
        rows.append((np.packbits(tile, axis=-1), window, location, quality, prior, sample))
    if not rows:
        return None
    samples = np.stack([r[-1] for r in rows]).astype(np.float32)
    inter = samples @ samples.T
    sizes = np.diag(inter)
    agreement = inter / np.maximum(1., sizes[None, :] + sizes[:, None] - inter)
    best = None
    for j, (packed, window, _, confidence, prior, _) in enumerate(rows):
        neighbors = np.flatnonzero(agreement[j] > .71)
        if not len(neighbors):
            continue
        locations = {rows[i][2] for i in neighbors}
        windows = {rows[i][1] for i in neighbors}
        peak = max(rows[i][3] for i in neighbors)
        if (confidence < .46 or peak < .58 or
                (len(locations) < 2 and len(windows) < 2 and peak < .94)):
            continue
        score = (prior + .035*min(5, len(locations)) + .04*len(windows)
                 + .03*(0 in locations) + .06*peak)
        if best is None or score > best[0]:
            best = score, packed, window, len(locations), len(windows), peak
    if best is None:
        return None
    _, packed, window, count, views, peak = best
    # A high-confidence patch of clothing may be only a small fraction of
    # a loose drag. A repeated enclosing shape can suggest a better *box*.
    # It may never become the output without independent box verification.
    if area(np.unpackbits(packed, axis=-1)) < .09*total:
        j = next(i for i, row in enumerate(rows) if row[0] is packed)
        larger = [i for i in range(len(rows)) if inter[j, i] >= .9*sizes[j]
                  and 1.7*sizes[j] < sizes[i] < 4.*sizes[j]]
        for i in sorted(larger, key=lambda k: -sizes[k]):
            consistent = [k for k in larger if agreement[i, k] > .74]
            locations = {rows[k][2] for k in consistent}
            sources = {rows[k][1] for k in consistent}
            if len(locations) >= 2 and len(sources) >= 2:
                packed, window = rows[i][:2]
                count, views = len(locations), len(sources)
                peak = max(rows[k][3] for k in consistent)
                break
    x, y, cw, ch = window[:4]
    mask = np.zeros(shape, bool)
    mask[y:y+ch, x:x+cw] = np.unpackbits(packed, axis=-1, count=cw)
    return Proposal(mask, count, views, peak)

@dataclass(frozen=True)
class Evidence:
    agreement: float
    quality: float
    retained: float
    fill: float

    @property
    def steady(self):
        return self.agreement >= .78 and self.quality >= .68

    @property
    def tight(self):
        return self.retained < .985 or self.fill > .51


def measure(mask, masks, info, box):
    """Ask each single-output view once. Multimask variants are correlated."""
    if mask is None:
        return Evidence(0., 0., 0., 0.)
    l, t, r, b = box
    size = area(mask)
    hit = area(mask[t:b, l:r])
    ious, scores = [], []
    for m, meta in zip(masks, info, strict=True):
        if meta['multi']:
            continue
        overlap = area(m & mask)
        ious.append(overlap/max(1, area(m)+size-overlap))
        scores.append(meta['quality'])
    return Evidence(float(np.mean(ious or [0.])), float(np.mean(scores or [0.])),
                    hit/max(1, size), hit/((r-l)*(b-t)))


def component_at(mask, reference):
    """Only use the connected prediction explaining the original selection."""
    x, y, w, h = cv2.boundingRect(mask.view(np.uint8))
    if w == 0:
        return None
    sl = np.s_[y:y+h, x:x+w]
    count, ids = cv2.connectedComponents(mask[sl].view(np.uint8))
    hits = np.bincount(ids[reference[sl]], minlength=count)
    hits[0] = 0
    j = int(hits.argmax())
    if not j or hits[j] < .80*area(reference):
        return None
    core = np.zeros_like(mask)
    core[sl] = ids == j
    return core


def accepts(seed, evidence, reference, candidate, proof):
    """Require independent segmentation to confirm the proposed new subject."""
    if candidate is None or reference is None or not area(candidate):
        return False
    if proof.quality < .65 or proof.agreement < .64:
        return False
    common = area(candidate & reference)
    minimum = .50 if proof.agreement > .9 and proof.quality > .9 else .59
    if common < .76*area(reference) or common < minimum*area(candidate):
        return False
    if seed is None:
        return True
    overlap = area(seed & candidate)
    if evidence.steady:
        if overlap < .82*area(seed):
            return False
        if overlap < .32*area(candidate) and (proof.agreement < .78 or proof.quality < .83
                                                or common < .75*area(candidate)):
            return False
    elif (overlap < .40*area(seed) and
          (proof.agreement+proof.quality < evidence.agreement+evidence.quality+.10)):
        return False
    return True


def reframe(frame, box, seed, evidence, search, click):
    """Propose an independent reference, with a larger context for a part."""
    if seed is not None and evidence.steady and not evidence.tight:
        return None
    proposal = search()
    if proposal is None:
        return None
    mask = proposal.mask
    if seed is not None and evidence.steady and area(seed & mask) < .70*min(area(mask), area(seed)):
        return None
    if seed is not None and evidence.steady and evidence.fill > .51 and area(mask) < .72*area(seed):
        # The drag can cover a whole head while point queries prefer the hat.
        # Keep a larger hypothesis only when it contains that selected part.
        l, t, r, b = box
        point = ((l+r)//2, (t+b)//2)
        if seed[point[1], point[0]]:
            guess = click(point)
            core = component_at(guess, seed) if guess is not None else None
            if core is not None and 1.15*area(seed) < area(core) < 3.8*area(seed):
                mask = core
        if area(mask) < .72*area(seed):
            return None
    x, y, r, b = extent(mask)
    span = max(r-x, b-y)
    if min(r-x, b-y) < 8:
        return None
    if proposal.quality < .7 and proposal.views >= 2 and span >= min(frame.shape[:2])*.43:
        return mask, frame_box(mask, .16)
    if span < min(frame.shape[:2])*.43:
        return mask, frame_box(mask, .055, .72)
    return mask, frame_box(mask, .06)
