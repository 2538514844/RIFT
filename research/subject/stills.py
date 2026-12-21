"""Re-run the static single-drag test on local originals. No downloads."""
import argparse
import csv
import gc
import hashlib
import json
from pathlib import Path
import tempfile

import cv2
import numpy as np
from PIL import Image

from alpha_codec import unpack_alpha
from score_alpha import metrics, read_prediction
from source_frames import Source, with_alpha, write_png
from track_cli import run

HERE = Path(__file__).resolve().parent


def cases(ids):
    with (HERE/'stills.csv').open(encoding='utf-8', newline='') as fp:
        rows = list(csv.DictReader(fp))
    known = {row['id'] for row in rows}
    if len(known) != len(rows) or set(ids)-known:
        raise ValueError('清单编号重复或指定编号不存在')
    return [row for row in rows if not ids or row['id'] in ids]


def paths(args, row):
    name = Path(row['path'])
    kind, *parts = name.parts
    if kind == 'imgs':
        return args.anime/name, args.anime/'masks'/name.name
    if kind == 'photos':
        return args.photos.joinpath(*parts), None
    if kind == 'davis':
        path = args.davis.joinpath(*parts)
        return path, path.with_suffix('.png')
    raise ValueError('未知来源')


def predict(args, row):
    source, _ = paths(args, row)
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != row['sha256']:
        raise ValueError(f'{source} 与测试清单中的原图不一致')
    box = [int(row[name]) for name in ('left', 'top', 'right', 'bottom')]
    output = args.output/row['id']
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        (folder/source.name).write_bytes(data)
        run(argparse.Namespace(source=folder, images=source.suffix, rate=30, first=0, count=1,
                               origin=0, box=box, models=args.models, output=output))
        req, records = read_prediction(output)
        with Source(folder, image_ext=source.suffix) as src:
            alpha = unpack_alpha(records[0][2], (src.h, src.w))
            if req['box'] != box or not alpha.any():
                raise ValueError(f"{row['id']} 输出无效")
            rgba = with_alpha(src[0], alpha)
            write_png(output/'cutout.png', rgba)
            saved = np.frombuffer((output/'cutout.png').read_bytes(), np.uint8)
            if not np.array_equal(cv2.imdecode(saved, cv2.IMREAD_UNCHANGED), rgba):
                raise ValueError('透明 PNG 颜色或透明度不一致')


def scores(args, row):
    _, label = paths(args, row)
    folder = args.output/row['id']
    report = json.loads((folder/'report.json').read_text(encoding='utf-8'))
    req, records = read_prediction(folder)
    alpha = unpack_alpha(records[0][2], (req['h'], req['w']))
    values = ('', '', '')
    if label is not None:
        if row['label'] == 'gray':
            raw = np.frombuffer(label.read_bytes(), np.uint8)
            ref = cv2.imdecode(raw, cv2.IMREAD_GRAYSCALE)
            if ref is None:
                raise ValueError(f'参考图读取失败 {label}')
            mask = ref >= 128
        else:
            with Image.open(label) as im:
                if im.mode not in ('L', 'P'):
                    raise ValueError('DAVIS 需要原始索引图')
                mask = np.asarray(im) == int(row['label'])
        if mask.shape != alpha.shape or not mask.any():
            raise ValueError(f'参考轮廓尺寸不符或为空 {label}')
        values = metrics(alpha, mask)
    return (row['id'], req['w'], req['h'], report['seconds'], *values)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    for name in ['anime', 'photos', 'davis']:
        parser.add_argument('--'+name, type=Path, default=Path(name))
    parser.add_argument('--models', type=Path, default=HERE.parents[1]/'desktop/runtime/models')
    parser.add_argument('--ids', nargs='+', default=[])
    args = parser.parse_args()
    rows = cases(args.ids)
    args.output.mkdir(parents=True, exist_ok=False)
    for row in rows:
        print(row['id'], flush=True)
        predict(args, row)
        gc.collect()
    # Do not open any reference before the last prediction is complete.
    results = [scores(args, row) for row in rows]
    with (args.output/'scores.csv').open('x', encoding='utf-8', newline='') as fp:
        writer = csv.writer(fp)
        writer.writerow(['id', 'width', 'height', 'seconds', 'iou', 'precision', 'recall'])
        writer.writerows(results)
    print(f'完成 {len(rows)} 张。结果保存在 {args.output}', flush=True)


if __name__ == '__main__':
    main()
