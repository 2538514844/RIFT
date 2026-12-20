"""Remove background visible through open shapes using other source frames.

Only accept textured patches independently observed as background in two
registered views. The camera fit uses points outside the proposed subject.
No background image is supplied by the user or kept after the job.
"""
import cv2
import numpy as np

from resolve import mix


def features(image, prob):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if gray.dtype != np.uint8:
        gray = (gray/257.).astype(np.uint8)
    orb = cv2.ORB_create(1400, fastThreshold=12)
    points, desc = orb.detectAndCompute(gray, (prob < .25).astype(np.uint8)*255)
    return np.float32([q.pt for q in points]), desc


def align(a, b):
    au, ad = a
    bu, bd = b
    if min(len(au), len(bu)) < 35:
        return None
    pairs = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(ad, bd, k=2)
    good = [x for x, y in pairs if x.distance < y.distance*.74 and x.distance < 58]
    if len(good) < 35:
        return None
    p = au[[q.queryIdx for q in good]]
    r = bu[[q.trainIdx for q in good]]
    h, mask = cv2.estimateAffinePartial2D(p, r, ransacReprojThreshold=2.)
    if h is None or mask.sum() < 30 or mask.mean() < .55:
        return None
    valid = mask.ravel() > 0
    err = p[valid] @ h[:, :2].T + h[:, 2] - r[valid]
    if np.median(np.linalg.norm(err, axis=1)) > 1.3:
        return None
    return h


def remove_background(prob, image, distance):
    def mean(a):
        return cv2.boxFilter(a.astype(np.float32), -1, (13, 13))
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
    if image.dtype == np.uint16:
        gray /= 257.
    texture = mean(gray*gray)-mean(gray)**2 > 18
    match = distance < 4.4
    known = (mean(match) > .25) & (mean(match & texture) > .035) & (distance < 9)
    inside = prob > .5
    base = np.count_nonzero(inside)
    if not base or not .017 < np.count_nonzero(known & inside)/base < .4:
        return prob
    return np.where(known, 0., prob)


class Background:
    def __init__(self, source, layers, first, last):
        self.layers = layers
        self.views = {}
        # A view is RGB plus a byte mask. Upper bound independent of duration.
        capacity = min(12, (192 << 20)//(source.w*source.h*4))
        for i in np.unique(np.linspace(first, last, capacity).astype(int)):
            i = int(i)
            image = self.raw(source[i])
            p = self.probability(i)
            feat = features(image, p)
            if len(feat[0]) >= 35:
                self.views[i] = (image, (p > .2).astype(np.uint8), feat)

    @staticmethod
    def raw(image):
        return image if image.dtype == np.uint8 else (image/257.).astype(np.uint8)

    def probability(self, i):
        return mix([v.read(i) for v in self.layers])

    def correct(self, image, i, roi, prob):
        if len(self.views) < 2:
            return prob
        x, y, r, b = roi
        width, height = r-x, b-y
        image = self.raw(image)
        feat = self.views[i][2] if i in self.views else features(image, self.probability(i))
        crop = image[y:b, x:r]
        native = cv2.GaussianBlur(crop, (3, 3), 0).astype(np.float32)
        best = np.full(prob.shape, 255., np.float32)
        second = best.copy()
        for j, (reference, outside, ref_feat) in self.views.items():
            if abs(i-j) < 4:
                continue
            h = align(feat, ref_feat)
            if h is None:
                continue
            h[:, 2] += h[:, :2] @ [x, y]

            def warp(a):
                return cv2.warpAffine(a, h, (width, height),
                                      flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                                      borderMode=cv2.BORDER_CONSTANT, borderValue=1)

            match = cv2.GaussianBlur(warp(reference), (3, 3), 0).astype(np.float32)
            diff = np.sqrt(np.mean((native-match)**2, axis=-1))
            diff[warp(outside) > 0] = 255
            second = np.minimum(second, np.maximum(best, diff))
            best = np.minimum(best, diff)
        return remove_background(prob, crop, second)
