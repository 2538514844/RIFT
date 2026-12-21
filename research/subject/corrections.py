"""Local native-frame editor operations. No writes to the original media."""
import time

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from matte_motion import bgr8, correspondence, crop_box, different_shot, region

area = np.count_nonzero


def validate_polish(req):
    rows = req['polish']
    if not isinstance(rows, list) or not 1 <= len(rows) <= 512:
        raise ValueError('精修区间无效')
    last = req['first']-1
    for row in rows:
        if (not isinstance(row, list) or not 2 <= len(row) <= 10 or type(row[0]) is not int
                or not last < row[0] <= req['last'] or any(type(c) is not str for c in row[1:])):
            raise ValueError('精修原始图层无效')
        last = row[0]


def check_source(frames, req):
    if (req['nativeFrames'] != frames.count or (req['w'], req['h']) != (frames.w, frames.h)
            or abs(frames.fps-req['fps']) > .02):
        raise ValueError('原片与局部修正尺寸或帧率不符')


def polish(frames, req, emit, *, models=None):
    """Re-estimate an existing track on the source, without re-tracking it.

    Only original layers travel to the engine. Human overrides, visibility
    and locks stay in the editor through completion, cancellation or error.
    """
    from finish import details
    from matting import refine
    from object_appearance import local_pack
    estimator = None
    pack = local_pack(models)
    if pack:
        import torch
        from matte_prior import MattePrior
        torch.set_num_threads(3)
        estimator = MattePrior(pack, 'cuda' if torch.cuda.is_available() else 'cpu')
    check_source(frames, req)
    validate_polish(req)
    start = time.perf_counter()
    cv2.setNumThreads(2)
    shape = frames.h, frames.w
    rows = {n:layers for n,*layers in req['polish']}
    cache = {}
    def read(n):
        if n not in cache:
            base, *parts = [unpack_alpha(code, shape) for code in rows[n]]
            for item in parts:
                np.maximum(base, item, out=base)
            cache[n] = base, parts
        return cache[n]
    changed = 0
    for i, n in enumerate(rows):
        base, parts = read(n)
        neighbors = []
        if base.any() and n-1 in rows and n+1 in rows:
            neighbors = [(frames[j], read(j)[0]) for j in (n-1, n+1)]
        if base.any():
            lock = None
            if parts:
                lock = np.zeros(shape, bool)
                for item in parts:
                    lock |= item > 0
            auto, tint, _ = refine(frames[n], base, protect=lock, neighbors=neighbors, estimator=estimator)
            if not auto.any():
                auto, tint = base, None
            detail = details(base, auto, parts, tint)
            changed += int(tint is not None or not np.array_equal(auto, base))
        else:
            detail = {'layers': [{'base': ''}]}
        emit(polished=[n, detail], progress=(i+1)/len(rows),
             message=f'按原片重算智能精修 · {i+1} / {len(rows)}')
        for key in list(cache):
            if key < n:
                del cache[key]
    emit(report={'seconds': round(time.perf_counter()-start, 3), 'count': len(rows), 'changed': changed},
         message='重算完成', progress=1)


def validate_edit(req):
    edit = req['edit']
    if (not isinstance(edit, dict) or set(edit) != {'mode', 'mask', 'value', 'source', 'subject'}
            or edit['mode'] not in ('recompute', 'infer', 'propagate')
            or any(not isinstance(edit[k], str) for k in ('mask', 'value', 'source', 'subject'))
            or not edit['mask']):
        raise ValueError('局部修正参数无效')
    if edit['mode'] != 'propagate' and req['first'] != req['last']:
        raise ValueError('仅重算当前源帧')


def propagate_patch(frames, origin, end, mask, value, subject, notify):
    """Transport only confirmed pixels, never the entire target silhouette.

    Automatic predictions have no authority over confirmed editor regions.
    Per-pixel guards and other human anchors are also checked in the editor.
    """
    if end == origin:
        return ''
    step = 1 if end > origin else -1
    original = area(mask)
    if not original:
        return '没有可传播区域'
    previous, base = frames[origin], original
    reference_color = None
    for target in range(origin+step, end+step, step):
        image = frames[target]
        if different_shot(previous, image):
            return '镜头变化'
        x, y, r, b = crop_box(mask)
        pad = min(208, max(52, round(.7*max(r-x, b-y)), round(min(mask.shape)*.08)))
        sl = region(crop_box(mask, pad))
        motion = correspondence(image[sl], previous[sl], precise=True)
        if motion is None:
            return '运动信息不足'
        warped = motion.warp(mask[sl].view(np.uint8), nearest=True) > 0
        if not warped.any():
            return '修正区域离开画面'
        good = warped & (motion.confidence > .22) & (motion.distance < 30)
        count = area(good)
        if (count < .57*base or count < .56*area(warped) or count > 1.65*base
                or count < .35*original or count > 2.6*original):
            return '遮挡或局部运动不可靠'
        # Check the neighborhood independently. An occluder can have nearly
        # the same color as a very small stroke on a different subject.
        nearby = motion.warp(subject[sl], nearest=True) > 90
        if area(nearby) > 32 and (motion.confidence[nearby] > .25).mean() < .48:
            return '主体已变化或严重遮挡'
        if reference_color is None:
            reference_color = np.median(bgr8(previous[sl])[mask[sl]], axis=0)
        if np.linalg.norm(np.median(bgr8(image[sl])[good], axis=0)-reference_color) > 61:
            return '修正区域外观已变化'
        moved = motion.warp(value[sl], nearest=True)
        moved[~good] = 0
        mask = np.zeros_like(mask)
        mask[sl] = good
        value = np.zeros_like(value)
        value[sl] = moved
        next_subject = np.zeros_like(subject)
        next_subject[sl] = nearby.view(np.uint8)*255
        subject = next_subject
        notify(target, mask, value)
        previous, base = image, count
    return ''


def local_prediction(image, user, alpha, models, progress):
    """A positive stroke identifies a missing object or body part.

    The fresh model is asked about this local source crop only. Both the
    support of the stroke and the allowed modification area are bounded.
    """
    import torch
    from inference import load_sam
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    from dominant import interior_points
    from source_frames import model_rgb8
    extra = user & (alpha < 110)
    if not extra.any():
        return np.zeros_like(user), alpha
    x, y, r, b = crop_box(extra)
    span = max(r-x, b-y)
    pad = max(64, min(480, 2*span))
    roi = crop_box(extra, pad)
    sl = region(roi)
    seed = extra[sl]
    positive = interior_points(seed, 4)
    if not positive:
        y0, x0 = np.argwhere(seed)[0]
        positive = [(int(x0), int(y0))]
    progress('正在重新识别画笔附近的物体', .3)
    best = None
    with torch.inference_mode():
        predictor = SAM2ImagePredictor(load_sam(models, 'cuda' if torch.cuda.is_available() else 'cpu'))
        predictor.set_image(model_rgb8(image[sl]))
        radius = max(6, min(110, round(.65*span)))
        zone = cv2.distanceTransform((~seed).view(np.uint8), cv2.DIST_L2, 5) <= radius
        for n in sorted({1, len(positive)}):
            masks, scores, _ = predictor.predict(point_coords=np.float32(positive[:n]),
                point_labels=np.ones(n, np.int32), multimask_output=True)
            for raw, quality in zip(masks, scores, strict=True):
                m = raw > 0
                if not np.isfinite(quality) or quality < .43 or not m.any():
                    continue
                count = area(m)
                coverage = area(m & zone)/count
                if m.mean() > .78 or coverage < .18 and area(m & (alpha[sl] > 170)) < .48*count:
                    continue
                hit = area(m & seed)/max(1, min(count, area(seed)))
                if hit < .08:
                    continue
                score = .49*quality+.27*coverage+.24*hit
                if best is None or best[0] < score:
                    best = score, m
    if best is None:
        return np.zeros_like(user), alpha
    from resolve import edge_alpha
    estimate = edge_alpha(image[sl], best[1].astype(np.float32))
    result = alpha.copy()
    result[sl][zone] = np.maximum(estimate[zone], alpha[sl][zone])
    return result != alpha, result


def process_edit(frames, req, models, emit):
    start = time.perf_counter()
    cv2.setNumThreads(2)
    validate_edit(req)
    check_source(frames, req)
    shape = frames.h, frames.w
    edit = req['edit']
    def decode(k):
        return unpack_alpha(edit[k], shape)
    mask, value, alpha, subject = decode('mask') > 0, decode('value'), decode('source'), decode('subject')
    if not mask.any():
        raise ValueError('请涂抹需要修正的位置')
    value[~mask] = 0
    pin, mode = req['origin'], edit['mode']
    reasons = []
    count = 0
    def progress(message, portion):
        emit(message=message, progress=round(portion, 5))
    def send(n, region_mask, result):
        nonlocal count
        if not region_mask.any():
            return
        x, y, r, b = crop_box(region_mask)
        part = region_mask[y:b, x:r]
        chosen = np.where(part, result[y:b, x:r], np.uint8(0))
        emit(patch=[n, pack_alpha(part.view(np.uint8)*255, (x, y), shape), pack_alpha(chosen, (x, y), shape)])
        count += 1
        if mode == 'propagate':
            progress(f'已传播 {count} 帧', .1+.88*count/max(1, req['last']-req['first']))
    progress('正在核对原图局部', .06)
    if mode == 'propagate':
        for name, end in [('片头', req['first']), ('片尾', req['last'])]:
            reason = propagate_patch(frames, pin, end, mask, value, subject, send)
            if reason:
                reasons.append(f'向{name}遇到{reason}，已停止。')
    elif mode == 'infer':
        send(pin, *local_prediction(frames[pin], mask, alpha, models, progress))
    else:
        from matting import refine
        out, _, _ = refine(frames[pin], alpha, edit=mask)
        send(pin, mask & (out != alpha), out)
    emit(report={'seconds': round(time.perf_counter()-start, 3), 'count': count, 'reason': ''.join(reasons)},
         message='局部计算完成', progress=1)
