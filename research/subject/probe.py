"""One-click research. Only reads per-click masks and the original frame, never annotations."""
import json

import cv2
import numpy as np


def cutout(image, mask):
    """Keep the original BGR pixels under a binary alpha, or an empty result."""
    layer = np.zeros((*image.shape[:2], 4), dtype=np.uint8)
    if mask is not None:
        if mask.shape != image.shape[:2] or mask.dtype != np.bool_:
            raise ValueError('Expected a binary source-size mask')
        layer[mask, :3] = image[mask]
        layer[mask, 3] = 255
    return layer


def read_predictions(folder, key):
    meta = json.loads((folder / f'{key}.json').read_text(encoding='utf-8-sig'))
    masks = []
    for i, score in enumerate(meta['scores']):
        a = cv2.imread(str(folder / f'{key}_{i}.png'), cv2.IMREAD_GRAYSCALE)
        if a is None or not np.isfinite(score):
            raise ValueError(f'Bad prediction {key}/{i}')
        masks.append(a > 127)
    return masks, meta


def seeds(masks, point, limit=4):
    """Probe the interior of distinct proposals, giving possible parent objects priority."""
    x, y = point
    chosen = []
    areas = [np.count_nonzero(m) for m in masks]
    for i in np.argsort(-np.array(areas), kind='stable'):
        m = masks[i]
        h, w = m.shape
        if not m[y, x] or areas[i] < 16 or areas[i] > h * w * .85:
            continue
        if any(np.count_nonzero(m & masks[j]) > .8 * np.count_nonzero(m | masks[j])
               for j, _, _ in chosen):
            continue
        # The inradius is a scale estimate. Prefer points beyond the immediate
        # click neighbourhood, without forcing a probe onto a thin edge.
        l, t, width, height = cv2.boundingRect(m.view(np.uint8))
        roi = np.pad(m[t:t + height, l:l + width].view(np.uint8), 1)
        dist = cv2.distanceTransform(roi, cv2.DIST_L2, 5)[1:-1, 1:-1]
        radius = float(dist.max())
        yy, xx = np.ogrid[t:t + height, l:l + width]
        value = dist * np.minimum(1, np.hypot(xx - x, yy - y) / max(1, 2 * radius))
        dy, dx = np.unravel_index(value.argmax(), value.shape)
        u, v = l + int(dx), t + int(dy)
        if any(np.hypot(u - a, v - b) < max(3, .5 * radius)
               for _, a, b in chosen):
            continue
        chosen.append((int(i), u, v))
        if len(chosen) == limit:
            break
    return chosen


def probe(predictor, row, original, crops, dest):
    key, x, y = row['id'], row['x'], row['y']
    masks = read_predictions(original, key)[0] + read_predictions(crops, key)[0]
    points = seeds(masks, (x, y))
    scores, groups = [], []
    for seed, u, v in points:
        # Distinguish an independent second opinion from a two-point prompt.
        for mode, coords in [('reverse', [[u, v]]), ('pair', [[x, y], [u, v]])]:
            proposals, quality, _ = predictor.predict(
                point_coords=np.array(coords, np.float32),
                point_labels=np.ones(len(coords), np.int32), multimask_output=True)
            groups.append(dict(seed=seed, mode=mode, point=[u, v], offset=len(scores)))
            for mask, score in zip(proposals, quality, strict=True):
                if mask.shape != masks[0].shape or not np.isfinite(score):
                    raise ValueError('Mismatched or non-finite prediction')
                if not cv2.imwrite(str(dest / f'{key}_{len(scores)}.png'),
                                   (mask > 0).astype(np.uint8) * 255):
                    raise OSError('Could not write proposal')
                scores.append(float(score))
    meta = dict(id=key, x=x, y=y, scores=scores, groups=groups)
    (dest / f'{key}.json').write_text(json.dumps(meta), encoding='utf-8')
    return len(points)
