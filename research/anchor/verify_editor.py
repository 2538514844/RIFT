"""Read back actual main-editor exports. Requires tests/anchor-samples.cjs output."""
import argparse
from contextlib import nullcontext
import csv
from pathlib import Path
import sys

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent/'subject')]

from contract import UNIT, project, require, resolve
from matte import Matte, background
from source_frames import Source
from verify_stability import norm, pair
from verify_surface import read, reference


class Review:
    """Read the actual 360p canvas, returning samples in the 1080p ruler's units."""
    w, h, fps = 1920, 1080, 30

    def __init__(self, file):
        self.frames = np.memmap(file, mode='r', dtype=np.uint8).reshape(-1, 360, 640, 4)
        self.count = len(self.frames)

    def __getitem__(self, i):
        bgr = cv2.cvtColor(self.frames[i], cv2.COLOR_RGBA2BGR)
        return cv2.resize(bgr, (self.w, self.h), interpolation=cv2.INTER_LINEAR)


def samples(file, review):
    return nullcontext(Review(file('-draft.rgba'))) if review else Source(file('.mp4'))


def title_matrix(pose, bounds, follow_zoom=False):
    if 'corners' in pose:
        return np.float64(pose['matrix']).reshape(3, 3)
    require(pose['rotation'] == 0 and (follow_zoom or pose['scale'] == 100),
            '本例要求保持水平，默认锁定大小')
    x, y = pose['position']
    w, h = bounds['w']*pose['scale']/100, bounds['h']*pose['scale']/100
    return np.float64([[w, 0, x-.5*w], [0, h, y-.5*h], [0, 0, 1]])


def ink(frame, matrix):
    # The inverse warp only initializes the search. Measure each visible
    # letter corner again from MP4 pixels, including subpixel rasterization.
    warp = matrix @ np.diag([1/400, 1/210, 1.])
    warp[:2] -= .5*warp[2]
    patch = cv2.warpPerspective(frame, warp, (400, 210), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    return np.clip((patch.min(axis=2).astype(np.int16)-170)*4, 0, 255).astype(np.uint8)


def measure(patch, template, matrix, alpha, points):
    q, valid, err = cv2.calcOpticalFlowPyrLK(template, patch, points, None, winSize=(21, 21),
                                            maxLevel=1, criteria=(3, 30, .01))
    xy = project(matrix, points/[400, 210])
    visible = []
    for x, y in np.rint(xy).astype(int):
        visible.append(12 <= x < alpha.shape[1]-12 and 12 <= y < alpha.shape[0]-12 and
                       not np.any(alpha[y-12:y+13, x-12:x+13]))
    ok = (valid[:, 0] != 0) & (err[:, 0] < 32) & visible
    measured = project(matrix, q/[400, 210])
    measured[~ok] = np.nan
    return xy, measured


def transport(h, points, center, wall, follow_zoom):
    if wall:
        return project(h, points)
    if not follow_zoom:
        return points+project(h, center)-center
    # Independently measure local scale from two short orthogonal segments
    # in the original scene. Keep the label axis-aligned during the pan.
    a, b, c, d = project(h, center+np.array([[10, 0], [-10, 0], [0, 10], [0, -10]]))
    x, y = (a-b)/20, (c-d)/20
    zoom = np.hypot(x[0]+y[1], x[1]-y[0])/2
    return project(h, center)+(points-center)*zoom


def check_film(args, path, review=False):
    def file(suffix):
        return path.parent/(path.name+suffix)

    job = read(ROOT/'examples/anchor-pvp.json')
    spec = read(ROOT/'tests/anchor-gate.json')
    mask = Matte(args.matte, job['source'], job['foreground'])
    baseline = resolve(read(args.baseline/'cotracker3.json'))
    data = read(file('-poses.json'))
    poses = data['poses']
    wall = data['mode'] == 'plane'
    follow_zoom = args.follow_zoom
    if follow_zoom:
        pin = data['layout']['pin']
        require(not wall and pin['level'] and not pin['fixed'] and not pin['x'] and not pin['y'],
                '缩放复核需要在参照中心点放悬空')
    else:
        require(wall or data['layout']['pin']['fixed'], '锁定大小样片不符')
    require(len(poses) == 138 and not data['manual'] and data['refined'], '需要 138 帧新版自动轨迹')
    matrices = [title_matrix(p, data['bounds'], follow_zoom) for p in poses]
    ref = data['reference']-poses[0]['frame']
    rows, matches = [], []
    print('360p review' if review else '1080p movie', path.name)
    with Source(args.source) as clip, samples(file, review) as film:
        require((film.count, film.w, film.h, film.fps) == (138, 1920, 1080, 30), '成片参数不符')
        _, truth = reference(clip, spec)
        template = ink(film[ref], matrices[ref])
        points = cv2.goodFeaturesToTrack(template, 24, .06, 18, blockSize=7)[:, 0].copy()
        require(len(points) >= 12 and np.ptp(points[:, 0]) > 320, '字角不够清晰')
        for i, (pose, matrix, base) in enumerate(zip(poses, matrices, baseline)):
            n = base['frame']
            require(n == i+job['source']['start'] and pose['frame'] == 105+i and not pose['hold'], '同帧或保持异常')
            image, alpha, decoded = clip[n], mask[n], film[i]
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            bg = background(alpha, 14)
            xy, measured = measure(ink(decoded, matrix), template, matrix, alpha, points)
            matches.append(measured)
            center = project(matrix, [[.5, .5]])
            preview = file(f'-preview-{i}.png')
            mae = np.nan
            if not review and preview.is_file():
                saved = cv2.imdecode(np.frombuffer(preview.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
                diff = cv2.absdiff(decoded, saved)
                x, y, w, h = cv2.boundingRect(np.float32(project(matrix, UNIT)))
                mae = diff[max(0, y):y+h, max(0, x):x+w].mean()
            if i:
                h, quality = pair(prev, gray, prev_bg, bg, baseline[i-1], base)
                visible = np.isfinite(last_measured+measured).all(axis=1)
                residual = norm(measured[visible]-transport(h, last_measured[visible], last_center, wall, follow_zoom))
                if i >= 2:
                    shared = visible & np.isfinite(matches[i-2]).all(axis=1)
                    require(shared.any(), '三帧窗口没有共同可见的字角')
                    # Predict the middle frame twice, independently from its
                    # left and right neighbors. A one-frame jump survives
                    # this test even when the next frame jumps straight back.
                    forward = transport(prev_h, matches[i-2][shared], older_center, wall, follow_zoom)
                    backward = transport(np.linalg.inv(h), measured[shared], center, wall, follow_zoom)
                    pulse = norm(last_measured[shared]-(forward+backward)/2)
                    rows[-1].update(triplet_probes=int(shared.sum()), pulse_px=pulse.max())
                prev_h, older_center = h, last_center
                rows.append(dict(frame=i, source=n, **quality, preview_mae=mae, probes=int(visible.sum()),
                                 pose=norm(xy-transport(h, last_xy, last_center, wall, follow_zoom)).max(),
                                 center=norm(center-project(h, last_center))[0],
                                 film=residual.max() if visible.any() else np.nan,
                                 raster=norm(measured[visible]-xy[visible]).max() if visible.any() else np.nan,
                                 triplet_probes=np.nan, pulse_px=np.nan))
            prev, prev_bg = gray, bg
            last_xy, last_measured, last_center = xy, measured, center
    with file('-draft-stability.csv' if review else '-stability.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0])
        writer.writeheader()
        for row in rows:
            writer.writerow({k: round(float(v), 5) if np.isfinite(v) else '' for k, v in row.items()})

    def field(name):
        return np.asarray([row[name] for row in rows])

    print(path.name, 'visible pairs', np.count_nonzero(field('probes')), 'matches', int(field('probes').sum()),
          'weak references (zero-based)', field('frame')[field('uncertain') > 0])
    if not review:
        print('preview sample count excluding first', np.isfinite(field('preview_mae')).sum(),
              'worst MAE', np.nanmax(field('preview_mae')))
    for name in ('center', 'pose', 'film', 'raster'):
        v = field(name)
        print(name, 'median/p95/max/staticMax', np.round([*np.nanpercentile(v, [50, 95, 100]),
              np.nanmax(v[field('mae') < 1])], 3), 'worst ends at', int(np.nanargmax(v)+1))
    peaks = field('pulse_px')[:-1]
    print('triplets', len(peaks), 'matches', int(np.nansum(field('triplet_probes'))),
          'pulse median/p95/max', np.round(np.percentile(peaks, [50, 95, 100]), 3),
          'worst middle frame', int(np.argmax(peaks)+1))
    if wall:
        i = spec['check']-job['source']['start']
        good = np.isfinite(matches[i]+matches[ref]).all(axis=1)
        diffs = norm(matches[i][good]-project(truth, matches[ref][good]))
        right = np.argmax(matches[ref][good, 0])
        print('frame', i, 'vs independent grid', int(good.sum()), 'right tip', round(diffs[right], 3),
              'letters median/p95/max', np.round(np.percentile(diffs, [50, 95, 100]), 3))
        require(diffs[right] <= 5, '右上字角定位超限')
        require(diffs.max() <= 5, '实际字角定位超限')
    require(len(rows) == 137 and field('probes').min() > 0, '成片没有覆盖全部相邻帧')
    if not review:
        require(np.isfinite(field('preview_mae')).sum() == 11 and np.nanmax(field('preview_mae')) < 6,
                '抽帧预览与成片差异过大')
    require(np.percentile(field('film'), 95) <= 2.5 and field('film').max() <= 5
            and field('film')[field('mae') < 1].max() < 1, '成片相对背景运动超限')
    require(len(peaks) == 136 and peaks.max() <= 3, '存在单帧跳动或三帧复核不完整')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for option in ('source', 'matte', 'baseline'):
        parser.add_argument('--'+option, type=Path, required=True)
    parser.add_argument('--follow-zoom', action='store_true', help='检查取消大小锁定的居中悬空样片')
    parser.add_argument('--review', action='store_true', help='成片通过后另测逐帧试播画布')
    parser.add_argument('prefix', type=Path, nargs='+')
    params = parser.parse_args()
    cv2.setNumThreads(2)
    for name in params.prefix:
        check_film(params, name)
        if params.review:
            check_film(params, name, True)
