"""Offline paired measurements for completed track_cli output.

Only this scoring step reads labels. Compare the merged initial matte and
the refined matte from a single run, plus tracker/body/attachment support.
The temporal statistic is a diagnostic, never an independent ground truth.
"""
import argparse
import csv
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from alpha_codec import unpack_alpha
from matte_motion import correspondence, crop_box, different_shot, region
from score_alpha import metrics, read_prediction
from score_regions import reference_regions
from source_frames import Source


def sequence(folder):
    req, samples = read_prediction(folder)
    shape = req['h'], req['w']
    def read(name):
        with (folder/name).open(encoding='utf-8') as stream:
            return [json.loads(row) for row in stream]
    layers = read('layers.ndjson')
    tracking = {row[0]:row[1:] for row in read('tracker.ndjson')}
    if len(layers) != len(samples) or len(tracking) != len(samples):
        raise ValueError('精修基准与跟踪帧数不符')
    for i, (n, detail) in enumerate(layers):
        if n != req['first']+i or n not in tracking:
            raise ValueError('原片帧号不匹配')
        state, score, initial, alternate = tracking[n]
        if (state, score) != tuple(samples[i][:2]):
            raise ValueError('跟踪状态与输出不符')
        def decode(code):
            return unpack_alpha(code, shape)
        values = dict(tracker=decode(initial), initial=np.zeros(shape, np.uint8),
                      item=np.zeros(shape, np.uint8), final=decode(samples[i][2]))
        reconstructed = np.zeros(shape, np.uint8)
        for k, part in enumerate(detail['layers']):
            a = decode(part['base'])
            np.maximum(values['initial'], a, out=values['initial'])
            b = decode(part['auto']) if 'auto' in part else a
            np.maximum(reconstructed, b, out=reconstructed)
            if k:
                np.maximum(values['item'], b, out=values['item'])
            else:
                values['body'] = b
        if not np.array_equal(values['final'], reconstructed):
            raise ValueError(f'第 {n} 帧重组后与实际输出不一致')
        yield i, n, values


def accuracy(alpha, mask, tolerance=2):
    """IoU, precision, recall, boundary F, edge MAE, spill into far background.

    Binary references cannot tell physical translucency from matte error.
    Report alpha error separately, on a narrow band on both sides.
    """
    j, p, r = metrics(alpha, mask)
    pred = cv2.resize(alpha, mask.shape[::-1], interpolation=cv2.INTER_AREA)
    visible = pred >= 128
    def border(m):
        return m & ~cv2.erode(m.view(np.uint8), np.ones((3, 3), np.uint8)).view(bool)
    test, truth = border(visible), border(mask)
    k = 2*tolerance+1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k,k))
    def distance_ok(m):
        return cv2.dilate(m.view(np.uint8), kernel).view(bool)
    band = distance_ok(truth)
    bp = np.count_nonzero(test & band)/max(1, np.count_nonzero(test))
    br = np.count_nonzero(truth & distance_ok(test))/max(1, np.count_nonzero(truth))
    edge = 2*bp*br/(bp+br) if bp+br else float(not (test.any() or truth.any()))
    mae = np.mean(np.abs(pred[band].astype(np.float32)/255-mask[band])) if band.any() else 0.
    far = visible & ~(band | mask)
    return dict(iou=float(j), precision=float(p), recall=float(r), boundary=float(edge), edgeMAE=float(mae),
                farBackground=int(far.sum()), omitted=int((mask & ~visible).sum()))


def alpha_error(masks, reference, radius=15):
    """Compare coverage to a native continuous alpha, using *fixed* subsets.

    The error over all genuinely mixed pixels includes hair far outside the
    predicted silhouette. Report the near-boundary subset separately so
    missing a distant part cannot count as improving the local edge fit.
    """
    initial = masks['initial']
    if reference.shape != initial.shape or reference.dtype != np.uint8:
        raise ValueError('需要与原片等大的 8 位透明度参考')
    inside = (initial >= 128).view(np.uint8)
    near = (cv2.distanceTransform(inside, cv2.DIST_L2, 5) <= radius) & (
        cv2.distanceTransform(1-inside, cv2.DIST_L2, 5) <= radius)
    mixed = (reference >= 13) & (reference <= 242)
    tests = {'band': near, 'mixed': mixed, 'nearMixed': mixed & near}
    row = {k+'Pixels': int(m.sum()) for k,m in tests.items()}
    for key in ('initial', 'final'):
        e = cv2.absdiff(masks[key], reference)
        row[key+'_alphaMAE'] = float(e.mean()/255)
        for label, region_mask in tests.items():
            row[key+'_'+label+'MAE'] = float(e[region_mask].mean()/255) if region_mask.any() else None
    return row


def stability(image, previous_image, masks, previous):
    """Check both versions on the same motion field and same uncertain band.

    Consecutive frames, no temporal interpolation. Paired MAE after warping
    is reported only for reliable, mutually visible pixels.
    """
    if previous is None or different_shot(image, previous_image):
        return None
    keys = ['initial','final']
    if any(not v['initial'].any() for v in (masks, previous)):
        return None
    bounds = crop_box(np.maximum(masks['initial'], previous['initial']), 40)
    sl = region(bounds)
    flow = correspondence(image[sl], previous_image[sl])
    if flow is None:
        return None
    support = flow.confidence > .64
    k = np.ones((7, 7), np.uint8)
    union = np.zeros_like(support)
    errors = {}
    for key in keys:
        a, b = masks[key][sl], flow.warp(previous[key][sl])
        errors[key] = cv2.absdiff(a, b)
        if key == 'initial':
            for mask in (a,b):
                union |= cv2.morphologyEx((mask >= 128).view(np.uint8), cv2.MORPH_GRADIENT, k) > 0
    selected = union & support
    if selected.sum() < 16:
        return None
    return {key:float(err[selected].mean()/255) for key, err in errors.items()}


def coverage(folder, reference):
    req = json.loads((folder/'request.json').read_bytes())
    indices = {}
    for i, key, mask in reference_regions(reference, (req['h'],req['w'])):
        indices.setdefault(i, {})[key] = np.flatnonzero(mask)
    results = []
    for i, _, masks in sequence(folder):
        for label, points in indices.pop(i, {}).items():
            row = dict(frame=i, label=label, size=len(points))
            for name, mask in masks.items():
                alpha = mask.ravel()[points]
                row[name] = round(float((alpha >= 128).mean()), 5)
                row[name+'Opacity'] = round(float(alpha.mean()/255), 5)
            results.append(row)
    if indices:
        raise ValueError('诊断帧超出分析范围')
    return results


def evaluate(folder, source=None, ref=None, label=None, continuous=False, items=()):
    rows = []
    previous, last = None, None
    for i, n, masks in sequence(folder):
        row = dict(frame=i, changed=int(np.count_nonzero(masks['initial'] != masks['final'])),
                   attached=int(np.count_nonzero(masks['item'] >= 128)),
                   mixed=int(np.count_nonzero((masks['final'] > 0) & (masks['final'] < 255))))
        if ref is not None:
            path = ref/f'{i:05d}.png' if ref.is_dir() else ref
            with Image.open(path) as image:
                if label is not None and image.mode not in ('L','P','I','I;16'):
                    raise ValueError('需要原始索引图')
                pixels = np.asarray(image if label is not None else image.convert('L'))
            if items:
                row.update(instances(masks, pixels, label or 1, items))
            else:
                truth = pixels == label if label is not None else pixels >= 128
                for k, a in masks.items():
                    if k != 'item':
                        row.update({k+'_'+name:v for name,v in accuracy(a, truth).items()})
                if continuous:
                    row.update(alpha_error(masks, pixels))
        if source is not None:
            now = source[n]
            changes = stability(now, last, masks, previous)
            for k in ('initial','final'):
                row[k+'_motionMAE'] = changes[k] if changes else None
            previous, last = masks, now
        rows.append(row)
    return rows


def save(rows, path):
    with path.open('x', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def summarize(rows):
    result = dict(count=len(rows))
    for k in rows[0]:
        if k == 'frame':
            continue
        values = [r[k] for r in rows if r[k] is not None]
        if k.endswith('motionMAE'):
            result['motionPairs'] = len(values)
        if values:
            result[k] = round(float(np.mean(values)), 6)
    return result


def instances(masks, ids, owner, items):
    """DAVIS instance labels: measure the carried object in its own right.

    Void pixels are ignored. Test the published composite as well as the
    editable layers. Empty observations affect precision, never recall.
    """
    if (owner in items or not items or len(set(items)) != len(items)
            or any(i < 1 or i >= 255 for i in [owner,*items]) or ids.shape != masks['initial'].shape):
        raise ValueError('主体与附属物需要原片大小的不同实例标注')
    body = ids == owner
    parts = {k:ids == k for k in items}
    part = np.logical_or.reduce(list(parts.values()))
    full = body | part
    row = dict(visible=int(part.sum()))
    for k,target in parts.items():
        row['object'+str(k)+'Pixels'] = int(target.sum())
    for key, alpha in masks.items():
        plane = np.where(ids == 255, np.uint8(0), alpha)
        mask = plane >= 128
        hit = int((mask & part).sum())
        row[key+'_hit'] = hit
        row[key+'_itemRecall'] = hit/row['visible'] if row['visible'] else None
        row[key+'_bodyRecall'] = float(mask[body].mean()) if body.any() else None
        row[key+'_false'] = int((mask & ~full).sum())
        target = part if key == 'item' else body if key == 'body' else full
        row.update({key+'_'+name:v for name,v in accuracy(plane, target).items()})
        for k,m in parts.items():
            row[key+'_object'+str(k)] = float(mask[m].mean()) if m.any() else None
    row['separate'] = int(row['item_hit'] > 0)
    return row


def object_metrics(folder, reference, owner=1, item=2):
    return evaluate(folder, ref=reference, label=owner, items=[item])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prediction', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--images', choices=['.png','.jpg'], default='.jpg')
    parser.add_argument('--reference', type=Path)
    parser.add_argument('--regions', type=Path)
    parser.add_argument('--label', type=int)
    parser.add_argument('--item', type=int, action='append', default=[])
    parser.add_argument('--alpha-reference', action='store_true')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    if (args.item or args.alpha_reference or args.label is not None) and not args.reference:
        parser.error('请提供 --reference')
    if args.alpha_reference and (args.item or args.label is not None):
        parser.error('连续透明度与实例编号请分开复测')
    if args.item and args.label is None:
        args.label = 1
    if args.regions:
        result = coverage(args.prediction, args.regions)
        print(json.dumps(result))
    elif args.source:
        with Source(args.source, image_ext=args.images) as src:
            result = evaluate(args.prediction, src, args.reference, args.label, args.alpha_reference, args.item)
    else:
        result = evaluate(args.prediction, None, args.reference, args.label, args.alpha_reference, args.item)
    save(result, args.output)
    if not args.regions:
        print(json.dumps(summarize(result)))
