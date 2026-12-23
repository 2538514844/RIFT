"""WebView worker. One set of background observations, two V1 tracks."""
import json
from pathlib import Path
import sys
import time
import traceback

HERE = Path(__file__).resolve().parent
PACK = HERE.parents[1] / 'desktop/runtime/anchor'
sys.path[:0] = [str(HERE), str(HERE.parent / 'subject')]

import cv2
import numpy as np
from alpha_codec import unpack_alpha
from contract import keys, point, require, validate
from engines import cotracker, optical_flow
from matte import background
from motion import check_config, occlusion, pose, solve
from surface import estimate, tracking_points
from source_frames import Source


def send(**event):
    print(json.dumps(event, ensure_ascii=True, separators=(',', ':'), allow_nan=False), flush=True)


class Foreground:
    def __init__(self, src, rows):
        self.start = src['start']
        self.shape = (src['height'], src['width'])
        require(isinstance(rows, list) and len(rows) == src['end']-self.start,
                '逐帧前景数量与锚点区间不符')
        for i, row in enumerate(rows):
            require(isinstance(row, list) and len(row) == 2 and type(row[0]) is int
                    and row[0] == i+self.start and isinstance(row[1], str), '前景的原片帧号无效')
        self.rows = rows

    def __getitem__(self, n):
        return unpack_alpha(self.rows[n-self.start][1], self.shape)


def support(points, measurements, source, reference, region):
    """Counts plus measured translations on nearly static frame pairs."""
    center = np.mean(region, axis=0)

    def bins(p):
        return np.bincount((p[:, 0] >= center[0]).astype(int) + 2*(p[:, 1] >= center[1]), minlength=4)

    base = bins(points)
    populated = base >= 6
    rows, previous = [], {}
    tolerance = min(12., max(1., source['width']*.005))
    for n in range(source['start'], source['end']):
        p, q = (points, points) if n == reference else measurements[n]
        ratio = (bins(p)[populated]/base[populated]).min(initial=1.)
        row = [len(p), round(float(ratio)*100)]
        # Both engines return the exact same reference feature coordinates.
        current = {tuple(seed): dest for seed, dest in zip(p, q)}
        shifts = [dest-previous[key] for key, dest in current.items() if key in previous]
        if len(shifts) >= max(6, .25*len(points)):
            if np.quantile(np.linalg.norm(shifts, axis=1), .75) < tolerance:
                shift = np.median(shifts, axis=0)
                if np.linalg.norm(shift) <= tolerance:
                    row.extend(shift.astype(float).round(4).tolist())
        rows.append(row)
        previous = current
    return rows


def local_pin(position, plane, alpha):
    """Use the surface center but keep only local uniform zoom and rotation."""
    ref = plane['reference']-plane['source']['start']
    inverse = np.linalg.inv(np.asarray(plane['frames'][ref]['matrix']).reshape(3, 3))
    config = dict(position=position)
    frames = []
    for i, q in enumerate(plane['frames']):
        m = np.eye(3) if i == ref else np.asarray(q['matrix']).reshape(3, 3) @ inverse
        p = pose(m, config)
        n = q['frame']
        frames.append(dict(frame=n, confidence=q['confidence'], held=q['held'],
                           occluded=occlusion(p, alpha[n]), **p))
    return validate(dict(plane, mode='pin', frames=frames, manual=[]))


def air_region(image, alpha, spot):
    """Use the closest textured background. Placement of the title stays independent."""
    h, w = alpha.shape
    require(point(spot) and 0 <= spot[0] < w and 0 <= spot[1] < h, '请在原片中点击悬空位置')
    width, height = min(w, max(48, w//6)), min(h, max(48, h//5))
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    visible = background(alpha, 10)
    # A relative corner score alone promotes codec noise in a blank sky.
    visible[cv2.cornerMinEigenVal(gray, 5) < (5/255)**2] = 0
    candidates = []
    # Evaluate overlapping neighborhoods. A foreground or a patch of clear
    # sky is a valid placement even when it would make a bad tracking query.
    for j in range(-5, 6):
        for i in range(-5, 6):
            x = int(np.clip(spot[0]+(i-1)*width/2, 0, w-width))
            y = int(np.clip(spot[1]+(j-1)*height/2, 0, h-height))
            dist = np.hypot(x+width/2-spot[0], y+height/2-spot[1])
            candidates.append((dist, x, y))
    # Do not extrapolate the center of a mostly blank rectangle from a
    # sliver of texture in one corner. A balanced patch slightly farther away
    # is a better reference, especially during zooms.
    best = None
    for dist, x, y in sorted(set(candidates)):
        if best and dist > best[0]:
            break
        tile = np.s_[y:y+height, x:x+width]
        features = cv2.goodFeaturesToTrack(gray[tile], 64, .008, 7, mask=visible[tile], blockSize=5)
        if features is None or len(features) < 12:
            continue
        hull = cv2.convexHull(features)
        coverage = cv2.contourArea(hull)/(width*height)
        if coverage < .14:
            continue
        center = (width/2, height/2)
        offset = np.linalg.norm(np.median(features[:, 0], axis=0)-center)
        extrapolation = max(0., -cv2.pointPolygonTest(hull, center, True))
        strength = min(1., coverage/.45, len(features)/32)
        cost = dist+offset+2*extrapolation+(1-strength)*min(width, height)
        if not best or cost < best[0]:
            best = (cost, x, y)
    if not best:
        raise ValueError('附近没有可跟踪的背景，请另框一块有纹理的参照，再整段摆放')
    _, x, y = best
    return [[x, y], [x+width, y], [x+width, y+height], [x, y+height]]


def analyze(frames, request, emit=send):
    start = time.perf_counter()
    if request.get('engine') == 'camera':
        return analyze_camera(frames, request, emit)
    keys(request, 'engine source reference region alpha' + (' spot' if 'spot' in request else ''))
    source, ref, region = request['source'], request['reference'], request['region']
    engine = request['engine']
    require(engine in ('cotracker3', 'lk'), '请选择 CoTracker3 或 OpenCV 光流')
    job = dict(source=source, reference=ref, region=region)
    check_config(dict(job, corners=region), frames)
    require(frames.w*frames.h <= 4096*2160 and source['end']-source['start'] <= 36000
            and all(point(p) and 0 <= p[0] <= frames.w and 0 <= p[1] <= frames.h for p in region),
            '背景框或原片范围无效')
    alpha = Foreground(source, request['alpha'])
    cv2.setNumThreads(2)
    cv2.ocl.setUseOpenCL(False)
    auto_region = 'spot' in request
    search = region
    if auto_region:
        search = air_region(frames[ref], alpha[ref], request['spot'])
        # The wide search must survive a fast pan. Its outer corners can
        # be near the horizon or on a ledge unrelated to the click. Fit
        # and refine the central half without losing the peripheral seeds.
        rectangle = np.float64(search)
        region = job['region'] = ((rectangle+rectangle.mean(axis=0))*.5).tolist()
    points = tracking_points(frames[ref], alpha[ref], search)
    emit(message=f'已选 {len(points)} 个背景点，正在双向跟踪', progress=.1)
    inputs = frames, alpha, source, ref, points
    if engine == 'lk':
        measurements, stats = optical_flow(*inputs, auto_region=auto_region)
    else:
        measurements, stats = cotracker(*inputs, PACK/'co-tracker', PACK/'scaled_offline.pth')
    def progress(done, count):
        length = source['end']-source['start']
        label = '核对同面纹理' if done > length else '原片纹理校正'
        emit(message=f'{label} · {(done-1) % length+1}/{length}', progress=.7+.25*done/count)
    breaks = []
    estimates = estimate(frames, alpha, job, measurements, progress, breaks)
    emit(message='正在生成悬空和贴墙轨迹', progress=.97)
    plane, quality = solve(engine, dict(job, corners=region), alpha, measurements, estimates)
    pin = local_pin(np.mean(region, axis=0).tolist(), plane, alpha)
    evidence = support(points, measurements, source, ref, region)
    for row, n in zip(evidence, range(source['start'], source['end'])):
        row[1] = min(row[1], round(100*quality[n].get('weakest', 1.)))
    stats.update(engine=engine, refined=True, seconds=round(time.perf_counter()-start, 3), count=len(pin['frames']),
                 seeds=len(points), foreground=sum(bool(code) for _, code in request['alpha']))
    emit(anchor=dict(pin=pin, plane=plane, support=evidence, breaks=breaks),
         report=stats)


def analyze_camera(frames, request, emit):
    from camera_points import observe
    from camera_solve import solve_camera
    keys(request, 'engine source reference alpha fov rotationOnly')
    source, ref = request['source'], request['reference']
    whole = [[0, 0], [frames.w, 0], [frames.w, frames.h], [0, frames.h]]
    check_config(dict(source=source, reference=ref, corners=whole, region=whole), frames)
    length = source['end']-source['start']
    require(frames.w*frames.h <= 4096*2160 and length <= 600,
            '相机解算请按镜头分段，每段至多 600 个原片帧、画面不超过 4K')
    require(type(request['rotationOnly']) is bool and
            (request['fov'] is None and not request['rotationOnly'] or
             type(request['fov']) in (int, float) and 12 <= request['fov'] <= 155), '水平视场角无效')
    start = time.perf_counter()
    alpha = Foreground(source, request['alpha'])
    cv2.setNumThreads(2)
    cv2.ocl.setUseOpenCL(False)
    emit(message='正在排除前景，查找分散的背景点', progress=.02)
    observations = observe(frames, alpha, source, ref, lambda i,n:
                           emit(message=f'双向匹配背景 · {i}/{n}', progress=.72*i/n))
    emit(message='检查视差和镜头参数', progress=.73)
    camera = solve_camera(observations, source, ref, request['fov'], request['rotationOnly'],
                          lambda i,n: emit(message=f'复核相机 · {i}/{n}', progress=.74+.25*i/n))
    emit(anchor=camera, report=dict(engine='camera', count=length, seconds=round(time.perf_counter()-start, 2),
                                    seeds=observations.shape[1], foreground=sum(bool(c) for _,c in request['alpha'])))


def main():
    try:
        envelope = json.loads(sys.stdin.buffer.readline(64 << 20))
        path = Path(envelope['source'])
        require(path.is_absolute() and path.is_file(), '原片已移动或不可用')
        with Source(path, cache_bytes=192 << 20) as frames:
            analyze(frames, json.loads(envelope['request']))
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        send(error=str(exc)[:180] if isinstance(exc, ValueError) else
             '锚点跟踪未完成，请检查本机运行库、显存及原片，或改用光流')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
