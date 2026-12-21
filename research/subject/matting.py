"""Selective native-resolution alpha refinement, independent of the tracker.

Keep visibility, estimated coverage and foreground color separate. Work
within small overlapping tiles. Never smooth all pixels or discard a
component based only on its size. All decisions use image/temporal evidence.
"""
from collections import Counter
from dataclasses import dataclass

import cv2
import numpy as np

from matte_motion import bgr8, correspondence, crop_box, different_shot, region
from color_matte import color_snap, purify

area = np.count_nonzero
K3 = np.ones((3, 3), np.uint8)
K5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))


@dataclass
class Temporal:
    alpha: np.ndarray
    weight: np.ndarray
    unstable: np.ndarray
    support: np.ndarray | None = None

    def crop(self, sl):
        return Temporal(self.alpha[sl], self.weight[sl], self.unstable[sl],
                        None if self.support is None else self.support[sl])


def aligned(frame, alpha, neighbors):
    """Use only mutually consistent predictions on opposite sides in time."""
    if len(neighbors) != 2 or not alpha.any():
        return None
    samples, confidence = [], []
    for image, other in neighbors:
        if (not other.any() or min(area(alpha), area(other)) < .40*max(area(alpha), area(other))
                or different_shot(frame, image)):
            return None
        motion = correspondence(frame, image)
        if motion is None:
            return None
        mask = motion.warp(other)
        visible = alpha > 127
        if area((mask > 127) & visible) < .5*area(visible):
            return None
        samples.append(mask.astype(np.float32))
        confidence.append(motion.confidence)
    gap = abs(samples[0]-samples[1])
    support = np.minimum(*confidence)
    weight = support*np.maximum(0., 1.-gap/76.)
    reference = .5*(samples[0]+samples[1])
    # A fast change on just one side is an occlusion, not flicker.
    unstable = (weight > .42) & (abs(reference-alpha) > 24)
    return Temporal(reference, weight, unstable, support)


def trimap(alpha, radius=4):
    """Return definite foreground/background/unknown as 255, 0 and 128."""
    inside = (alpha >= 128).view(np.uint8)
    distance_in = cv2.distanceTransform(inside, cv2.DIST_L2, 5)
    distance_out = cv2.distanceTransform(1-inside, cv2.DIST_L2, 5)
    tri = np.full(alpha.shape, 128, np.uint8)
    tri[(distance_in > radius) & (alpha >= 246)] = 255
    tri[(distance_out > radius) & (alpha <= 9)] = 0
    return tri, distance_in-distance_out


def topology(frame, alpha, protect, report, temporal=None):
    """Reject hole filling at true cutouts, open margins and fine strokes."""
    selected = alpha >= 128
    mass = area(selected)
    if mass < 48 or mass == alpha.size:
        return alpha
    out = alpha.copy()
    for holes in (True, False):
        group = (~selected if holes else selected).view(np.uint8)
        _, ids, stats, _ = cv2.connectedComponentsWithStats(group)
        limit = min(512 if holes else 80, max(9, mass*(.005 if holes else .0007)))
        candidates = np.flatnonzero(stats[1:, 4] <= limit)+1
        report['holes' if holes else 'islands'] += len(candidates)
        for k in candidates:
            x, y, w, h, count = (int(t) for t in stats[k])
            if (not min(x, y, alpha.shape[1]-x-w, alpha.shape[0]-y-h)
                    or max(w, h) > 2.8*min(w, h) or count < .42*w*h):
                continue
            sl = np.s_[max(0,y-3):y+h+3, max(0,x-3):x+w+3]
            part = ids[sl] == k
            if (protect[sl] & part).any():
                continue
            ring = (cv2.dilate(part.view(np.uint8), K5) > 0) & ~part
            if area(ring) < 6 or (selected[sl][ring] == holes).mean() < .9:
                continue
            local = frame[sl].astype(np.float32)
            middle = np.median(local[ring], axis=0)
            diff = np.linalg.norm(local[part]-middle, axis=1)
            spread = np.median(np.linalg.norm(local[ring]-middle, axis=1))
            same = np.quantile(diff, .83) < min(27, 8+1.5*spread)
            votes = None
            if temporal is not None:
                votes = (temporal.weight[sl][part] > .5) & ((temporal.alpha[sl][part] >= 128) == holes)
            # High-contrast holes (straps, hair and spokes) are intentional.
            # Larger monochrome gaps require both neighboring frames.
            if not same or (count > 48 and (votes is None or votes.mean() < .74)):
                continue
            if not holes and count > 6 and (votes is None or votes.mean() < .74):
                continue
            out[sl][part] = 255 if holes else 0
            report['filled' if holes else 'cleaned'] += count
    return out


def _sample_colors(image, mask, points, blur):
    """Predict local colors from definite samples, including both variances."""
    weights = mask.astype(np.float32)
    mass = blur(weights)[points]
    rgb = blur(image*weights[:, :, None])[points]/np.maximum(.00001, mass[:, None])
    energy = blur(np.sum(image*image, axis=2)*weights)[points]/np.maximum(.00001, mass)
    return rgb, mass, np.maximum(0., energy-np.sum(rgb*rgb, axis=1))


def _tile(image, alpha, signed, zone, lock, temporal, force, prior=None):
    """Fit the local two-color model only where it beats the input.

    Hard corners, line art and soft motion trails may coexist within one
    tile. Local structure, fit residual and spatial support choose the edit.
    """
    y, x = np.where(zone)
    report = Counter()
    if not len(x):
        return None
    points = y, x
    rgb = image.astype(np.float32)
    raw = rgb[points]
    src = alpha[points].astype(np.float32)/255
    d = signed[points]
    sure_in = (signed >= 2.9) & (alpha >= 238)
    sure_out = (signed <= -2.9) & (alpha <= 17)
    if not sure_in.any() or not sure_out.any():
        return None
    def blur(mat):
        return cv2.GaussianBlur(mat, (19, 19), 3.6, borderType=cv2.BORDER_REPLICATE)
    fg, fa, vf = _sample_colors(rgb, sure_in, points, blur)
    bg, ba, vb = _sample_colors(rgb, sure_out, points, blur)
    span = fg-bg
    norm = np.sum(span**2, axis=1)
    contrast = np.sqrt(norm)
    estimate = np.clip(np.sum((raw-bg)*span, axis=1)/np.maximum(1., norm), 0., 1.)
    def energy(values):
        return np.sum((raw-bg-span*values[:, None])**2, axis=1)
    residual = energy(estimate)
    support = np.minimum(1., 50*np.minimum(fa, ba))
    confidence = support*norm/(norm+315+4.4*residual+1.1*(vf+vb))
    # Strong single-pixel steps should stay sharp, even inside a blurred shot.
    step = (cv2.dilate(image, K3).astype(np.int16)-cv2.erode(image, K3))[points]
    local = np.linalg.norm(step, axis=1)/np.maximum(contrast, 1.)
    hard = (local > .79) & (confidence > .60) & ((estimate < .08) | (estimate > .92))
    soft = (local < .79) & (confidence > .38) & (estimate > .04) & (estimate < .96)
    thin = (signed > 0) & (cv2.dilate(signed, K5) < 2.9)
    fragile = thin[points] | lock[points]
    # Weak edges in detailed line work can look like background to the
    # broader color model. Fall back to the initial silhouette there.
    contour = cv2.GaussianBlur((alpha >= 128).astype(np.float32), (5, 5), .9)[points]
    rough = (abs(contour-(src > .5)) > .34) & (abs(d) <= 1.1)
    issue = abs(estimate-src) > (.025 if force else .047)
    close = abs(d) <= 2.1
    fit = issue & (confidence > (.29 if force else .46))
    select = fit & (close | (soft & (confidence > .67) & (abs(d) < 3.5)))
    select |= hard & issue & close
    # Bounded hair and translucent trails beyond a crisp initial edge.
    strand = ((src < .2) & (d < 0) & (estimate > .18) & (estimate < .94) &
              (confidence > .81) & (vb < 170) & (vf < 1100) & (local > .12))
    # A strand's direction must continue from an actual visible edge.
    # Unconnected color matches can be a texture in the background.
    strand &= (d >= -2.1) | (cv2.dilate(alpha, K5)[points] > 24)
    select |= strand
    weight = np.where(hard, 1., np.minimum(.91, confidence*(1.15 if force else .96)))
    weight *= np.where(close, 1., np.where(strand, .70, .52))
    proposal = np.where(select, src+(estimate-src)*weight, src)
    # A geometric aliasing correction is justified only by a soft raw edge.
    smooth = rough & soft & (abs(estimate-contour) < abs(estimate-src)) & ~hard
    proposal[smooth] = .86*proposal[smooth]+.14*contour[smooth]
    # A clean high-contrast boundary with no mixed pixels does not benefit
    # from a second color fit. Keep distinct line work and texture unless
    # a local two-color model can actually explain the source.
    contrast_fit = residual < np.maximum(90., .025*norm)
    confident = contrast_fit & (confidence > .77) & (np.maximum(vf,vb) < .30*norm)
    if not force:
        uncertain = ((src > .08) & (src < .92)) | (abs(d) <= 1.01)
        corrections = np.where(confident, 1., np.where(uncertain & soft, .40, 0.))
        corrections *= np.where((abs(d) > 1.5) & ~strand, .35, 1.)
        corrections *= np.where((src < .05) & (proposal < .24) & ~soft & ~strand, 0., 1.)
        proposal = src+(proposal-src)*corrections
    if prior is not None:
        # A model estimate is another observation of a boundary, not a
        # replacement for a clean foreground. Require a reason to change
        # this particular pixel. Farther changes need a connected trail.
        ai = prior[points]
        mixed = (ai > .035) & (ai < .965)
        agrees = ((abs(estimate-ai) < abs(estimate-src)+.035) & (confidence > .44))
        alias = (rough | soft | strand | ((src > .025) & (src < .975)))
        texture = (np.maximum(vf,vb) > 350.) | (local > .32)
        neighbor = cv2.GaussianBlur(prior, (7,7), 1.35)[points]
        detail = (mixed & (abs(neighbor-ai)<.45) & texture) | alias
        remote = (abs(d)>3.5) & ~alias
        consistent = (abs(neighbor-ai)<.2) & (abs(ai-src)>.14)
        reason = detail | (agrees & close) | (consistent & texture & (abs(d)<5.))
        unsafe = (hard & ~agrees) | (confident & (abs(estimate-ai)>.34)) | (
            remote & (~mixed | ~texture | (abs(d)>11.)))
        unsafe |= (fragile & (ai<src)) | (lock[points] & (src<.25))
        # A narrow, dark contour on bright paper can be neither endpoint
        # of the two-color line. Do not absorb a second exterior stroke
        # just because it has a stronger edge than the selected outline.
        outside = (src < .08) & (ai > .52)
        rebound = (np.sum((raw-bg)**2, axis=1) < np.sum((raw-fg)**2, axis=1))
        unsafe |= outside & ~agrees & ((abs(d)>1.1) | rebound)
        accept = reason & ~unsafe & (abs(ai-proposal)>.018)
        influence = np.where(agrees, .86, np.where(detail, .67, .4))
        influence *= np.where(outside & ~agrees, .57, 1.)
        influence *= np.where(remote,.52,1.)
        influence *= np.where((src<.05) & (ai<.12) & ~strand,.5,1.)
        proposal = np.where(accept,proposal+(ai-proposal)*influence,proposal)
        report.update(neural=area(accept))
    temporal_use = np.zeros(len(x), bool)
    rolled = np.zeros(len(x), bool)
    if temporal is not None:
        target = temporal.alpha[points]/255
        unstable = temporal.unstable[points]
        # Never extrapolate a newly revealed silhouette or average through
        # a moving foreground occluder. Reject weakly matched predictions.
        trust = temporal.weight[points]
        corroborated = abs(estimate-target) < abs(estimate-src)
        # Avoid changing a stable edge in just one frame, even if a local
        # fit happens to score better on that image. A visible change on
        # one temporal side only is evidence of occlusion, not consensus.
        views = trust if temporal.support is None else temporal.support[points]
        wrong = (abs(proposal-target) > abs(src-target)+.02) & (views > .26)
        crossing = (views > .38) & (trust < .08)
        rolled = (wrong | crossing) & (abs(proposal-src) > .006)
        proposal[rolled] = src[rolled]
        temporal_use = (unstable & (abs(d) <= 2.6) & (trust > .53)
                        & (corroborated | (confidence < .50) | (contrast < 18))
                        & (~hard | (abs(estimate-target) < .12)))
        weight = np.where(temporal_use, trust*np.where(corroborated, .58, .28), 0.)
        proposal += weight*(target-proposal)
    # Local rollback on increased color error. Coverage on an existing thin
    # part may rise but cannot be eroded to solve a perceived color fringe.
    worse = energy(proposal) > energy(src)+np.maximum(60., .006*norm)
    if prior is not None:
        # A two-color fit cannot explain a textured strand. Only use
        # photometric rollback where both foreground and background exist.
        worse &= ~accept | ((confidence>.54) & (support>.5))
    proposal[worse] = src[worse]
    proposal[fragile] = np.maximum(proposal[fragile], src[fragile])
    proposal[lock[points] & (src < .1)] = src[lock[points] & (src < .1)]
    unchanged = abs(proposal-src) < 1.5/255
    proposal[unchanged] = src[unchanged]
    values = np.uint8(np.rint(np.clip(proposal, 0, 1)*255))
    # Color decontamination is represented by sparse signed RGB residuals,
    # never by modifying a decoded source or shrinking a clean alpha edge.
    opacity = values.astype(np.float32)/255.
    spill = ((opacity > .10) & (opacity < .95) & (confidence > .71)
             & (residual < 320.) & (vf < 520) & (vb < 650)
             & (abs(estimate-opacity) < .19) & ~fragile & ~hard)
    delta = np.zeros((len(values), 3), np.int16)
    if spill.any():
        shift = (fg[spill]-raw[spill])*np.minimum(.86, confidence[spill])[:, None]
        delta[spill] = np.rint(np.clip(shift, -88, 88)).astype(np.int16)[:, ::-1]
        delta[abs(delta) < 3] = 0
    report.update(unknown=len(x), hard=area(hard), soft=area(soft), thin=area(fragile),
                  rough=area(rough), spill=area(np.any(delta != 0, axis=1)),
                  hair=area(strand), flicker=area(temporal_use), rollback=area(worse | rolled),
                  snapped=area((src >= .5) != (values >= 128)))
    return points, values, delta, report


def refine(image, original, *, protect=None, neighbors=(), edit=None, temporal=None, estimator=None, backup=None):
    """Refine a single layer. Return native alpha, sparse RGB deltas and counts.

    A user-specified edit is a strict write boundary. A protected item may
    not lose opacity, even where an edge analyzer predicts a cleaner outline.
    """
    if original.shape != image.shape[:2] or original.dtype != np.uint8:
        raise ValueError('原图与透明度尺寸不一致')
    report = Counter()
    shape = original.shape
    lock = np.zeros(shape, bool) if protect is None else protect
    bounds = crop_box(edit if edit is not None else original, 28 if estimator else 16)
    if bounds is None:
        return original, None, report
    sl = region(bounds)
    frame, src, guard = bgr8(image[sl]), original[sl], lock[sl]
    if not src.any() or np.all(src == 255):
        return original, None, report
    if temporal is not None:
        temporal = temporal.crop(sl)
    elif neighbors:
        temporal = aligned(frame, src, [(f[sl], a[sl]) for f, a in neighbors])
    alpha = topology(frame, src, guard, report, temporal)
    tri, signed = trimap(alpha, 6 if edit is not None else 4)
    keep, remove, checks = color_snap(frame, alpha, signed, guard, temporal,
                                      edit[sl] if edit is not None else None)
    report.update(checks)
    unknown = tri == 128
    prior = None
    if estimator is not None and min(src.shape) >= 48 and area(unknown) > 140:
        # Skip flat, already resolved edges. This gate never chooses the
        # material from the source name, scene, palette or a global style.
        contrast = cv2.absdiff(cv2.dilate(frame,K3),cv2.erode(frame,K3)).max(axis=2)
        ambiguous = ((contrast > 5) & (contrast < 155) & unknown & (abs(signed) < 3.))
        mixed = (alpha > 9) & (alpha < 246)
        if area(ambiguous | mixed) > max(48, .045*area(unknown)):
            prior = estimator(frame, alpha, signed, guard, edit[sl] if edit is not None else None)
            if prior is not None:
                unknown |= (abs(signed) < 11.) & (abs(prior-alpha.astype(np.float32)/255) > .035)
    if edit is not None:
        unknown &= edit[sl]
    out, delta = alpha.copy(), None
    h, w = src.shape
    # Overlap supplies filter context only. Each pixel is written once.
    for y in range(0, h, 384):
        for x in range(0, w, 384):
            if not unknown[y:y+384, x:x+384].any():
                continue
            l, t = max(0, x-12), max(0, y-12)
            box = np.s_[t:min(y+396,h), l:min(x+396,w)]
            zone = np.zeros(unknown[box].shape, bool)
            zone[y-t:y-t+384, x-l:x-l+384] = unknown[y:y+384, x:x+384]
            time = None if temporal is None else temporal.crop(box)
            hit = _tile(frame[box], alpha[box], signed[box], zone, guard[box], time, edit is not None,
                        None if prior is None else prior[box])
            if hit is None:
                continue
            (v,u), values, color, stats = hit
            out[v+t,u+l] = values
            if stats['spill']:
                if delta is None:
                    delta = np.zeros((*shape, 3), np.uint8)
                delta[sl][v+t,u+l] = np.uint8(np.where(color != 0, color+128, 0))
            report.update(stats)
    if backup is not None:
        continuous = original.copy()
        continuous[sl] = out
        backup['continuous'] = continuous
    out[keep] = 255
    out[remove] = 0
    if delta is not None:
        delta[sl][keep | remove] = 0
        if not delta.any():
            delta = None
    if edit is not None:
        out[~edit[sl]] = src[~edit[sl]]
    clean = purify(frame, out, signed, guard, edit[sl] if edit is not None else None, temporal, src)
    if clean is not None:
        loc, shifts, opaque = clean
        out[opaque] = 255
        report['chroma'] = len(opaque[0])
        if delta is None:
            delta = np.zeros((*shape,3),np.uint8)
        delta[sl][loc] = shifts
        report['purified'] = len(shifts)
    report['changed'] = area(out != src)
    if not report['changed']:
        return original, delta, report
    result = original.copy()
    result[sl] = out
    return result, delta, report
