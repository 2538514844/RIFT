"""Measure the editor's fixed-size floating title over a blank sky in the decoded MP4."""
import argparse
import csv
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from verify_editor import Source, ink, measure, norm, read, require, samples as read_samples, title_matrix
from verify_holdout import START, END, REF, SPOT, fiducial, tower_marks


def verify(source, prefix, review=False):
    def file(suffix):
        return prefix.parent/(prefix.name+suffix)

    data = read(file('-poses.json'))
    samples = data['poses']
    require(data['mode'] == 'pin' and len(samples) == END-START and not data['manual'], '需要完整的悬空样片')
    ref = REF-START
    require(samples[ref]['position'] == SPOT, '点击位置与成片不符')
    centers, actual, marks, stats = [], [], [], []
    print('360p review' if review else '1080p movie', prefix.name)
    with Source(source) as clip, read_samples(file, review) as film:
        require((film.count, film.w, film.h, film.fps) == (END-START, 1920, 1080, 30), '天空成片参数不符')
        tower, scores = tower_marks(clip)
        template = ink(film[ref], title_matrix(samples[ref], data['bounds']))
        points = cv2.goodFeaturesToTrack(template, 24, .06, 18, blockSize=7)[:, 0].copy()
        zero = np.zeros((film.h, film.w), np.uint8)
        for i, p in enumerate(samples):
            require(p['frame'] == 168+i and not p['hold'], '天空样片存在缺帧或保持')
            matrix = title_matrix(p, data['bounds'])
            frame = film[i]
            orig, measured = measure(ink(frame, matrix), template, matrix, zero, points)
            good = np.isfinite(measured).all(axis=1)
            require(good.sum() >= 12, '可读字角不足')
            centers.append(p['position'])
            actual.append(np.median((measured-orig)[good], axis=0)+p['position'])
            marks.append(fiducial(clip[START+i]))
            preview = file(f'-preview-{i}.png')
            if not review and preview.is_file():
                saved = cv2.imdecode(np.frombuffer(preview.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
                x, y = np.rint(centers[-1]).astype(int)
                stats.append(cv2.absdiff(frame, saved)[y-60:y+60, x-120:x+120].mean())
    centers, actual, marks = map(np.float64, (centers, actual, marks))
    raster = norm(actual-centers)
    motion = norm(np.diff(actual-centers, axis=0))
    relative = actual-marks
    jitter = norm(np.diff(relative, axis=0))
    offset = norm(relative-relative[ref])
    pulse = norm(np.diff(relative, n=2, axis=0))/2
    rendered = norm(np.diff(actual-centers, n=2, axis=0))/2
    outline = actual-tower
    delta = norm(outline-outline[ref])
    change = norm(np.diff(outline, axis=0))
    kick = norm(np.diff(outline, n=2, axis=0))/2
    print('triplets', len(pulse), 'pulse vs mark median/p95/max', np.round(np.percentile(pulse, [50, 95, 100]), 3),
          'peak middle frame', int(np.argmax(pulse)+1), 'vs project max', round(max(rendered), 3))
    print('sky frames', len(actual), 'preview MAE', round(max(stats), 3) if stats else 'n/a',
          'raster error / step max', np.round([max(raster), max(motion)], 3))
    print('vs blue mark, fixed size: displacement p95/max', np.round(np.percentile(offset, [95, 100]), 3),
          'relative motion median/p95/max', np.round(np.percentile(jitter, [50, 95, 100]), 3))
    print('vs grayscale tower, min NCC', round(scores.min(), 3), 'displacement p95/max',
          np.round(np.percentile(delta, [95, 100]), 3), 'relative motion median/p95/max',
          np.round(np.percentile(change, [50, 95, 100]), 3), 'triplet median/p95/max',
          np.round(np.percentile(kick, [50, 95, 100]), 3), 'peak middle frame', int(np.argmax(kick)+1))
    with file('-draft-stability.csv' if review else '-stability.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(('frame', 'source', 'x', 'y', 'marker_x', 'marker_y', 'raster', 'step', 'offset', 'change',
                         'pulse_mark', 'pulse_render', 'gray_x', 'gray_y', 'ncc', 'gray_offset', 'gray_change',
                         'pulse_gray'))
        for i in range(len(actual)):
            writer.writerow((i, START+i, *actual[i], *marks[i], raster[i], motion[i-1] if i else '',
                             offset[i], jitter[i-1] if i else '', pulse[i-1] if 0 < i <= len(pulse) else '',
                             rendered[i-1] if 0 < i <= len(rendered) else '', *tower[i], scores[i], delta[i],
                             change[i-1] if i else '', kick[i-1] if 0 < i <= len(kick) else ''))
    if not review:
        require(len(stats) == 6 and max(stats) < 6, '天空样片预览与成片差异过大')
    require(max(raster) < 1.5 and max(motion) < 1.5,
            '天空样片的编码位置与工程不一致')
    require(len(rendered) == END-START-2 and max(rendered) < 1.5, '天空样片渲染出现单帧跳动')
    require(np.percentile(change, 95) <= 2.5 and max(change) <= 5 and max(kick) <= 3,
            '天空样片相对原片灰度轮廓跳动超限')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--review', action='store_true', help='成片通过后另测逐帧试播画布')
    parser.add_argument('prefix', type=Path)
    args = parser.parse_args()
    verify(args.source, args.prefix)
    if args.review:
        verify(args.source, args.prefix, True)
