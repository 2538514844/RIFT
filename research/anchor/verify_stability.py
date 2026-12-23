"""Shot-level temporal regression. Test marks and the old ROI are never tracker inputs."""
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

from contract import UNIT, project, require, resolve
from engines import inside
from matte import Matte, background
from sign import composite
from source_frames import Source
from verify_pvp import verify_movies
from verify_surface import read

# UV coordinates of the quad, center, eight body probes, then eight ink corners.
PROBES = np.r_[UNIT, [[.5, .5]], np.float64([[52, 41], [52, 118], [157, 42], [158, 117],
                                              [195, 42], [195, 118], [335, 41], [290, 118],
                                              [51, 41], [51, 119], [133, 41], [181, 119],
                                              [195, 41], [195, 119], [335, 41], [290, 119]])/[384, 160]]


def norm(v):
    return np.linalg.norm(v, axis=1)


def positions(track):
    return np.array([project(np.float64(f['matrix']).reshape(3, 3), PROBES) for f in track])


def pair(previous, current, mask0, mask1, last, now):
    # Use the frozen edit.27 transform ONLY to locate the search area and
    # initialize optical flow for a fast pan. Fit to native frame pairs,
    # without any candidate coordinates or rectification by the new solver.
    initial = np.float64(now['matrix']).reshape(3, 3) @ np.linalg.inv(np.float64(last['matrix']).reshape(3, 3))
    corners = np.float64(last['corners'])
    center = corners.mean(axis=0)
    roi = np.zeros_like(mask1)
    cv2.fillConvexPoly(roi, np.rint(center+(corners-center)*1.65).astype(np.int32), 255)
    a = cv2.goodFeaturesToTrack(previous, 750, .0015, 8, mask=roi & mask0, blockSize=7)[:, 0].copy()
    b = cv2.perspectiveTransform(a[:, None], initial)[:, 0].copy()
    args = dict(winSize=(21, 21), maxLevel=2, flags=cv2.OPTFLOW_USE_INITIAL_FLOW, criteria=(3, 30, .01))
    b, v, e = cv2.calcOpticalFlowPyrLK(previous, current, a, b, **args)
    c, u, _ = cv2.calcOpticalFlowPyrLK(current, previous, b, a.copy(), **args)
    ok = ((v[:, 0] != 0) & (u[:, 0] != 0) & (e[:, 0] < 20)
          & (norm(c-a) < .65) & inside(mask1, b))
    a, b = a[ok], b[ok]
    require(len(a) >= 20, '独立背景样本不足')
    h, _ = cv2.findHomography(a, b, cv2.RANSAC, 2., maxIters=6000, confidence=.999)
    h /= h[2] @ np.r_[center, 1.]
    err = norm(cv2.perspectiveTransform(a[:, None], h)[:, 0]-b)
    good = err < 2
    checks = []
    for j in range(2):
        use = good & (np.arange(len(a)) % 2 == j)
        alt, _ = cv2.findHomography(a[use], b[use], 0)
        checks.append(cv2.perspectiveTransform(corners[:, None], alt)[:, 0])
    split = max(norm(checks[0]-checks[1]))
    mae = cv2.absdiff(previous, current)[(roi & mask0 & mask1) > 0].mean()
    return h, dict(points=len(a), inliers=int(good.sum()), ratio=good.mean(), split_px=split,
                   uncertain=int(split >= 2.5 or good.mean() < .65 or good.sum() < 25), mae=mae)


def encoded_points(frame, original, expected, mask, points):
    """Measure local encoding displacement using visible edges of the actual letters."""
    matched = np.full_like(points, np.nan)
    for i, (x, y) in enumerate(np.rint(points).astype(int)):
        sl = np.s_[y-10:y+11, x-10:x+11]
        texture = expected[sl]
        if (mask[sl].max() != 0 or texture.shape[:2] != (21, 21)
                or (cv2.absdiff(original[sl], texture).max(axis=2) > 90).sum() < 25
                or texture[:, :, 2].std() < 20):
            continue
        roi = frame[y-13:y+14, x-13:x+14]
        score = cv2.matchTemplate(roi, texture, cv2.TM_CCOEFF_NORMED)
        _, value, _, (a, b) = cv2.minMaxLoc(score)
        require(value > .9 and 0 < a < 6 and 0 < b < 6, '成片字面与同帧合成不符')
        def peak(line):
            denom = line[0]+line[2]-2*line[1]
            return .5*(line[0]-line[2])/denom if denom < -1e-6 else 0.
        matched[i] = points[i]+[a-3+peak(score[b, a-1:a+2]), b-3+peak(score[b-1:b+2, a])]
    return matched


def audit(args):
    job = read(ROOT/'examples/anchor-pvp.json')
    src, folder = job['source'], args.out
    mask = Matte(args.matte, src, job['foreground'])
    baseline = resolve(read(args.baseline/'cotracker3.json'))
    code = (folder/'index.html').read_text(encoding='utf-8').split('const data = ', 1)[1].split(';\n', 1)[0]
    data = json.loads(code)
    tracks = {name: resolve(read(folder/(name+'.json'))) for name in ['cotracker3', 'lk']}
    require(data['tracks'] == tracks and data['source'] == src, '预览与实际轨迹不一致')
    verify_movies(args.source, folder, src, mask, data)
    paths = {'original': positions(baseline)}
    if args.before:
        paths['before'] = positions(resolve(read(args.before/'cotracker3.json')))
    paths.update({engine: positions(track) for engine, track in tracks.items()})
    if args.wide:
        for engine in tracks:
            wide = resolve(read(args.wide/(engine+'.json')))
            require([p['frame'] for p in wide] == [p['frame'] for p in baseline]
                    and not any(p['held'] for p in wide), '宽框轨迹错帧或保持')
            paths['wide_'+engine] = positions(wide)
    texture = cv2.imread(str(folder/'rift.png'), cv2.IMREAD_UNCHANGED)
    rows, encoded = [], []
    with Source(args.source) as clip, Source(folder/'RIFT-wall.mp4') as film:
        for i, sample in enumerate(tracks['cotracker3']):
            n = sample['frame']
            require(n == src['start']+i == baseline[i]['frame'], '轨迹错帧')
            image, alpha = clip[n], mask[n]
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            bg = background(alpha, 14)
            expected = composite(image, alpha, texture, sample)
            encoded.append(encoded_points(film[i], image, expected, alpha, paths['cotracker3'][i, -8:]))
            if i:
                h, report = pair(prev, gray, prev_bg, bg, baseline[i-1], baseline[i])
                row = dict(preview=i+1, source=n, **report)
                for name, poses in paths.items():
                    predicted = project(h, poses[i-1])
                    residual = norm(poses[i]-predicted)
                    row[name+'_corner'] = residual[:4].max()
                    row[name+'_center'] = residual[4]
                    row[name+'_letters'] = residual[5:].max()
                    row[name+'_pulse'] = np.nan
                    if i >= 2:
                        left = project(prev_h, poses[i-2, 5:])
                        right = project(np.linalg.inv(h), poses[i, 5:])
                        rows[-1][name+'_pulse'] = norm(poses[i-1, 5:]-(left+right)/2).max()
                    if name == 'cotracker3':
                        row['movement'] = np.median(norm(predicted-poses[i-1]))
                a, b = encoded[-2:]
                valid = np.isfinite(a+b).all(axis=1)
                row['visible'] = int(valid.sum())
                row['movie'] = norm(b[valid]-project(h, a[valid])).max() if valid.any() else np.nan
                row.update(movie_pulse=np.nan, shared=np.nan)
                if i >= 2:
                    common = valid & np.isfinite(encoded[-3]).all(axis=1)
                    require(common.any(), '原型成片三帧无共同字角')
                    left = project(prev_h, encoded[-3][common])
                    right = project(np.linalg.inv(h), b[common])
                    rows[-1].update(movie_pulse=norm(a[common]-(left+right)/2).max(), shared=int(common.sum()))
                prev_h = h
                rows.append(row)
            prev, prev_bg = gray, bg
    require(len(rows) == 137, '未覆盖所有相邻帧')
    with (folder/'stability.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0])
        writer.writeheader()
        for row in rows:
            writer.writerow({k: round(float(v), 5) if np.isfinite(v) else '' for k, v in row.items()})
    def field(name):
        return np.array([r[name] for r in rows])
    still = field('mae') < 1
    print('near-static', field('preview')[still], 'weaker ground references', field('preview')[field('uncertain') > 0])
    print('visible film pairs', np.isfinite(field('movie')).sum(), 'probes', field('visible').sum())
    for k in [key for key in rows[0] if key.endswith(('_letters', '_corner', '_center')) or key == 'movie']:
        values = field(k)
        med, p95, peak = np.nanpercentile(values, [50, 95, 100])
        quiet = np.nanmax(values[still])
        print(k, 'median/p95/max/staticMax', np.round([med, p95, peak, quiet], 3),
              'peak at', 2+np.nanargmax(values))
        if k.startswith(('cotracker3_', 'lk_')) or k == 'movie':
            require(quiet < 1, '近静止画面额外位移过大')
            limit = (4, 8) if k.endswith('_corner') else (1, 2) if k.endswith('_center') else (2.5, 5)
            require(p95 <= limit[0] and peak <= limit[1], k+' 相对背景抖动超限')
    require(np.isfinite(field('movie')).sum() == len(rows), '成片存在无法核验的帧对')
    print('triplets', len(rows)-1, 'visible movie probes', int(np.nansum(field('shared'))))
    for k in [key for key in rows[0] if key.endswith('_pulse')]:
        values = field(k)[:-1]
        print(k, 'median/p95/max', np.round(np.percentile(values, [50, 95, 100]), 3),
              'peak middle preview', 2+np.argmax(values))
        if not k.startswith(('original_', 'before_')):
            require(len(values) == 136 and values.max() <= 3, k+' 存在单帧跳动或三帧复核不完整')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ['source', 'matte', 'baseline', 'out', 'before', 'wide']:
        parser.add_argument('--'+name, type=Path, required=name not in ('before', 'wide'))
    cv2.setNumThreads(2)
    audit(parser.parse_args())
