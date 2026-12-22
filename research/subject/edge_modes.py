"""Optional native-pixel edge passes on the same unthresholded Cutie crop."""
import time

import cv2
import numpy as np

from alpha_codec import pack_alpha
from color_matte import purify
from matte_motion import bgr8, region
from matting import trimap


def guided(image, prob):
    """Fast guided filter. Fit an RGB affine model at half scale, evaluate at 1:1."""
    h, w = prob.shape
    # Keep the same 2x2 sample grid on overlapping tiles and odd crop sizes.
    if (h | w) & 1:
        image = cv2.copyMakeBorder(image, 0, h%2, 0, w%2, cv2.BORDER_REPLICATE)
        prob = cv2.copyMakeBorder(prob, 0, h%2, 0, w%2, cv2.BORDER_REPLICATE)
    full = prob.shape[::-1]
    small = (full[0]//2, full[1]//2)
    guide = image.astype(np.float32)/255
    rgb = cv2.resize(guide, small, interpolation=cv2.INTER_AREA)
    p = cv2.resize(prob, small, interpolation=cv2.INTER_AREA)

    def mean(x):
        return cv2.blur(x, (5, 5))

    mu, avg = mean(rgb), mean(p)
    cov = mean(rgb*p[..., None])-mu*avg[..., None]
    matrix = np.empty((*p.shape, 3, 3), np.float32)
    for j in range(3):
        for k in range(j+1):
            value = mean(rgb[..., j]*rgb[..., k])-mu[..., j]*mu[..., k]
            if k == j:
                value += (10/255)**2
            matrix[..., j, k] = matrix[..., k, j] = value
    a = np.linalg.solve(matrix, cov[..., None])[..., 0]
    b = avg-np.sum(a*mu, axis=2)
    slopes = cv2.resize(mean(a), full, interpolation=cv2.INTER_LINEAR)
    offset = cv2.resize(mean(b), full, interpolation=cv2.INTER_LINEAR)
    return np.clip(np.sum(slopes*guide, axis=2)+offset, 0, 1)[:h,:w]


def align(image, prob, strength):
    """Bound memory on 4K shots. Overlap covers both box filters and interpolation."""
    h, w = prob.shape
    out = prob.copy()
    for y in range(0, h, 512):
        for x in range(0, w, 512):
            t, l = max(0, y-12), max(0, x-12)
            sl = np.s_[t:y+524, l:x+524]
            p = prob[sl]
            if p.max() == p.min():
                continue
            q = guided(image[sl], p)
            inner = np.s_[y-t:y-t+512, x-l:x-l+512]
            # In flat colors the guided estimate becomes a local average.
            # Cap its pull so it cannot erase a high-confidence one-pixel line.
            out[y:y+512, x:x+512] += np.clip(strength*(q[inner]-p[inner]), -.28, .28)
    return out


def deburr(prob):
    # Symmetric grayscale opening/closing. Limit changes to 6/255 even on
    # an isolated one-pixel line. A full opening would erase the sword tip.
    cross = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    low = cv2.morphologyEx(prob, cv2.MORPH_OPEN, cross)
    high = cv2.morphologyEx(prob, cv2.MORPH_CLOSE, cross)
    return prob + np.clip((low+high-2*prob)*.18, -6/255, 6/255)


def narrow_matte(image, prob, estimator):
    # The threshold defines only the trimap, at native resolution. Never
    # allow uncertain scores to widen the band beyond three pixels per side.
    inside = (prob >= .5).view(np.uint8)
    distance = cv2.distanceTransform(inside, cv2.DIST_L2, 5)
    outside = cv2.distanceTransform(1-inside, cv2.DIST_L2, 5)
    tri = np.full(prob.shape, 128, np.uint8)
    tri[outside > 3] = 0
    thin = cv2.dilate(distance, np.ones((5, 5), np.uint8)) < 3
    tri[(distance > 3) | (thin & (prob > .91))] = 255
    fallback = np.where(tri == 128, prob, inside)
    prediction = estimator.estimate(image, tri, fallback)
    return prob if prediction is None else prediction


def process_edges(image, prob, mode, estimator=None):
    """Return native alpha and sparse RGB corrections in the existing recipe format."""
    if mode not in ('A', 'B') or mode == 'B' and estimator is None:
        raise ValueError('边缘 B 需要本机 ViTMatte 增强包，可改用 A')
    if prob.shape != image.shape[:2] or prob.dtype != np.float32:
        raise ValueError('需要与原片等大的 Cutie 浮点概率图')
    frame = bgr8(image)
    if mode == 'A':
        result = deburr(align(frame, prob, .85))
    else:
        result = align(frame, narrow_matte(frame, prob, estimator), .28)
    alpha = np.rint(result.clip(0, 1)*255).astype(np.uint8)
    _, signed = trimap(alpha)
    correction = purify(frame, alpha, signed, np.zeros_like(alpha, bool), None, None, alpha)
    tint = None
    if correction is not None:
        loc, shifts, _ = correction
        tint = np.zeros_like(frame)
        tint[loc] = shifts
    return alpha, tint


def source_crop(maps, i):
    """Pad the saved float crop with known background for native filter support."""
    x, y, prob = maps.crop(i)
    h, w = maps.shape
    l, t = max(0, x-24), max(0, y-24)
    r, b = min(w, x+prob.shape[1]+24), min(h, y+prob.shape[0]+24)
    padded = np.zeros((b-t, r-l), np.float32)
    padded[y-t:y-t+len(prob), x-l:x-l+prob.shape[1]] = prob
    return (l,t), region((l,t,r,b)), padded


def finish_edges(job, maps, report):
    """Emit independent drafts. Only the variant chosen in the editor is saved."""
    modes = job.req['edgeMode']
    if len(maps.info) < 2 or job.pin not in maps.info:
        raise ValueError('此处没有连续的 Cutie 结果，请在镜头内选取一段视频')
    length, total = len(job.records), 0
    for i in range(length):
        state, score, _, _ = job.records[i]
        if state == 'lost' or i not in maps.info or not maps.info[i][4]:
            if i == job.pin:
                raise ValueError('起始帧没有可见的 Cutie 轮廓，请另选一帧')
            state, score = 'lost', 0
            variants = [{'layers': [{'base': ''}]} for _ in modes]
        else:
            origin, sl, prob = source_crop(maps, i)
            image = job.source[i][sl]
            def encode(data):
                return pack_alpha(data, origin, maps.shape)
            base = encode(np.rint(255*prob).astype(np.uint8))
            variants = []
            for mode in modes:
                alpha, tint = process_edges(image, prob, mode, job.estimator)
                code = encode(alpha) or base
                layer = {'base': base}
                if code != base:
                    layer['auto'] = code
                detail = {'layers': [layer]}
                if tint is not None:
                    detail['tint'] = [encode(tint[..., c]) for c in range(3)]
                variants.append(detail)
        for detail in variants:
            total += sum(map(len, detail['layers'][0].values())) + sum(map(len, detail.get('tint', [])))
        if total > 256*1024**2:
            raise ValueError('边缘数据过大，请缩短区间')
        layer = variants[0]['layers'][0]
        sample = [job.first+i, state, score, layer.get('auto', layer['base'])]
        job.emit(sample=sample, detail=variants[0], **({'edgeB': variants[1]} if len(variants) == 2 else {}))
        if i%5 == 0 or i+1 == length:
            job.status(f'按原图处理边缘 · {i+1} / {length}', .72+.279*(i+1)/length)
    report.update(edgeMode=modes, matteTiles=job.estimator.tiles if job.estimator else 0,
                  trackSeconds=report['seconds'], seconds=round(time.perf_counter()-job.start, 3))
    job.emit(report=report, message='边缘处理完成', progress=1)
    return report
