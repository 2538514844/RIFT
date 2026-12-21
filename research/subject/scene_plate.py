"""Short-range, source-pixel reconstruction of newly exposed surfaces.

A registration is estimated on the *outside* of both subject mattes.
Use only source pixels that are independently visible in multiple views.
A textureless color match cannot establish that an object is background.
"""
from dataclasses import dataclass

import cv2
import numpy as np

from matte_motion import bgr8, different_shot, region


@dataclass
class Plate:
    color: np.ndarray
    samples: np.ndarray
    same: np.ndarray
    different: np.ndarray
    views: int


def _exterior(alpha):
    return cv2.dilate((alpha > 18).astype(np.uint8),
                      np.ones((11, 11), np.uint8)) == 0


def _register(gray, other, points, outside):
    """Fit the dominant local plane, rejecting parallax and ambiguous tracks."""
    if points is None or len(points) < 12:
        return None
    options = dict(winSize=(17, 17), maxLevel=3, minEigThreshold=.00012)
    target, ok, error = cv2.calcOpticalFlowPyrLK(gray, other, points, None, **options)
    if target is None:
        return None
    start, reverse, _ = cv2.calcOpticalFlowPyrLK(other, gray, target, None, **options)
    if start is None:
        return None
    a, b = points[:, 0], target[:, 0]
    valid = ((ok[:, 0] > 0) & (reverse[:, 0] > 0) & (error[:, 0] < 14) &
             (np.linalg.norm(start[:, 0]-a, axis=1) < .85))
    h, w = gray.shape
    valid &= (b[:, 0] >= 1) & (b[:, 0] < w-1) & (b[:, 1] >= 1) & (b[:, 1] < h-1)
    a, b = a[valid], b[valid]
    exterior = outside[tuple(np.int32(np.rint(b)).T[::-1])]
    a, b = a[exterior], b[exterior]
    if len(a) < 11:
        return None
    fit, inliers = cv2.estimateAffinePartial2D(a, b, ransacReprojThreshold=1.75)
    if fit is None or inliers.sum() < max(10, .48*len(a)):
        return None
    good = inliers[:, 0] != 0
    size = np.ptp(a[good], axis=0)
    if min(size) < 14 or max(size) < .18*min(w, h):
        return None
    residual = np.linalg.norm(a[good]@fit[:, :2].T+fit[:, 2]-b[good], axis=1)
    if (np.median(residual) > .85 or not .72 < np.linalg.det(fit[:, :2]) < 1.38):
        return None
    return fit


def _consensus(images, seen):
    """Choose a supported mode without seeing the color in the query frame."""
    count = np.zeros(seen.shape[1:], np.uint8)
    result = np.zeros_like(images[0])
    # Small independent batches avoid O(views^2 * width * height) storage.
    colors = images.astype(np.int16)
    for j, candidate in enumerate(colors):
        votes = seen & (np.max(np.abs(colors-candidate), axis=3) <= 11)
        score = np.sum(votes, axis=0, dtype=np.uint8)
        accept = seen[j] & (score > count)
        if accept.any():
            total = np.sum(images[:, accept]*votes[:, accept, None], axis=0, dtype=np.uint16)
            result[accept] = np.rint(total/score[accept, None])
            count[accept] = score[accept]
    count[2*count <= np.sum(seen, axis=0)] = 0
    return result, count


def reconstruct(source, i, roi, alpha, others):
    """others yields (frame number, full alpha) in the same visible run.

    The return value has the requested ROI's coordinates, even if the
    registration needs a larger support area. No extrapolation across cuts.
    """
    x, y, r, b = roi
    span = max(r-x, b-y)
    pad = max(72, min(290, round(.72*span)))
    h, w = alpha.shape
    l, t = max(0, x-pad), max(0, y-pad)
    large = np.s_[t:min(h, b+pad), l:min(w, r+pad)]
    frame = bgr8(source[i][large])
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    outside = _exterior(alpha[large])
    points = cv2.goodFeaturesToTrack(gray, 550, .005, 6, mask=outside.view(np.uint8), blockSize=5)
    if points is None or len(points) < 12:
        return None
    views, valid = [], []
    primary = alpha[region(roi)] >= 128
    native = frame[y-t:b-t, x-l:r-l]
    for j, other in others:
        if j == i:
            continue
        alternate = bgr8(source[j][large])
        if different_shot(frame, alternate):
            continue
        clear = _exterior(other[large])
        fit = _register(gray, cv2.cvtColor(alternate, cv2.COLOR_BGR2GRAY), points, clear)
        if fit is None:
            continue
        fit[:, 2] += fit[:, :2] @ (x-l, y-t)
        flags = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
        observed = cv2.warpAffine(clear.view(np.uint8)*255, fit, (r-x, b-y),
                                  flags=flags) == 255
        if np.count_nonzero(primary & observed) < 12:
            continue
        color = cv2.warpAffine(alternate, fit, (r-x, b-y), flags=flags)
        edge = observed & outside[y-t:b-t, x-l:r-l]
        if (np.count_nonzero(edge) < 90 or
                np.mean(cv2.absdiff(native, color)[edge].max(axis=1) < 15) < .47):
            continue
        views.append(color)
        valid.append(observed)
        if len(views) == 8:
            break
    if len(views) < 2:
        return None
    plate = np.empty_like(native)
    count = np.zeros(primary.shape, np.uint8)
    for start in range(0, b-y, 96):
        sl = slice(start, start+96)
        plate[sl], count[sl] = _consensus(np.stack([v[sl] for v in views]),
                                         np.stack([m[sl] for m in valid]))
    good = count >= 2
    distance = cv2.absdiff(native, plate).max(axis=2)
    # Exact comparisons in a textured neighborhood have more evidential
    # value than matching a flat patch of wall or an actor's uniform.
    def density(field):
        return cv2.boxFilter(field.astype(np.float32), -1, (7, 7))
    detail = cv2.morphologyEx(native, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).max(axis=2)
    agree = good & (distance < 10)
    same = (agree & (density(agree) > .49) & (density(agree & (detail > 15)) > .10))
    different = good & (distance > 32) & (density(good & (distance > 25)) > .59)
    return Plate(plate, count, same, different, len(views))
