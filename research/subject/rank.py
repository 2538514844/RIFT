"""Experimental parent-object selection for a single user click. No reference labels."""
from pathlib import Path
import cv2
import numpy as np

from probe import read_predictions


def rank(masks, quality, groups, point, clipped):
    """Return scores and diagnostic data for full, crop, reverse and paired masks."""
    if len(masks) != len(quality) or len(masks) != len(groups) or len(masks) != len(clipped):
        raise ValueError('Mismatched proposals')
    x, y = point
    h, w = masks[0].shape
    if not (0 <= x < w and 0 <= y < h):
        raise ValueError('Click outside image')
    area = np.array([np.count_nonzero(m) for m in masks])
    eligible = np.array([m[y, x] for m in masks], bool) & (area > 0)
    if not eligible.any():
        return None, []
    # Only scan the nonzero bounding rectangles. Full-size input can be large.
    bounds = [cv2.boundingRect(m.view(np.uint8)) for m in masks]
    inter = np.diag(area)
    for i, (l, t, a, b) in enumerate(bounds):
        for j in range(i):
            u, v, c, d = bounds[j]
            r, s = min(l + a, u + c), min(t + b, v + d)
            left, top = max(l, u), max(t, v)
            if r > left and s > top:
                sl = np.s_[top:s, left:r]
                inter[i, j] = inter[j, i] = np.count_nonzero(masks[i][sl] & masks[j][sl])
    iou = inter / np.maximum(1, area[:, None] + area - inter)
    # Each source gets just one vote regardless of its proposal count. A mask
    # found from a different interior point may miss the original click by a
    # few pixels. It can corroborate an object but may never be returned alone.
    def agreement(source):
        columns = np.flatnonzero(np.asarray(groups) == source)
        return iou[:, columns].max(axis=1, initial=0)
    views = np.stack([agreement(g) for g in ('full', 'medium', 'close')])
    reverse, pair = agreement('reverse'), agreement('pair')
    reliable = eligible & ~np.array(clipped, bool) & (views.max(0) >= .55)
    reliable &= (reverse >= .62) & (pair >= .62)
    contains = inter / np.maximum(1, area[:, None])
    parent = (area[None, :] > 1.35 * area[:, None]) & (contains >= .7)
    part = (parent & reliable[None, :]).any(axis=1)
    scores = (.25 * views.mean(0) + .30 * reverse + .25 * pair
              + .20 * np.clip(quality, 0, 1) - .28 * part - .25 * np.array(clipped, bool))
    scores[~eligible] = -np.inf
    return int(np.argmax(scores)), scores.tolist()


def select(root: Path, model: str, row):
    key = row['id']
    full, a = read_predictions(root / model, key)
    crops, b = read_predictions(root / (model + '-crops'), key)
    extra, c = read_predictions(root / (model + '-probe'), key)
    for meta in (a, b, c):
        if any(meta[k] != row[k] for k in ('id', 'x', 'y')):
            raise ValueError('Inconsistent click metadata')
    flags = [False] * len(full)
    groups = ['full'] * len(full)
    for i, m in enumerate(crops):
        l, t, r, s = b['scales'][i // 3]['box_xyxy']
        h, w = m.shape
        # Do not penalize the actual frame boundary.
        flags.append(any((l > 0 and m[:, l].any(), t > 0 and m[t].any(),
                          r < w and m[:, r - 1].any(), s < h and m[s - 1].any())))
        groups.append('medium' if i < 3 else 'close')
    for g in c['groups']:
        groups.extend([g['mode']] * 3)
    flags.extend([False] * len(extra))
    masks = full + crops + extra
    idx, scores = rank(masks, a['scores'] + b['scores'] + c['scores'], groups,
                       (row['x'], row['y']), flags)
    return masks, idx, scores
