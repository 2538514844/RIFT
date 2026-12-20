"""Score a finished prediction, including unsatisfactory or empty frames.

Reference PNG filenames are zero-based offsets relative to the selected clip.
Binary images use nonblack foreground. Use --label 1 for DAVIS palette labels.
"""
import argparse
import csv
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from alpha_codec import unpack_alpha


def metrics(alpha, reference):
    # The historic benchmark uses area sampling on the original reference
    # grid. Keep this explicit, it is not a native edge annotation.
    values = alpha.astype(np.float32)/255
    pred = cv2.resize(values, reference.shape[::-1], interpolation=cv2.INTER_AREA) > .5
    overlap = np.count_nonzero(pred & reference)
    found, actual = np.count_nonzero(pred), np.count_nonzero(reference)
    union = found+actual-overlap
    return (overlap/union if union else 1., overlap/found if found else float(not actual),
            overlap/actual if actual else float(not found))


def read_prediction(root):
    request = json.loads((root/'request.json').read_text(encoding='utf-8'))
    report = json.loads((root/'report.json').read_text(encoding='utf-8'))
    records = {}
    with (root/'samples.ndjson').open(encoding='utf-8') as fp:
        for line in fp:
            n, state, score, code = json.loads(line)
            i = n-request['first']
            if i in records or (n == request['origin']) != (state == 'anchor'):
                raise ValueError('重复源帧或提示位置错误')
            records[i] = state, score, code
    if len(records) != report['count'] or set(records) != set(range(request['last']-request['first']+1)):
        raise ValueError('预测未完成，不能跳过缺失帧')
    return request, records


def score(root, folder, label=None, output=None):
    req, predictions = read_prediction(root)
    rows = []
    used = set()
    for path in sorted(folder.glob('*.png')):
        i = int(path.stem)
        if i in used or i not in predictions:
            raise ValueError('标注帧重复或超出预测区间')
        used.add(i)
        state, confidence, code = predictions[i]
        matte = unpack_alpha(code, (req['h'], req['w']))
        with Image.open(path) as im:
            if label is not None and im.mode not in ('L', 'P', 'I', 'I;16'):
                raise ValueError('类别标注需要索引或灰度 PNG')
            ref = np.asarray(im) == label if label is not None else np.asarray(im.convert('L')) > 127
        values = metrics(matte, ref)
        rows.append((i, state, confidence, *values))
    if not rows:
        raise ValueError('请提供按相对帧号命名的 PNG 标注')
    rows.sort()
    if output:
        with output.open('x', newline='', encoding='utf-8') as fp:
            writer = csv.writer(fp)
            writer.writerow(('frame', 'state', 'agreement', 'iou', 'precision', 'recall'))
            writer.writerows(rows)

    def describe(data):
        if not data:
            return None
        values = np.asarray([row[3:] for row in data])
        worst = min(data, key=lambda x: x[3])
        return dict(count=len(values), mean=values.mean(0).round(5).tolist(),
                    worstFrame=worst[0], worst=round(worst[3], 5))
    return dict(all=describe(rows), prompt=describe([r for r in rows if r[1] == 'anchor']),
                held=describe([r for r in rows if r[1] != 'anchor']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prediction', type=Path)
    parser.add_argument('reference', type=Path)
    parser.add_argument('--label', type=int)
    parser.add_argument('--csv', type=Path)
    args = parser.parse_args()
    print(json.dumps(score(args.prediction, args.reference, args.label, args.csv), ensure_ascii=False))
