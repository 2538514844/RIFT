"""One drag selects an object, not a crop. Coordinates are native XYXY, half open."""
import cv2
import numpy as np

from source_frames import model_rgb8, native_crop


def check_box(shape, box):
    h, w = shape[:2]
    if len(box) != 4 or any(type(v) is not int for v in box):
        raise ValueError('框选需要四个原片整数坐标')
    x0, y0, x1, y1 = box
    if not (0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h and min(x1-x0, y1-y0) >= 4):
        raise ValueError('请在画面内框住完整主体')


def box_views(predictor, frame, box, cancel=lambda: None):
    check_box(frame.shape, box)
    x0, y0, x1, y1 = box
    xy = ((x0 + x1) // 2, (y0 + y1) // 2)
    span = max(x1-x0, y1-y0)
    h, w = frame.shape[:2]
    masks, info = [], []
    visited = set()
    for label, side in [('global', max(w, h)), ('native', max(1024, span)),
                        ('context', round(2.4 * span)), ('local', round(1.42 * span))]:
        cancel()
        view, (l, t) = native_crop(frame, xy, side)
        vh, vw = view.shape[:2]
        if (l, t, vw, vh) in visited:
            continue
        visited.add((l, t, vw, vh))
        rgb = model_rgb8(view)
        # Pad 1024-pixel windows to a square for a true 1:1 encoder input.
        if label == 'native' and max(vw, vh) <= 1024:
            rgb = cv2.copyMakeBorder(rgb, 0, 1024-vh, 0, 1024-vw, cv2.BORDER_REPLICATE)
        predictor.set_image(rgb)
        prompt = np.array([x0-l, y0-t, x1-1-l, y1-1-t], np.float32)
        for multi in (False, True):
            cancel()
            proposals, scores, _ = predictor.predict(box=prompt, multimask_output=multi)
            for mask, quality in zip(proposals, scores, strict=True):
                if not np.isfinite(quality):
                    raise ValueError('模型置信度无效')
                m = np.zeros((h, w), bool)
                m[t:t+vh, l:l+vw] = mask[:vh, :vw] > 0
                masks.append(m)
                info.append(dict(view=label, multi=multi, quality=float(quality)))
    return masks, info


def choose_box(masks, info, box):
    """Select a shape with broad box coverage and agreement on its core.

    Votes never use a filled rectangle. A separate component within the box
    may be a hand or foot. Do not silently drop it just for being detached.
    """
    if not masks or len(masks) != len(info):
        raise ValueError('没有可用候选')
    shape = masks[0].shape
    check_box(shape, box)
    l, t, r, b = box
    area = (r - l) * (b - t)
    accepted = []
    for i, (m, meta) in enumerate(zip(masks, info, strict=True)):
        if m.shape != shape or m.dtype != np.bool_:
            raise ValueError('候选尺寸不一致')
        inside = m[t:b, l:r]
        mass = np.count_nonzero(m)
        hit = np.count_nonzero(inside)
        if hit < max(8, area * .012) or hit < .55 * mass:
            continue
        support_x = np.mean(inside.sum(axis=0) >= max(1, (b-t) * .004))
        support_y = np.mean(inside.sum(axis=1) >= max(1, (r-l) * .004))
        cover = np.sqrt(support_x * support_y)
        conf = float(np.clip(meta['quality'], 0, 1))
        if not np.isfinite(conf):
            continue
        prior = .45 * conf + .36 * cover + .12 * (not meta['multi'])
        prior -= .85 * (1 - hit / mass) + .5 * max(0, hit / area - .84)
        if meta['view'] == 'global':
            prior += .05
        accepted.append((i, prior, hit))
    if not accepted:
        raise ValueError('未能在框内分离出主体，请换一帧或收紧选框')
    # Sample the original silhouettes to choose supporting candidates. Only
    # this comparison is subsampled. The vote itself is at source resolution.
    stride = max(1, max(r-l, b-t) // 240)
    stack = np.stack([masks[i][t:b:stride, l:r:stride] for i, _, _ in accepted])
    flat = stack.reshape(len(stack), -1).astype(np.float32)
    inter = flat @ flat.T
    sizes = np.diag(inter)
    agreement = inter / np.maximum(1, sizes[:, None] + sizes[None, :] - inter)
    groups = sorted({info[i]['view'] for i, _, _ in accepted})
    votes = np.mean([agreement[:, [info[i]['view'] == group for i, _, _ in accepted]].max(1)
                     for group in groups], axis=0)
    scores = np.asarray([a[1] for a in accepted]) + .25 * votes
    best = int(scores.argmax())
    leader = masks[accepted[best][0]]
    total = np.zeros(shape, np.float32)
    weights = 0.
    # Allow compatible views to recover missing extremities. A radically
    # different large region is never unioned just because it covers the box.
    for j, (i, _, _) in enumerate(accepted):
        if agreement[best, j] < .68 or scores[j] < scores[best] - .23:
            continue
        weight = np.exp(5 * (scores[j] - scores[best]))
        total += masks[i] * np.float32(weight)
        weights += weight
    if not weights:
        return leader.copy()
    prob = total / weights
    result = (prob > .44) | (leader & (prob >= .21))
    result[t:b, l:r] |= prob[t:b, l:r] > .25
    return result
