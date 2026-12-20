"""Collect SAM 2.1 masks, then re-probe candidate interiors. Keep reference masks out of inference."""
import argparse
import json
import time
from pathlib import Path

import cv2
import numpy as np
import torch

from probe import cutout, probe


def predict(predictor, row, image, dest, scales):
    key, x, y = row['id'], row['x'], row['y']
    h, w = image.shape[:2]
    record = dict(id=key, x=x, y=y, scales=[], scores=[])
    for factor in scales:
        l, t, r, b = 0, 0, w, h
        if factor:
            side = round(min(h, w) * factor)
            l = max(0, min(w - side, round(x - side / 2)))
            t = max(0, min(h - side, round(y - side / 2)))
            r, b = l + side, t + side
            predictor.set_image(image[t:b, l:r].copy())
        proposals, qualities, _ = predictor.predict(
            point_coords=np.array([[x - l, y - t]], np.float32),
            point_labels=np.ones(1, np.int32), multimask_output=True)
        record['scales'].append(dict(scale=factor, box_xyxy=[l, t, r, b]))
        for mask, quality in zip(proposals, qualities, strict=True):
            if not np.isfinite(quality):
                raise ValueError('Non-finite SAM score')
            full = np.zeros((h, w), np.uint8)
            full[t:b, l:r] = (mask > 0).astype(np.uint8) * 255
            if not cv2.imwrite(str(dest / f"{key}_{len(record['scores'])}.png"), full):
                raise OSError('Could not write proposal')
            record['scores'].append(float(quality))
    (dest / f'{key}.json').write_text(json.dumps(record), encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', choices=['base', 'large'])
    parser.add_argument('weights', type=Path)
    parser.add_argument('--inputs', type=Path, default=Path('inputs.json'))
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--cutouts', action='store_true', help='Save selected binary-alpha PNGs')
    parser.add_argument('--device', choices=['cpu', 'cuda'], default='cpu')
    parser.add_argument('--threads', type=int, default=3)
    args = parser.parse_args()
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    from rank import select
    cv2.setNumThreads(1)
    torch.set_num_threads(args.threads)
    rows = json.loads(args.inputs.read_text(encoding='utf-8-sig'))
    if len({r['id'] for r in rows}) != len(rows):
        raise ValueError('Duplicate click IDs')
    for row in rows:
        if not row['id'] or not all(c.isalnum() or c in '_-' for c in row['id']):
            raise ValueError('Invalid click ID')
    base = args.out / args.model
    crops = args.out / (args.model + '-crops')
    probes = args.out / (args.model + '-probe')
    for directory in (base, crops, probes):
        directory.mkdir(parents=True, exist_ok=True)
    suffix = 'b+' if args.model == 'base' else 'l'
    start = time.perf_counter()
    net = build_sam2(f'configs/sam2.1/sam2.1_hiera_{suffix}.yaml',
                     str(args.weights), device=args.device)
    full, local = SAM2ImagePredictor(net), SAM2ImagePredictor(net)
    if args.device == 'cuda':
        torch.cuda.synchronize()
    print('load_s', round(time.perf_counter() - start, 3), flush=True)
    prev = None
    img = None
    with torch.inference_mode():
        for row in rows:
            start = time.perf_counter()
            reuse = img is not None and row['image'] == prev
            if not reuse:
                source = cv2.imread(row['image'])
                if source is None:
                    raise ValueError(f"Cannot open source image for {row['id']}")
                img = cv2.cvtColor(source, cv2.COLOR_BGR2RGB)
                full.set_image(img)
                prev = row['image']
            h, w = img.shape[:2]
            if not (0 <= row['x'] < w and 0 <= row['y'] < h):
                raise ValueError('Click outside source frame')
            predict(full, row, img, base, [None])
            predict(local, row, img, crops, [.60, .32])
            count = probe(full, row, base, crops, probes)
            masks, index, _ = select(args.out, args.model, row)
            if args.cutouts:
                layer = cutout(source, None if index is None else masks[index])
                if not cv2.imwrite(str(base / f"{row['id']}_cutout.png"), layer):
                    raise OSError('Could not write cutout')
            if args.device == 'cuda':
                torch.cuda.synchronize()
            print(json.dumps(dict(id=row['id'], shared_image=reuse, points=count,
                                  selected=index, seconds=round(time.perf_counter() - start, 3))),
                  flush=True)
            del masks
    if args.device == 'cuda':
        print('peak_allocated_MiB', round(torch.cuda.max_memory_allocated() / 2**20, 2))


if __name__ == '__main__':
    main()
