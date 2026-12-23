"""Independent measurements for the original PVP shot. No model or cache access."""
import argparse
import csv
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent/'subject')]

import cv2
import numpy as np
from contract import project, require, resolve
from source_frames import Source

# Outer tip and sampling points of the original geometric lettering, in UV space.
CAP = np.float64([[301, 49], [335, 41], [267, 41], [335, 60]])/[384, 160]


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def cells(gray, box):
    """Connected bright components inside a dark rim. Test data only."""
    x, y, r, b = box
    mask = np.uint8(gray[y:b, x:r] > 25)
    _, _, stats, centers = cv2.connectedComponentsWithStats(mask, connectivity=4)
    keep = [pt+[x, y] for (i, j, w, h, a), pt in zip(stats, centers)
            if a > 18 and 3 < w < 65 and 3 < h < 60 and i*j > 0 and i+w < r-x and j+h < b-y]
    return np.array(sorted(keep, key=lambda p: p[1]))


def reference(video, spec):
    rows, grids = {}, {}
    for key, box in spec['rows'].items():
        n = int(key)
        gray = cv2.cvtColor(video[n], cv2.COLOR_BGR2GRAY)
        points = cells(gray, box)
        top = points[np.argsort(points[:, 0])][:7]
        require(len(top) == 7 and (np.diff(top[:, 0]) > 9).all(), '缺少独立格心')
        rows[n] = top[[0, 3, 6]]
        if key in spec['grid']:
            g, grid = cells(gray, spec['grid'][key]), {}
            for i, count in enumerate(spec['counts'][key]):
                row, g = g[:count], g[count:]
                require(len(row) == count, '门格数量不符')
                for j, xy in enumerate(sorted(row, key=lambda p: p[0])):
                    grid[i, j] = xy
            grids[n] = grid
    a, b = grids[spec['reference']], grids[spec['check']]
    p, q = np.float64([(a[k], b[k]) for k in sorted(a.keys() & b.keys())]).transpose(1, 0, 2)
    require(len(p) == 33, '独立门格不全')
    for i in range(len(p)):
        keep = np.arange(len(p)) != i
        h, _ = cv2.findHomography(p[keep], q[keep], 0)
        require(np.linalg.norm(project(h, p[[i]])-q[i]) < 1.5, '独立留一复测不符')
    return rows, cv2.findHomography(p, q, 0)[0]


def white_tip(frame, matrix):
    """Fit the actual cap edges in an encoded frame. Matrix only selects the search window."""
    (xc, yc), (r, t), (l, _), (_, b) = project(matrix, CAP)
    w, h = abs(r-l), abs(b-t)
    x, y = int(l-.15*w), int(t-.8*h)
    roi = frame[y:int(b+.4*h), x:int(r+.5*w)]
    _, labels = cv2.connectedComponents(np.uint8((roi > [215, 215, 185]).all(axis=2)))
    label = labels[round(yc)-y, round(xc)-x]
    require(label != 0, '未找到白字')
    yy, xx = np.where(labels == label)
    xx, yy = xx+x, yy+y
    u = np.unique(xx[(xx > l+.18*w) & (xx < r-.14*w)])
    v = np.unique(yy[(yy > t+.18*h) & (yy < b-.18*h)])
    require(len(u) >= 5 and len(v) >= 4, '白字边界不完整')
    slope, bias = np.polyfit(u, [yy[xx == j].min()-.5 for j in u], 1)
    tilt, offset = np.polyfit(v, [xx[yy == j].max()+.5 for j in v], 1)
    x = (offset+tilt*bias)/(1-tilt*slope)
    return np.array([x, slope*x+bias])


def check(folder, spec, rows, truth, strict, movies=True):
    ref, key = spec['reference'], spec['check']
    table, results = {}, {}
    for engine in ('cotracker3', 'lk'):
        data = read(folder/(engine+'.json'))
        require(data['engine'] == engine and not data['manual'] and data['reference'] == ref,
                '自动复测不能混入手动帧或其他引擎')
        track = {s['frame']: s for s in resolve(data)}
        matrix = {n: np.float64(s['matrix']).reshape(3, 3) for n, s in track.items()}
        inv = np.linalg.inv(matrix[ref])
        distances = []
        for n, s in track.items():
            errors = ['', '', '']
            if n in rows:
                errors = np.linalg.norm(project(matrix[n] @ inv, rows[ref])-rows[n], axis=1).round(4)
                if n != ref:
                    distances.extend(errors)
            table.setdefault(n, []).extend([s['confidence'], int(s['occluded']), int(s['held']), *errors])
        require(len(distances) == 57, '独立测点数量不符')
        med, p95, peak = np.percentile(distances, [50, 95, 100])
        tip = lambda n: project(matrix[n], CAP[[1]])[0]
        err = np.linalg.norm(tip(key)-project(truth, [tip(ref)])[0])
        a, b = spec['near']
        jitter = np.linalg.norm(tip(b)-tip(a)-(rows[b][-1]-rows[a][-1]))
        report = dict(median=med, p95=p95, maximum=peak, corner=err, jitter=jitter)
        if movies and engine == 'cotracker3':
            start = data['source']['start']
            for name in ('RIFT-wall', 'RIFT-wall-60'):
                with Source(folder/(name+'.mp4')) as film:
                    edge = lambda n: white_tip(film[n-start], matrix[n])
                    report[name] = np.linalg.norm(edge(key)-project(truth, [edge(ref)])[0])
                    report[name+'-jitter'] = np.linalg.norm(edge(b)-edge(a)-(rows[b][-1]-rows[a][-1]))
                    if strict:
                        require(report[name] <= 5 and report[name+'-jitter'] < 1, str(report))
        results[engine] = {k: round(float(v), 4) for k, v in report.items()}
        print(folder.name, engine, results[engine])
        if strict:
            require(not any(f['held'] for f in track.values()), '样片出现保持帧')
            require(p95 <= 5 and err <= 5 and jitter < 1, '门面定位或稳定度不符合目标')
            require(all(track[n]['confidence'] < .7 for n in spec['occluded']), '漏报局部缺点')
    return table, results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--baseline', type=Path)
    parser.add_argument('--wide', type=Path)
    parser.add_argument('--tracks-only', action='store_true')
    args = parser.parse_args()
    spec = read(ROOT/'tests/anchor-gate.json')
    with Source(args.source) as video:
        rows, truth = reference(video, spec)
    tables, summary = {}, {}
    for label, folder in [('baseline', args.baseline), ('wide', args.wide), ('surface', args.out)]:
        if folder:
            tables[label], summary[label] = check(folder, spec, rows, truth, label == 'surface',
                                                  not args.tracks_only)
    fields = ('confidence', 'occluded', 'held', 'cell1_px', 'cell4_px', 'cell7_px')
    with (args.out/'errors.csv').open('w', newline='', encoding='utf-8') as stream:
        writer = csv.writer(stream)
        writer.writerow(['source_frame']+[f'{label}_{engine}_{name}' for label in tables
                                          for engine in ('ct', 'lk') for name in fields])
        for n in tables['surface']:
            writer.writerow([n]+[v for table in tables.values() for v in table[n]])
    (args.out/'errors.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')


if __name__ == '__main__':
    cv2.setNumThreads(2)
    main()
