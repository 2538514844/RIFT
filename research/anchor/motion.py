"""Estimate absolute poses from reference correspondences. Never smooth through a whip pan."""
from math import atan2, degrees, hypot

import cv2
import numpy as np

from contract import VERSION, homography, keys, plane, point, project, require, validate
from engines import directions


def area(points):
    return cv2.contourArea(cv2.convexHull(np.float32(points))) if len(points) >= 3 else 0.


def refine(m, p, q, threshold):
    """Reduce frame-to-frame jumps when RANSAC picks different minimal point sets.

    Solve for a small correction in destination pixels. Cauchy weights reduce the
    leverage of off-plane tracks without snapping points in/out at a binary cutoff.
    """
    center = q.mean(axis=0)
    origin = np.eye(3)
    origin[:2, 2] = -center
    target = q-center
    initial = project(m, p)-center
    a = np.column_stack((initial, np.ones(len(p))))
    system = np.zeros((2*len(p), 8))
    system[::2, :3] = system[1::2, 3:6] = a
    system[:, 6:] = -np.repeat(initial, 2, axis=0)*target.reshape(-1, 1)
    delta = np.eye(3)
    for _ in range(5):
        error = np.linalg.norm(project(delta, initial)-target, axis=1)
        weights = 1/(1+(error/threshold)**2)
        depth = a @ delta[2]
        w = np.repeat(weights/depth, 2)
        params, _, rank, _ = np.linalg.lstsq(system*w[:, None], target.ravel()*w, rcond=None)
        if rank < 8:
            return m
        delta = np.append(params, 1).reshape(3, 3)
    return np.linalg.inv(origin) @ delta @ origin @ m


def fit(p, q, pin, threshold, extent):
    """Prefer a well-supported plane. Fall back to an affine fit on a narrow patch."""
    if len(p) < 6:
        return None
    methods = ('similarity',) if pin else ('projective', 'affine')
    for method in methods:
        if method == 'projective':
            if len(p) < 9:
                continue
            m, _ = cv2.findHomography(p, q, cv2.RANSAC, threshold, maxIters=2000, confidence=.997)
        else:
            solver = cv2.estimateAffinePartial2D if pin else cv2.estimateAffine2D
            affine, _ = solver(p, q, method=cv2.RANSAC, ransacReprojThreshold=threshold,
                               maxIters=1500, confidence=.997, refineIters=10)
            m = None if affine is None else np.vstack((affine, [0., 0., 1.]))
        if m is None or not np.isfinite(m).all():
            continue
        try:
            # OpenCV fixes h33 at the image origin, which can be across the
            # horizon on a steeply foreshortened wall. Normalize at its center.
            center_depth = extent.mean(axis=0) @ m[2, :2] + m[2, 2]
            if abs(center_depth) < 1e-8:
                continue
            m = m / center_depth
            if method == 'projective':
                m = refine(m, p, q, threshold)
            err = np.linalg.norm(project(m, p)-q, axis=1)
            valid = err <= threshold
            count = int(valid.sum())
            if count < max(6, .3*len(p)):
                continue
            cover = area(p[valid])/max(area(extent), 1.)
            if cover < (.17 if method == 'projective' else .045):
                continue
            quad = project(m, extent)
            homography(quad)
            ratio = area(quad)/area(extent)
            if not .015 < ratio < 70:
                continue
            # A pole close to the patch is unstable even before the quad flips.
            depth = extent @ m[2, :2] + m[2, 2]
            if depth.max() > 5.*depth.min():
                continue
        except (ValueError, np.linalg.LinAlgError):
            continue
        med = float(np.median(err[valid]))
        confidence = (count/len(p) * min(1., cover/.4) * min(1., count/16)
                      * np.exp(-.5*(med/threshold)**2))
        return m, dict(method=method, candidates=len(p), inliers=count, coverage=round(cover, 4),
                       residual=round(med, 3), confidence=round(float(confidence), 4))
    return None


def occlusion(geometry, alpha):
    if 'position' in geometry:
        x, y = np.rint(geometry['position']).astype(int)
        return bool(0 <= y < len(alpha) and 0 <= x < alpha.shape[1] and alpha[y, x] >= 16)
    poly = np.rint(geometry['corners']).astype(np.int32)
    x, y, w, h = cv2.boundingRect(poly)
    l, t = max(0, x), max(0, y)
    r, b = min(alpha.shape[1], x+w), min(len(alpha), y+h)
    if r <= l or b <= t:
        return False
    region = np.zeros((b-t, r-l), np.uint8)
    cv2.fillConvexPoly(region, poly-[l, t], 1)
    return bool(np.count_nonzero(region & (alpha[t:b, l:r] >= 16)) > .002*region.sum())


def pose(matrix, config):
    if 'position' in config:
        center = project(matrix, [config['position']])[0]
        # Retain only the uniform scale and rotation of the local derivative.
        # A floating title stays front-facing even on a foreshortened background.
        depth = np.dot(matrix[2, :2], config['position']) + matrix[2, 2]
        jac = (matrix[:2, :2]-np.outer(center, matrix[2, :2]))/depth
        a, b = np.trace(jac)/2, (jac[1, 0]-jac[0, 1])/2
        scale = round(100*hypot(a, b), 6)
        require(scale > 0, '悬空钉点退化')
        return dict(position=np.round(center, 4).tolist(), scale=scale,
                    rotation=round(degrees(atan2(b, a)), 6))
    return plane(project(matrix, config['corners']))


def check_config(config, frames):
    source = config['source']
    keys(source, 'width height fps start end')
    require(all(type(v) is int for v in source.values()) and type(config['reference']) is int
            and (source['width'], source['height']) == (frames.w, frames.h)
            and source['fps'] in (30, 60) and abs(frames.fps-source['fps']) <= .02
            and 0 <= source['start'] <= config['reference'] < source['end'] <= frames.count,
            '原片尺寸、帧率、范围或参考帧无效')
    require(('position' in config) != ('corners' in config), '必须指定且只指定一个钉点或贴面')
    if 'corners' in config:
        homography(config['corners'])
    else:
        require(point(config['position']), '钉点坐标无效')
    region = config['region']
    require(isinstance(region, list) and len(region) == 4 and all(map(point, region)),
            '参考选区必须有四个坐标')
    homography(region)
    if 'crop' in config:
        crop = config['crop']
        require(isinstance(crop, list) and len(crop) == 4 and all(type(v) is int for v in crop)
                and 0 <= crop[0] < crop[2]-1 < frames.w and 0 <= crop[1] < crop[3]-1 < frames.h,
                '推理取景范围无效')


def solve(engine, config, alpha, measurements, estimates=None):
    src, ref = config['source'], config['reference']
    pin = 'position' in config
    extent = np.array(config['region'], np.float64)
    threshold = max(2., .0026*src['width'])
    diag = {ref: dict(method='reference', confidence=1.)}
    samples = {}
    for indices in directions(src, ref):
        current = pose(np.eye(3), config)
        for n in indices:
            if n != ref:
                p, q = measurements[n]
                result = estimates[n] if estimates is not None else fit(p, q, pin, threshold, extent)
                if result:
                    transform, diag[n] = result
                    try:
                        current = pose(transform, config)
                    except ValueError:
                        result = None
                if not result:
                    diag[n] = dict(method='hold', confidence=0., candidates=len(p))
            samples[n] = dict(frame=n, confidence=diag[n]['confidence'], held=diag[n]['method']=='hold',
                              occluded=occlusion(current, alpha[n]), **current)
    track = dict(version=VERSION, engine=engine, source=src, reference=ref,
                 mode='pin' if pin else 'plane', frames=[samples[n] for n in sorted(samples)],
                 manual=config.get('manual', []))
    return validate(track), diag
