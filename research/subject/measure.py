"""Compare single clicks against separate, human-drawn visible-object masks."""
import argparse
import csv
import json
from pathlib import Path

import cv2
import numpy as np

from probe import read_predictions
from rank import select


def ratio(a, b):
    return float(np.count_nonzero(a) / max(np.count_nonzero(b), 1))


def grid(mask, ref):
    h, w = ref.shape
    return cv2.resize(mask.view(np.uint8), (w, h), interpolation=cv2.INTER_LINEAR) > 0


def iou(pred, ref):
    return ratio(pred & ref, pred | ref)


def patch_region(mask, radius=9, alternative=None, matched=False):
    """Choose 4x4 patches without labels. For a matched control spend the
    same number of patches on the boundary alone, nearest first.
    """
    h, w = mask.shape
    side = 2 * radius + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (side, side))
    band = cv2.morphologyEx(mask.view(np.uint8), cv2.MORPH_GRADIENT, kernel)
    if alternative is not None:
        # Candidate disagreement is available without a clean background.
        # It is a proxy for uncertainty, not the paper's learned error map.
        band |= mask ^ alternative
    padded = np.pad(band, ((0, -h % 4), (0, -w % 4)))
    blocks = padded.reshape(padded.shape[0] // 4, 4, -1, 4).any(axis=(1, 3))
    if matched:
        edge = cv2.morphologyEx(mask.view(np.uint8), cv2.MORPH_GRADIENT,
                                np.ones((3, 3), np.uint8))
        distance = cv2.distanceTransform(1 - edge, cv2.DIST_L2, 5)
        distance = np.pad(distance, ((0, -h % 4), (0, -w % 4)), constant_values=np.inf)
        nearest = distance.reshape(blocks.shape[0], 4, -1, 4).min(axis=(1, 3))
        indices = np.argsort(nearest, axis=None, kind='stable')[:blocks.sum()]
        blocks.fill(False)
        blocks.flat[indices] = True
    return blocks.repeat(4, axis=0).repeat(4, axis=1)[:h, :w]


def patch_budget(mask, ref, radius=9, alternative=None, matched=False):
    """Diagnostic upper bound, not an actual matting network."""
    region = patch_region(mask, radius, alternative, matched)
    errors = grid(mask, ref) ^ ref
    targeted = grid(region, ref)
    return float(region.mean()), ratio(errors & targeted, errors), iou(
        np.where(targeted, ref, grid(mask, ref)), ref)


def evaluate(root, model, item, ref):
    key = item['id']
    full, meta = read_predictions(root / model, key)
    if any(meta[k] != item[k] for k in ('id', 'x', 'y')):
        raise ValueError(f'Click mismatch for {key}')
    has_probes = (root / (model + '-probe') / f'{key}.json').exists()
    if has_probes:
        masks, picked, _ = select(root, model, item)
    else:
        masks, picked = full, None
    if len(set(m.shape for m in masks)) != 1 or not ref.any():
        raise ValueError('Mismatched sizes or missing foreground annotation')
    # Human labels are never inputs to rank() or the model. Only the oracle
    # columns below use them to choose the best available candidate.
    scores = [iou(grid(mask, ref), ref) for mask in masks]
    default = int(np.argmax(meta['scores']))
    largest = int(np.argmax([m.sum() for m in full]))
    result = dict(id=key, model=model, default=scores[default], largest=scores[largest],
                  full_oracle=max(scores[:len(full)]), default_index=default)
    if 'instance_index' in meta:
        result['instance'] = scores[meta['instance_index']]
    if has_probes:
        result.update(crop_oracle=max(scores[:9]), all_oracle=max(scores),
                      selected_index=picked, selected=scores[picked] if picked is not None else 0)
        if picked is not None:
            frac, covered, ceiling = patch_budget(
                masks[picked], ref, alternative=masks[default])
            result.update(disagreement_area=frac, disagreement_errors_covered=covered,
                          disagreement_ceiling=ceiling)
            frac, covered, ceiling = patch_budget(
                masks[picked], ref, alternative=masks[default], matched=True)
            result.update(matched_area=frac, matched_errors_covered=covered,
                          matched_ceiling=ceiling)
    for label, idx in [('default', default), ('selected', picked)]:
        if idx is None:
            continue
        pred = grid(masks[idx], ref)
        result[label + '_precision'] = ratio(pred & ref, pred)
        result[label + '_recall'] = ratio(pred & ref, ref)
        frac, covered, ceiling = patch_budget(masks[idx], ref)
        result[label + '_area'] = frac
        result[label + '_errors_covered'] = covered
        result[label + '_ceiling'] = ceiling
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('models', nargs='+')
    parser.add_argument('--inputs', type=Path, default=Path('inputs.json'))
    parser.add_argument('--out', type=Path, default=Path('out'))
    parser.add_argument('--labels', type=Path, default=Path('labels'))
    parser.add_argument('--csv', type=Path, default=Path('scores.csv'))
    args = parser.parse_args()
    cv2.setNumThreads(1)
    items = json.loads(args.inputs.read_text(encoding='utf-8-sig'))
    rows = []
    for model in args.models:
        for item in items:
            ref = cv2.imread(str(args.labels / (item['id'] + '.png')), cv2.IMREAD_GRAYSCALE)
            if ref is None:
                raise ValueError(f"Missing label: {item['id']}")
            rows.append(evaluate(args.out, model, item, ref > 127))
    with args.csv.open('w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == '__main__':
    main()
