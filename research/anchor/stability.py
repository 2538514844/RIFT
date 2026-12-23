"""Motion-compensated temporal filtering of projective registration residuals.

Two native images are rectified independently by their absolute poses. Flow
between those patches measures the remaining registration error. It is this
small displacement, not movement on screen, that can be averaged over time.
"""
import cv2
import numpy as np

from contract import homography, project
from engines import inside
from matte import background
from motion import area, refine


def distance(a, b):
    return np.linalg.norm(a-b, axis=1)


class Registration:
    """Observe exactly the same patch at one of two sampling densities."""

    def __init__(self, span, origin, step, density):
        self.size = tuple((np.rint(span/step)*density).astype(int))
        self.pitch = step/density
        self.crop = np.array([[self.pitch, 0, origin[0]], [0, self.pitch, origin[1]], [0., 0., 1.]])
        self.reverse = np.linalg.inv(self.crop)

    def read(self, gray, visible, pose):
        warp = pose @ self.crop
        image = cv2.warpPerspective(gray, warp, self.size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
        mask = cv2.warpPerspective(visible, warp, self.size, flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP)
        return image, cv2.erode(mask, np.ones((11, 11), np.uint8))

    def pair(self, prev, old_mask, current, mask, retry=True):
        corners = cv2.goodFeaturesToTrack(prev, 560, .002, 8, mask=old_mask, blockSize=5)
        if corners is None or len(corners) < 12:
            return None
        p = corners[:, 0].copy()
        opts = dict(winSize=(17, 17), maxLevel=2, criteria=(3, 20, .02))
        q, valid, err = cv2.calcOpticalFlowPyrLK(prev, current, p, None, **opts)
        back, reverse, _ = cv2.calcOpticalFlowPyrLK(current, prev, q, None, **opts)
        good = ((valid.ravel() != 0) & (reverse.ravel() != 0) & (distance(back, p) < 1.15)
                & (err.ravel() < 24) & inside(mask, q))
        p, q = p[good], q[good]
        if len(p) < max(12, .14*len(corners)):
            return None
        d, _ = cv2.findHomography(p, q, cv2.RANSAC, 1.6)
        if d is None:
            return None
        d = refine(d, p, q, 1.5)
        inliers = distance(project(d, p), q) < 1.6
        if (inliers.sum() < max(12, .45*len(p))
                or area(p[inliers]) < .09*self.size[0]*self.size[1]):
            return None
        if retry and inliers.mean() < .8:
            # A large residual can leave one side just outside the search
            # basin. Re-sample once in alignment before accepting its tilt.
            aligned = cv2.warpPerspective(current, d, self.size,
                                           flags=cv2.WARP_INVERSE_MAP | cv2.INTER_LINEAR)
            visible = cv2.warpPerspective(mask, d, self.size,
                                           flags=cv2.WARP_INVERSE_MAP | cv2.INTER_NEAREST)
            delta = self.pair(prev, old_mask, aligned, visible, False)
            if delta is not None:
                return self.crop @ d @ self.reverse @ delta
        return self.crop @ d @ self.reverse


class Stabilizer:
    def __init__(self, config):
        src = config['source']
        self.width, self.fps, self.ref = src['width'], src['fps'], config['reference']
        self.quad = np.float64(config['region'])
        self.inverse = np.linalg.inv(homography(self.quad))
        # A wider guard makes rotation and foreshortening observable even
        # when a hand hides one side of the target patch.
        span = np.maximum(1.5*np.ptp(self.quad, axis=0), [self.width*.38, src['height']*.27])
        origin = np.mean(self.quad, axis=0)-span/2
        step = max(1., np.max(span/[704, 420]))
        self.base = Registration(span, origin, step, 1)
        self.detail = Registration(span, origin, step, 2)
        self.reference_area = area(self.quad)
        # Larger patches constrain perspective well on their own. Average
        # less over time there to avoid mixing different depths during a pan.
        extent = np.sqrt(area(self.quad)/(src['width']*src['height']))
        self.sigma = self.fps*np.clip(.0135/max(.01, extent), .04, .15)
        # Rewarping the entire guard only makes sense when the target spans
        # a substantial part of it. Otherwise it can lock onto a nearby plane.
        self.retry = area(self.quad) >= .25*np.prod(span)
        self.previous = None
        self.links = {}

    def refine_link(self, link, mapped, previous, current, scale):
        # Downsampling a magnified surface into the base guard can turn
        # subpixel aliasing into a visible kick at an extrapolated corner.
        # Require independent support at twice the sample density. Average
        # projected positions in reference pixels, not matrix coefficients.
        if previous is None or current is None or scale <= 1:
            return link
        try:
            other = self.detail.pair(*previous, *current, self.retry)
            if other is None:
                return link
            detail = project(other, self.quad)
            homography(detail)
            if distance(mapped, detail).max() > 2.5*self.base.pitch:
                return link
            fraction = min(.5, 2*(scale-1))
            return homography(mapped+(detail-mapped)*fraction) @ self.inverse
        except (ValueError, np.linalg.LinAlgError):
            return link

    def observe(self, n, gray, alpha, pose):
        if pose is None:
            self.previous = None
            return
        visible = background(alpha, 10)
        base = self.base.read(gray, visible, pose)
        scale = self.base.pitch*np.sqrt(area(project(pose, self.quad))/self.reference_area)
        detail = self.detail.read(gray, visible, pose) if scale > 1 else None
        if self.previous is not None:
            before, previous, old_detail, old_scale = self.previous
            try:
                link = self.base.pair(*previous, *base, self.retry)
                if link is not None:
                    mapped = project(link, self.quad)
                    homography(mapped)
                    limit = max(.035*self.width, .2*np.ptp(self.quad, axis=0).max())
                    if distance(mapped, self.quad).max() < limit:
                        # The time coordinate barely advances on duplicate
                        # frames. A fast pan shortens the averaging window.
                        speed = np.median(distance(project(pose, mapped), project(before, self.quad)))
                        step = min(1., speed/(.0008*self.width)) + 20*speed/self.width
                        link = self.refine_link(link, mapped, old_detail, detail, min(scale, old_scale))
                        self.links[n] = link, np.linalg.inv(link), step
            except (ValueError, np.linalg.LinAlgError):
                pass  # Lost correspondence or a pole splits the smoothing segment.
        self.previous = pose, base, detail, scale

    def offset(self, n, weights, targets):
        sigma = self.sigma
        total = targets.get(n, self.quad)*weights[n]
        mass = weights[n]
        # Compose only inside this short neighborhood. Never accumulate a
        # path over a shot, never cross a cut, a held frame or a weak link.
        for side in (-1, 1):
            transform, elapsed = np.eye(3), 0.
            for k in range(1, round(3*sigma)+1):
                j = n+side*k
                edge = self.links.get(max(j, j-side))
                if not edge:
                    break
                elapsed += edge[2]
                if elapsed > 3*sigma:
                    break
                transform = transform @ edge[0 if side < 0 else 1]
                try:
                    transported = project(transform, targets.get(j, self.quad))
                except ValueError:
                    break
                w = weights[j]*np.exp(-.5*(elapsed/sigma)**2)
                total += transported*w
                mass += w
        return total/mass-self.quad

    def finish(self, estimates, targets=None):
        targets = targets or {}
        weights = {self.ref: 1.}
        for n, result in estimates.items():
            if result:
                info = result[1]
                weights[n] = max(.08, min(1., info.get('fraction', 0)*1.7,
                                            info.get('spread', 0)*1.2))**2
        shifts = {n: self.offset(n, weights, targets) for n in weights}
        # Keep the exact reference identity without introducing a one-frame
        # kink. Remove its small residual smoothly on either side.
        for side in (-1, 1):
            elapsed = 0.
            for k in range(1, round(3*self.sigma)+1):
                n = self.ref+side*k
                edge = self.links.get(max(n, n-side))
                if not edge:
                    break
                elapsed += edge[2]
                shifts[n] -= shifts[self.ref]*np.exp(-.5*(elapsed/(self.sigma))**2)
        for n, result in estimates.items():
            if not result:
                continue
            base, info = result
            info['connected'] = n in self.links
            try:
                m = base @ homography(self.quad+shifts[n]) @ self.inverse
                a, b = project(base, self.quad), project(m, self.quad)
                homography(b)
                if .55 < area(b)/area(a) < 1.8 and distance(a, b).max() < .08*self.width:
                    estimates[n] = m, info
                    info['stabilized'] = round(float(distance(a, b).max()), 3)
            except (ValueError, np.linalg.LinAlgError):
                continue
        return estimates
