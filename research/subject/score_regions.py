"""Diagnostic coverage of hand-drawn regions. This module is never used by prediction."""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from alpha_codec import unpack_alpha
from score_alpha import read_prediction


def reference_regions(path, shape):
    spec = json.loads(path.read_text(encoding='utf-8'))
    if spec['version'] != 1 or (spec['height'], spec['width']) != shape:
        raise ValueError('校验区域与原片的尺寸或版本不符')
    for key, regions in spec['frames'].items():
        for name, polygons in regions.items():
            mask = np.zeros(shape, np.uint8)
            for contour in polygons:
                coords = np.asarray(contour)
                if (coords.ndim != 2 or coords.shape[1] != 2 or len(coords) < 3
                        or coords.dtype.kind not in 'iu' or (coords < 0).any()
                        or (coords >= shape[::-1]).any()):
                    raise ValueError('诊断多边形的顶点不合法')
                cv2.fillPoly(mask, [coords.astype(np.int32)], 1)
            if not mask.any():
                raise ValueError('诊断区域为空')
            yield int(key), name, mask.view(bool)


def score(prediction, reference):
    """Do not count unmarked pixels as background; annotations are partial."""
    req, samples = read_prediction(prediction)
    shape = req['h'], req['w']
    rows = []
    previous = None
    for n, label, region in reference_regions(reference, shape):
        if n not in samples:
            raise ValueError('校验帧超出分析区间')
        if n != previous:
            alpha = unpack_alpha(samples[n][2], shape)
            previous = n
        a = alpha[region]
        rows.append(dict(frame=n, state=samples[n][0], label=label, area=len(a),
                         selected=int((a >= 128).sum()), coverage=round(float((a >= 128).mean()), 5),
                         opacity=round(float(a.mean()/255), 5)))
    return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prediction', type=Path)
    parser.add_argument('reference', type=Path)
    args = parser.parse_args()
    print(json.dumps(score(args.prediction, args.reference), ensure_ascii=False, indent=2))
