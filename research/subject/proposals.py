"""One foreground click -> testable whole-object hypotheses.

The global image gives context. Every local view is cut from decoded pixels.
A 1024-pixel view feeds SAM 2.1 at exactly 1:1 when the source permits it.
"""
import cv2
import numpy as np

from probe import seeds
from rank import rank
from source_frames import model_rgb8, native_crop


def _predict(predictor, points):
    masks, scores, _ = predictor.predict(
        point_coords=np.asarray(points, np.float32), point_labels=np.ones(len(points), np.int32),
        multimask_output=True)
    if not np.isfinite(scores).all() or len(masks) != len(scores):
        raise ValueError('分割网络给出的候选无效')
    return masks > 0, scores


def _at_edge(m, l, t, w, h):
    a, b = m.shape
    return ((l > 0 and m[:, 0].any()) or (t > 0 and m[0].any()) or
            (l + b < w and m[:, -1].any()) or (t + a < h and m[-1].any()))


def generate(predictor, frame, xy, cancelled=lambda: None):
    h, w = frame.shape[:2]
    x, y = xy
    if not 0 <= x < w or not 0 <= y < h:
        raise ValueError('点击点超出原片')
    masks, quality, groups, clipped = [], [], [], []
    def add(mask, score, group, cut=False):
        masks.append(mask)
        quality.append(float(score))
        groups.append(group)
        clipped.append(bool(cut))

    # Process local views first so further queries can reuse the full embedding.
    side = min(h, w)
    windows = [('medium', round(.60 * side)), ('close', round(.32 * side))]
    if side >= 1024:
        windows.append(('native', 1024))
    else:
        windows.append(('native', side))
    for group, span in windows:
        cancelled()
        sub, (l, t) = native_crop(frame, xy, span)
        predictor.set_image(model_rgb8(sub))
        props, conf = _predict(predictor, [(x-l, y-t)])
        for m, score in zip(props, conf, strict=True):
            mapped = np.zeros((h, w), bool)
            mapped[t:t + span, l:l + span] = m
            add(mapped, score, group, _at_edge(m, l, t, w, h))
    cancelled()
    predictor.set_image(model_rgb8(frame))
    full, conf = _predict(predictor, [xy])
    for m, score in zip(full, conf, strict=True):
        add(m, score, 'full')
    # Preserve the order of the single-click reference experiment.
    masks[:] = masks[-3:] + masks[:-3]
    for items in (quality, groups, clipped):
        items[:] = items[-3:] + items[:-3]
    for _, u, v in seeds(masks, xy):
        cancelled()
        for name, points in [('reverse', [(u, v)]), ('pair', [xy, (u, v)])]:
            props, conf = _predict(predictor, points)
            for m, score in zip(props, conf, strict=True):
                add(m, score, name)
    index, scores = rank(masks, quality, groups, xy, clipped)
    if index is None:
        raise ValueError('点击点没有可靠候选，请在清晰处重新指定')
    return masks, dict(index=index, scores=scores, quality=quality, sources=groups, clipped=clipped)
