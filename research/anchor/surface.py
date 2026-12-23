"""Refine a coarse background track against native texture on the selected surface.

The wider context is a search prior. Appearance evidence for the correction
always comes from the user's patch, in reference coordinates. No frame is
used as the next template, including after an occlusion.
"""
import cv2
import numpy as np

from contract import homography, project
from engines import seeds
from matte import background
from motion import area, fit
from stability import Stabilizer


def tracking_points(image, alpha, region, crop=None, allow_blank=False):
    """Keep local queries and a surrounding guard for large pans / re-entry."""
    h, w = alpha.shape
    quad = np.float64(region)
    lo, hi = quad.min(axis=0), quad.max(axis=0)
    # Very wide queries already provide context. Growing one further can
    # include another object and undermine the pan estimate.
    if (hi-lo >= np.array([w, h])/6).all() and not allow_blank:
        return seeds(image, alpha, region)
    pad = np.maximum((hi-lo)*.55, [w*.06, h*.06])
    bounds = crop or [0, 0, w, h]
    l, t = np.maximum(bounds[:2], lo-pad)
    r, b = np.minimum(np.array(bounds[2:])-1, hi+pad)
    try:
        main = seeds(image, alpha, region, 40)
    except ValueError:
        if not allow_blank:
            raise
        main = np.empty((0, 2), np.float32)
    outer = seeds(image, alpha, [[l, t], [r, t], [r, b], [l, b]], 128)
    if len(main):
        far = np.linalg.norm(outer[:, None]-main, axis=2).min(axis=1) > 7
        outer = outer[far]
    return np.concatenate([main, outer])[:96].copy()


def norm(v):
    return np.linalg.norm(v, axis=1)


def neighborhood(p, center):
    labels = (p[:, 0] >= center[0]).astype(int) + 2*(p[:, 1] >= center[1])
    return np.bincount(labels, minlength=4)


class Surface:
    """Small, bounded inverse warp with a robust projective displacement fit."""

    def __init__(self, image, alpha, region):
        self.region = np.float64(region)
        x, y, w, h = cv2.boundingRect(np.float32(region))
        step = max(1., max(w, h)/768)
        margin = 24
        self.size = (round(w/step)+2*margin, round(h/step)+2*margin)
        self.to_source = np.array([[step, 0., x-margin*step], [0., step, y-margin*step], [0., 0., 1.]])
        self.template = self.warp(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), np.eye(3))
        allowed = np.zeros_like(alpha)
        cv2.fillConvexPoly(allowed, np.rint(self.region).astype(np.int32), 255)
        allowed &= background(alpha, 10)
        mask = self.warp(allowed, np.eye(3), cv2.INTER_NEAREST)
        points = cv2.goodFeaturesToTrack(self.template, 360, .001, 4, mask=mask, blockSize=4)
        self.q = points[:, 0] if points is not None else np.empty((0, 2), np.float32)
        # Center and scale the linear problem. Unknowns are measured in patch pixels.
        center = np.float64(self.size)/2
        self.radius = max(center)-margin
        self.p = (self.q-center)/self.radius
        self.population = neighborhood(self.p, [0, 0])
        self.pixels = tuple(self.q.T[::-1].astype(int))
        self.hull_area = max(.01, area(self.p))
        self.basis = self.to_source @ np.array([[self.radius, 0, center[0]],
                                                [0, self.radius, center[1]], [0, 0, 1.]])
        self.inverse = np.linalg.inv(self.basis)
        self.system = np.zeros((2*len(self.p), 8))
        self.system[::2, :2] = self.system[1::2, 3:5] = self.p
        self.system[::2, 2] = self.system[1::2, 5] = 1.
        self.repeated = np.repeat(self.p, 2, axis=0)

    def warp(self, image, m, interpolation=cv2.INTER_LINEAR):
        return cv2.warpPerspective(image, m @ self.to_source, self.size,
                                   flags=cv2.WARP_INVERSE_MAP | interpolation)

    def observe(self, gray, background_mask, transform, window, guard=False):
        current = self.warp(gray, transform)
        bg = self.warp(background_mask, transform, cv2.INTER_NEAREST)
        if guard:
            bg = cv2.erode(bg, np.ones((9, 9), np.uint8))
        x, status, err = cv2.calcOpticalFlowPyrLK(
            self.template, current, self.q, None, winSize=(window, window), maxLevel=0)
        # OpenCV leaves the error of a lost track unspecified.
        keep = (status[:, 0] != 0) & (bg[self.pixels] != 0)
        delta = np.where(keep[:, None], x-self.q, 0.).astype(np.float64)
        error = np.where(keep, err[:, 0], np.inf).astype(np.float64)
        return delta, error

    def consistent(self, gray, alpha, m):
        delta, error = self.observe(gray, background(alpha), m, 13)
        return (norm(delta) < 1.) & (error < 5.)

    def recheck(self, gray, alpha, initial, reliability):
        # A small patch can still contain a projecting ledge. Prefer texture
        # that agrees repeatedly in rectified coordinates across this shot.
        # Insufficient support leaves the original observation intact.
        m = initial
        visible = background(alpha)
        for i in range(5):
            delta, error = self.observe(gray, visible, m, 17)
            valid = (error < 20) & (norm(delta) < 6.)
            local = (error < 14) & (norm(delta) < 1.6) & (reliability > .05)
            if valid.sum() < 15 or local.sum() < 12 or area(self.p[local]) < .18*self.hull_area:
                return None
            delta[~valid] = 0.
            error[~valid] = 0.
            step = self.update(delta, error, valid, False, i, reliability)
            amount = norm(project(step, self.region)-self.region).max()/self.to_source[0, 0]
            if amount > 4:
                break
            m = m @ step
            if amount < .025:
                break
        corrected = project(np.linalg.solve(initial, m), self.region)
        if norm(corrected-self.region).max() > .25*self.radius*self.to_source[0, 0]:
            return None
        homography(corrected)
        homography(project(m, self.region))
        return corrected

    def update(self, delta, error, valid, coarse, iteration, reliability=None):
        # Solve for a near-identity transform in the rectified image. Reweight
        # the transfer error at each step to suppress competing motion planes.
        design = self.system.copy()
        design[:, 6:] = -self.repeated*(self.p+delta/self.radius).reshape(-1, 1)
        photometric = valid/(1+(error/(7 if coarse else 5))**2)
        if reliability is not None:
            photometric = valid*reliability/(1+(error/5.)**3)
        prediction = np.zeros_like(delta)
        for k in range(5 if reliability is None else 4):
            if reliability is None:
                tolerance = (2 if coarse else 1.7)*max(.3 if coarse else .25, 1-.2*k-.06*iteration)
            else:
                tolerance = 1.5*max(.25, .9-.15*k-.07*iteration)
            weights = photometric/(1+(norm(prediction-delta)/tolerance)**(2 if coarse else 3))
            dw = design.T*np.repeat(weights, 2)
            params = np.linalg.solve(dw @ design + .1*np.eye(8), dw @ delta.ravel())
            prediction = (design @ params).reshape(-1, 2)
        change = np.eye(3)
        change.ravel()[:8] += params/self.radius
        return self.basis @ change @ self.inverse

    def align(self, gray, alpha, initial):
        if len(self.q) < 10:
            return None
        valid_bg = background(alpha)
        transform = initial
        for coarse, window, count in ((True, 19, 5), (False, 17, 6)):
            for i in range(count):
                delta, error = self.observe(gray, valid_bg, transform, window, guard=True)
                keep = (error < 24) & (norm(delta) < 7)
                delta[~keep] = 0.
                error[~keep] = 0.
                if keep.sum() < 10:
                    return None
                change = self.update(delta, error, keep, coarse, i)
                movement = norm(project(change, self.region)-self.region)
                if movement.max() > self.radius*.34*self.to_source[0, 0]:
                    return None
                transform = transform @ change
                if movement.max() < .05:
                    break
        good = keep & (norm(delta) < 1.6) & (error < 14)
        count = int(good.sum())
        bins = neighborhood(self.p[good], [0, 0])
        major = self.population >= 5
        weakest = float((bins[major]/self.population[major]).min(initial=1.))
        fraction = count/len(self.p)
        coverage = area(self.p[good])/self.hull_area
        if count < 9 or fraction < .15 or coverage < .16:
            return None
        # Do not extrapolate an unconstrained perspective from a tiny sliver.
        correction = np.linalg.solve(initial, transform)
        if norm(project(correction, self.region)-self.region).max() > .4*self.radius*self.to_source[0, 0]:
            return None
        before, after = project(initial, self.region), project(transform, self.region)
        homography(after)
        if not .5 < area(after)/area(before) < 2:
            return None
        if coverage < .55:
            # When support collapses onto one edge, retain the wide search's
            # perspective instead of extending a noisy vanishing point.
            blend = max(0., (coverage-.16)/.39)
            shift = np.median(project(transform, self.region)-before, axis=0)
            anchors = (before+shift)*(1-blend)+after*blend
            transform = homography(anchors) @ np.linalg.inv(homography(self.region))
        return transform, dict(local=count, total=len(self.p), weakest=round(weakest, 4),
                               fraction=round(fraction, 4), spread=round(coverage, 4),
                               correction=round(float(norm(after-before).max()), 3))

    def locate(self, gray, alpha, data, threshold):
        p, q = data
        result = fit(p, q, False, threshold, self.region)
        if not result:
            result = fit(p, q, True, threshold, self.region)
        if not result:
            return None
        m, info = result
        try:
            local = self.align(gray, alpha, m)
        except (ValueError, np.linalg.LinAlgError):
            local = None
        if local is None:
            info.update(local=0, total=len(self.p), weakest=0., confidence=min(.45, info['confidence']))
            return m, info
        h, stats = local
        # A high global inlier count cannot compensate for a missing corner.
        strength = min(1., stats['fraction']/.6, stats['spread']/.55, stats['local']/24)
        confidence = .35*info['confidence'] + .65*strength
        if stats['weakest'] < .2 or stats['fraction'] < .45:
            confidence = min(confidence, .58)
        info.update(stats, confidence=round(confidence, 4))
        return h, info


def estimate(frames, alpha, config, measurements, progress=None, breaks=None):
    source, ref = config['source'], config['reference']
    patch = Surface(frames[ref], alpha[ref], config['region'])
    threshold = max(2., .0026*source['width'])
    estimates = {}
    stabilizer = Stabilizer(config)
    stable = {}
    for n in range(source['start'], source['end']):
        gray = cv2.cvtColor(frames[n], cv2.COLOR_BGR2GRAY)
        mask = alpha[n]
        pose = np.eye(3)
        if n != ref:
            result = patch.locate(gray, mask, measurements[n], threshold)
            estimates[n] = result
            pose = result[0] if result else None
            if pose is not None and len(patch.q) >= 15:
                stable[n] = patch.consistent(gray, mask, pose)
        stabilizer.observe(n, gray, mask, pose)
        if progress and (n-source['start']) % 30 == 0:
            progress(n-source['start']+1, 2*(source['end']-source['start']))
    if breaks is not None:
        breaks.extend(n for n in range(source['start']+1, source['end']) if n not in stabilizer.links)
    targets = {}
    # Only reference-space coordinates survive the second pass. Neither the
    # frame cache nor a list of per-frame image patches grows with the shot.
    segment = []
    count = source['end']-source['start']
    for n in range(source['start'], source['end']):
        if n in stable:
            segment.append(n)
        if n+1 in stabilizer.links:
            continue
        if len(segment) >= 5:
            score = np.mean([stable[j] for j in segment], axis=0)
            weights = np.minimum((score/max(.01, score.mean()))**4, 16.)
            for j in segment:
                m, info = estimates[j]
                gray = cv2.cvtColor(frames[j], cv2.COLOR_BGR2GRAY)
                try:
                    q = patch.recheck(gray, alpha[j], m, weights)
                    if q is not None:
                        targets[j] = q
                        info['rechecked'] = True
                except (ValueError, np.linalg.LinAlgError):
                    pass  # Preserve the first valid observation on degeneracy.
                if progress and (j-source['start']) % 30 == 0:
                    progress(count+j-source['start']+1, 2*count)
        segment = []
    return stabilizer.finish(estimates, targets)
