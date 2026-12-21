"""Audit two finished runs. No segmentation or reference data enter inference."""
import argparse
import csv
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from alpha_codec import unpack_alpha
from matte_motion import correspondence, crop_box, different_shot, region
from score_refine import accuracy, sequence
from source_frames import Source


def pair_error(frame, previous, masks, last):
    """Use one field and support for both predictions, including empty mattes."""
    if different_shot(frame, previous):
        return {}
    union = np.maximum.reduce([*masks, *last])
    if not union.any():
        return {}
    sl = region(crop_box(union, 24))
    flow = correspondence(frame[sl], previous[sl])
    if flow is None:
        return {}
    band = cv2.morphologyEx((union[sl] >= 128).view(np.uint8),
                            cv2.MORPH_GRADIENT, np.ones((7, 7), np.uint8))
    valid = (band > 0) & (flow.confidence > .53)
    if valid.sum() < 18:
        return {}
    return {name: float(cv2.absdiff(a[sl], flow.warp(b[sl]))[valid].mean()/255)
            for name, a, b in zip(('warpOld', 'warpNew'), masks, last, strict=True)}


def stage_masks(after, detail, old):
    shape = after['final'].shape
    scene = np.zeros(shape, np.uint8)
    for layer in detail['layers']:
        value = unpack_alpha(layer.get('scene', layer['base']), shape)
        np.maximum(scene, value, out=scene)
    return dict(tracker=after['tracker'], base=after['initial'], scene=scene,
                auto=after['final'], item=after['item'], old=old['final'], oldItem=old['item'])


def evaluate(before, after, src, regions, labels=None):
    req = json.loads((before/'request.json').read_bytes())
    if req != json.loads((after/'request.json').read_bytes()):
        raise ValueError('两版原片或提示不同')
    prev = None
    with (after/'layers.ndjson').open(encoding='utf-8') as layers:
        for left, right, raw in zip(sequence(before), sequence(after), layers, strict=True):
            i, n, old = left
            j, m, new = right
            at, detail = json.loads(raw)
            if i != j or n != m or n != at:
                raise ValueError('两版帧号不同')
            image = src[n]
            masks = stage_masks(new, detail, old)
            row = dict(i=i, frame=n, sameTracker=int(np.array_equal(new['tracker'], old['tracker'])),
                       sameBase=int(np.array_equal(new['initial'], old['initial'])),
                       sameItem=int(np.array_equal(new['item'], old['item'])))
            binary = {k: v >= 128 for k, v in masks.items()}
            row.update({name: int(mask.sum()) for name, mask in binary.items()})
            for a, b in [('tracker','base'), ('base','scene'), ('scene','auto'), ('old','auto')]:
                row[a+'Add'] = int((binary[b] & ~binary[a]).sum())
                row[a+'Cut'] = int((binary[a] & ~binary[b]).sum())
            for key, polygons in regions.get(str(i), {}).items():
                area = np.zeros(image.shape[:2], np.uint8)
                for poly in polygons:
                    cv2.fillPoly(area, [np.int32(poly)], 1)
                pos = np.nonzero(area)
                if not pos[0].size:
                    raise ValueError('空标记')
                for name, mask in binary.items():
                    row[key+'_'+name] = float(mask[pos].mean())
            if labels:
                with Image.open(labels/f'{n:05d}.png') as label:
                    truth = np.array(label) > 0
                for name in ('old', 'tracker', 'base', 'scene', 'auto'):
                    row.update({k+'_'+name: v for k, v in accuracy(masks[name], truth).items()})
            pair = (masks['old'], masks['auto'])
            if prev is not None:
                row.update(pair_error(image, prev[0], pair, prev[1]))
            prev = image, pair
            yield row


def save(rows, dest):
    rows = list(rows)
    with dest.open('x', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, sorted(set().union(*(row.keys() for row in rows))))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ('before', 'after', 'source', 'output'):
        parser.add_argument(field, type=Path)
    parser.add_argument('--regions', type=Path)
    parser.add_argument('--labels', type=Path)
    parser.add_argument('--images', choices=['.jpg', '.png'], default='.png')
    args = parser.parse_args()
    cv2.setNumThreads(1)
    marks = json.loads(args.regions.read_bytes())['frames'] if args.regions else {}
    with Source(args.source, image_ext=args.images) as source:
        save(evaluate(args.before, args.after, source, marks, args.labels), args.output)
