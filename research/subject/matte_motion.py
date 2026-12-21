"""Local native-grid motion and consistency for refinement and corrections."""
from dataclasses import dataclass

import cv2
import numpy as np


def bgr8(image):
    if image.dtype == np.uint16:
        return np.rint(image/257.).astype(np.uint8)
    return image


def crop_box(mask, pad=0):
    x, y, w, h = cv2.boundingRect(mask.view(np.uint8))
    if not w:
        return None
    return (max(0, x-pad), max(0, y-pad),
            min(mask.shape[1], x+w+pad), min(mask.shape[0], y+h+pad))


def region(roi):
    x, y, r, b = roi
    return np.s_[y:b, x:r]


def different_shot(a, b):
    """Stop propagation also at the first/last frame and single-frame flashes."""
    def sample(im):
        img = cv2.resize(bgr8(im), (84, 48), interpolation=cv2.INTER_AREA)
        hist = cv2.calcHist([img], [0, 1, 2], None, [6]*3, [0, 256]*3)
        return img, hist/hist.sum()
    x, y = sample(a), sample(b)
    diff = np.mean(cv2.absdiff(x[0], y[0]))
    match = np.minimum(x[1], y[1]).sum()
    return bool(diff > 70 or (diff > 29 and match < .27))


@dataclass
class Motion:
    coords: np.ndarray
    confidence: np.ndarray
    error: np.ndarray
    distance: np.ndarray

    def warp(self, values, nearest=False):
        return cv2.remap(values, self.coords, None,
                         cv2.INTER_NEAREST if nearest else cv2.INTER_LINEAR,
                         borderMode=cv2.BORDER_CONSTANT)


def correspondence(current, other, *, precise=False):
    """Map current pixels to another view and test the reverse displacement.

    The motion search may use a pyramid. Sampling, validity, color and the
    final matte are always evaluated at the source resolution.
    """
    if current.shape != other.shape:
        raise ValueError('相邻帧尺寸不一致')
    h, w = current.shape[:2]
    if min(h, w) < 16:
        return None
    a, b = bgr8(current), bgr8(other)
    scale = min(1., (1024 if precise else 736)/max(w, h))
    wh = max(16, round(w*scale)), max(16, round(h*scale))
    def gray(c):
        im = cv2.cvtColor(c, cv2.COLOR_BGR2GRAY)
        return cv2.resize(im, wh, interpolation=cv2.INTER_AREA) if wh != (w, h) else im
    ga, gb = gray(a), gray(b)
    dis = cv2.DISOpticalFlow.create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    dis.setFinestScale(0 if precise or max(w, h) < 480 else 1)
    dis.setVariationalRefinementIterations(3)
    def flow(x, y):
        p = dis.calc(x, y, None)
        if wh != (w, h):
            p = cv2.resize(p, (w, h))
            p *= np.float32((w/wh[0], h/wh[1]))
        return p
    direct = flow(ga, gb)
    coords = direct.copy()
    coords[:, :, 0] += np.arange(w, dtype=np.float32)
    coords[:, :, 1] += np.arange(h, dtype=np.float32)[:, None]
    reverse = cv2.remap(flow(gb, ga), coords, None, cv2.INTER_LINEAR)
    error = np.linalg.norm(direct+reverse, axis=2)
    blurred = cv2.GaussianBlur(a, (3, 3), 0).astype(np.float32)
    warped = cv2.remap(cv2.GaussianBlur(b, (3, 3), 0), coords, None, cv2.INTER_LINEAR)
    distance = np.sqrt(np.mean((blurred-warped)**2, axis=2))
    valid = ((coords[:, :, 0] >= 0) & (coords[:, :, 0] <= w-1) &
             (coords[:, :, 1] >= 0) & (coords[:, :, 1] <= h-1))
    conf = np.exp(-np.square(error/(2.3 if precise else 3.)) - np.square(distance/21.))
    return Motion(coords, conf*valid, error, distance)
