"""Unmasked shots. All independent reference templates are test-only."""
import argparse
import csv
import json
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from editor import Source, analyze
from contract import project, require

START, END, REF = 52305, 52405, 52354
REGION = [[865, 246], [969, 246], [969, 389], [865, 389]]
SPOT = [728, 315]


def fiducial(frame):
    b, g, r = cv2.split(frame[:550, 600:1320].astype(np.int16))
    blue = ((b-g > 42) & (r < 65) & (g < 90)).astype(np.uint8)
    _, _, boxes, centers = cv2.connectedComponentsWithStats(blue)
    matches = [c for (_, _, w, h, size), c in zip(boxes[1:], centers[1:])
               if 24 < w < 75 and 30 < h < 85 and 225 < c[0] < 400 and 130 < c[1] < 410 and size > 550]
    require(len(matches) == 1, '独立标记不唯一，请复核原片')
    return matches[0]+[600, 0]


def length(a):
    return np.linalg.norm(a, axis=-1)


def peak_offset(a, b, c):
    return .5*(a-c)/min(a+c-2*b, -1e-6)


def tower_marks(frames):
    """Track the tower outline, independent of blue pixels and either engine.

    The bottom of the blue component splits off for one frame. Keep reporting
    its centroid, and check the grayscale pattern across the whole tower too.
    """
    patch = cv2.cvtColor(frames[REF][283:348, 883:948], cv2.COLOR_BGR2GRAY)
    templates = [(d, cv2.resize(patch, (d, d), interpolation=cv2.INTER_CUBIC))
                 for d in range(51, 94, 2)]
    positions, scores = [], []
    for n in range(START, END):
        roi = cv2.cvtColor(frames[n][145:455, 793:1047], cv2.COLOR_BGR2GRAY)
        best = None
        for d, template in templates:
            response = cv2.matchTemplate(roi, template, cv2.TM_CCOEFF_NORMED)
            _, score, _, (x, y) = cv2.minMaxLoc(response)
            if not (0 < x < response.shape[1]-1 and 0 < y < response.shape[0]-1):
                continue
            if best is None or score > best[0]:
                x0 = 793+x+d//2+peak_offset(*response[y, x-1:x+2])
                y0 = 145+y+d//2+peak_offset(*response[y-1:y+2, x])
                best = score, (x0, y0)
        require(best is not None and best[0] >= .85, f'原片第 {n} 帧塔顶轮廓不清晰')
        scores.append(best[0])
        positions.append(best[1])
    return np.float64(positions), np.float64(scores)


def column_marks(frames):
    # The third shot is a held-out section with a low-texture column.
    # The corner is measured from a fixed template, independent of either track.
    ref = cv2.cvtColor(frames[39848], cv2.COLOR_BGR2GRAY)
    patch = ref[791:842, 592:643]
    points = []
    for n in range(39800, 39896):
        roi = cv2.cvtColor(frames[n][702:900, 485:733], cv2.COLOR_BGR2GRAY)
        score = cv2.matchTemplate(roi, patch, cv2.TM_CCOEFF_NORMED)
        _, peak, _, (x, y) = cv2.minMaxLoc(score)
        require(peak > .95 and 0 < x < score.shape[1]-1 and 0 < y < score.shape[0]-1,
                '白柱标记不清晰')
        points.append([x+510+peak_offset(*score[y, x-1:x+2]), y+727+peak_offset(*score[y-1:y+2, x])])
    return np.float64(points)


def check_column_background(frames, out):
    """Keep the white column result. Also test the depth chosen by the automatic pin."""
    # A fixed crop around the selected reference center, plus two checks
    # on the blocks beside it. No fitting to either engine's reported path.
    crops = [cv2.cvtColor(frames[n][420:730, 680:1080], cv2.COLOR_BGR2GRAY) for n in range(39800, 39896)]
    tracks = {}
    for engine in ('cotracker3', 'lk'):
        with (out/f'column-air-{engine}.csv').open(encoding='utf-8') as stream:
            rows = list(csv.DictReader(stream))
        require([int(row['frame']) for row in rows] == list(range(39800, 39896)), '白柱工程帧序不完整')
        tracks[engine] = np.array([[float(row['x']), float(row['y'])] for row in rows])
    with (out/'column-background.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(('refX', 'refY', 'engine', 'frame', 'ncc', 'x', 'y', 'distance', 'step', 'pulse'))
        for x, y in ((850, 590), (900, 594), (934, 623)):
            patch = crops[48][y-420-40:y-420+41, x-680-40:x-680+41]
            matches = []
            for img in crops:
                score = cv2.matchTemplate(img, patch, cv2.TM_CCOEFF_NORMED)
                _, peak, _, (u, v) = cv2.minMaxLoc(score)
                require(peak >= .85 and 0 < u < score.shape[1]-1 and 0 < v < score.shape[0]-1,
                        '附近纹理参照不可靠')
                matches.append([u+720+peak_offset(*score[v, u-1:u+2]),
                                v+460+peak_offset(*score[v-1:v+2, u]), peak])
            ref = np.array(matches)
            for engine, xy in tracks.items():
                offset = xy-xy[48]-(ref[:, :2]-ref[48, :2])
                gap = length(offset)
                step = length(np.diff(offset, axis=0))
                pulse = length(np.diff(offset, n=2, axis=0))/2
                print('nearby', x, y, engine, 'min NCC / max displacement / p95 step / max step / max pulse',
                      np.round([ref[:, 2].min(), gap.max(), np.percentile(step, 95), step.max(), pulse.max()], 4))
                for i, (a, b, ncc) in enumerate(matches):
                    writer.writerow((x, y, engine, 39800+i, ncc, a, b, gap[i], step[i-1] if i else '',
                                     pulse[i-1] if 0 < i < len(gap)-1 else ''))
                require(np.percentile(step, 95) <= 2.5 and step.max() <= 5 and pulse.max() <= 3,
                        '悬空相对附近纹理的跳动超限')


def verify(args):
    column = args.column
    first, end, reference = (39800, 39896, 39848) if column else (START, END, REF)
    region = [[496, 604], [774, 604], [774, 850], [496, 850]] if column else REGION
    spot = [850, 482] if column else SPOT
    src = dict(width=1920, height=1080, fps=60, start=first, end=end)
    base = dict(source=src, region=region, reference=reference, alpha=[[n, ''] for n in range(first, end)])
    args.out.mkdir(exist_ok=True, parents=True)
    with Source(args.source, cache_bytes=192 << 20) as frames:
        targets = column_marks(frames) if column else np.array([fiducial(frames[n]) for n in range(START, END)])
        outline = targets if column else tower_marks(frames)[0]
        # The same blank spot can instead be placed at a fixed offset from
        # an explicitly selected corner on the foreground column.
        for mode in (('wall', 'air', 'chosen') if column else ('wall', 'air')):
            for engine in ('cotracker3', 'lk'):
                tag = ('column-' if column else '')+mode+'-'+engine
                req = dict(base, engine=engine)
                if mode == 'air':
                    req.update(spot=spot, region=[[0, 0], [1920, 0], [1920, 1080], [0, 1080]])
                if mode == 'chosen':
                    req.update(region=[[552, 752], [682, 752], [682, 880], [552, 880]])
                results = []
                analyze(frames, req, lambda **event: results.append(event))
                result = results[-1]
                (args.out/(tag+'.json')).write_text(json.dumps(result), encoding='utf-8')
                tr = result['anchor']
                track = tr['plane']['frames']
                ref = reference-first
                if mode == 'wall':
                    matrices = [np.float64(p['matrix']).reshape(3, 3) for p in track]
                    probe = targets[[ref]]
                    inv = np.linalg.inv(matrices[ref])
                    xy = np.array([project(m @ inv, probe)[0] for m in matrices])
                    offset = xy-targets
                else:
                    # Locked size + level follows the chosen background center in translation.
                    # Its depth may differ from that of the independent mark.
                    xy = np.array([p['position'] for p in tr['pin']['frames']])
                    xy = xy-xy[ref]+spot
                    offset = xy-targets-(spot-targets[ref])
                errors = length(offset)
                residual = length(np.diff(offset, axis=0))
                outline_offset = (xy-xy[ref])-(outline-outline[ref])
                pulse = length(np.diff(outline_offset, n=2, axis=0))/2
                holds = sum(p['held'] for p in track)
                print(tag, result['report'], 'reference', track[ref]['corners'], 'holds', holds,
                      'absolute median/p95/max', np.round(np.percentile(np.delete(errors, ref), [50, 95, 100]), 3),
                      'relative motion median/p95/max', np.round(np.percentile(residual, [50, 95, 100]), 3),
                      'worst pair ends', int(first+1+np.argmax(residual)), flush=True)
                print('vs grayscale template: max displacement / step / triplet',
                      np.round([length(outline_offset).max(), length(np.diff(outline_offset, axis=0)).max(),
                                pulse.max()], 3), 'worst middle frame', int(first+1+np.argmax(pulse)), flush=True)
                with (args.out/(tag+'.csv')).open('w', encoding='utf-8', newline='') as stream:
                    writer = csv.writer(stream)
                    writer.writerow(('frame', 'markX', 'markY', 'x', 'y', 'error', 'change', 'held', 'confidence',
                                     'grayX', 'grayY', 'outline_dx', 'outline_dy', 'pulse'))
                    for i, p in enumerate(track):
                        writer.writerow((p['frame'], *targets[i], *xy[i], errors[i], residual[i-1] if i else '',
                                         int(p['held']), p['confidence'], *outline[i], *outline_offset[i],
                                         pulse[i-1] if 0 < i <= len(pulse) else ''))
                require(len(track) == len(targets) and not tr['plane']['manual'] and not tr['pin']['manual']
                        and result['report']['foreground'] == 0, '非自动或缺帧')
        if column:
            check_column_background(frames, args.out)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--column', action='store_true')
    verify(parser.parse_args())
