"""Verify four fixed cards against an independent projection and the decoded movie.

This checks the renderer conditional on the supplied camera. The recording
does not supply camera ground truth. See verify_gallery.py for that test.
"""
import argparse
import csv
import json
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'subject')]
from source_frames import Source
from contract import project, require
from perspective_checks import GRID

CORNERS = [0, 4, 24, 20]


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def prepare(part, spec, camera):
    name, x, y, z, pixels, pitch, yaw, roll, _ = spec
    b = part['b']
    air = b['air']
    card = air['card']
    require(b['mode'] == 'pin' and not air['facing'] and air['camera'] == camera,
            '四个字面应复用同一个相机，且方向固定')
    require(name == part['title'] and [card['pitch'], card['yaw'], air['angle']] == [pitch, yaw, roll]
            and card['pivot'] == [.5, .5] and card['wide'] == 1, '指定的固定字面参数不一致')
    s = camera['source']
    pp = np.array([s['width'], s['height']]) / 2
    f0 = camera['frames'][camera['reference'] - s['start']]['f']
    require(len(part['frames']) == len(camera['frames']), '帧数不一致')
    rx, ry, rz = [cv2.Rodrigues(v)[0] for v in np.diag(np.deg2rad([pitch, yaw, roll]))]
    axes = ry @ rx @ rz
    pivot = np.r_[([x, y] - pp) * z/f0, z]
    size = np.array([part['box']['w']/part['box']['h'], 1.]) * (pixels*z/f0)
    world = pivot + ((GRID - .5) * size) @ axes[:, :2].T
    return pivot, axes, size, world, pp


def correction_at(track, frame):
    """Rebuild the source-frame weights independently of the editor."""
    keys = track.get('keys', [])
    defaults = dict(dx=0., dy=0., roll=0., scale=100., pitch=0., yaw=0.)
    hit = next((k for k in keys if k['frame'] == frame), None)
    if hit:
        return {**defaults, **hit}
    anchors = [k for k in keys if k['radius'] > 0]
    weights = []
    for i, k in enumerate(anchors):
        step = 1 if k['frame'] < frame else -1
        width = k['radius'] + 1
        if 0 <= i + step < len(anchors):
            width = min(width, abs(k['frame'] - anchors[i + step]['frame']))
        t = 1 - abs(frame - k['frame']) / width
        if t > 0:
            weights.append((k, t*t*(3 - 2*t)))
    if weights:
        return {name: zero + sum((k.get(name, zero) - zero) * w for k, w in weights)
                for name, zero in defaults.items()}


def correction_matrix(frame, air, pp, pivot):
    """Camera rotation as K R K^-1 followed by two image similarities."""
    lens, layer = [correction_at(air.get(name, {}), frame['frame']) for name in ('lensFix', 'fix')]

    def similarity(key, center):
        angle = np.deg2rad(key['roll'])
        m = cv2.Rodrigues(np.array([0., 0., angle]))[0]
        m[:2, :2] *= key['scale'] / 100
        m[:2, 2] = center - m[:2, :2] @ center + [key['dx'], key['dy']]
        return m

    m = np.eye(3)
    if lens:
        k = np.diag([frame['f'], frame['f'], 1.])
        k[:2, 2] = pp
        rx, ry, _ = [cv2.Rodrigues(v)[0] for v in np.diag(np.deg2rad([lens['pitch'], lens['yaw'], 0.]))]
        m = similarity(lens, pp) @ k @ ry @ rx @ np.linalg.inv(k)
    if layer:
        m = similarity(layer, project(m, [pivot])[0]) @ m
    return m


def geometry(frame, pose, expected, adjustments=None):
    pivot, axes, size, world, pp = expected
    require(pose and pose['frame'] == frame['frame'] and not pose['back'] and not pose['clipped'],
            '本例四字全程在镜头前且有有效正面投影')
    r = np.reshape(frame['r'], (3, 3))
    local = world @ r.T + frame['t']
    require((local[:, 2] > 0).all(), '指定位置经过相机平面')
    uv = pp + local[:, :2] * frame['f'] / local[:, 2:]
    pred = project(np.reshape(pose['matrix'], (3, 3)), GRID)
    if adjustments:
        image = correction_matrix(frame, adjustments, pp, uv[12])
        uv = project(image, uv)
    maximum = np.linalg.norm(pred - uv, axis=1).max()
    require(maximum < 1e-6 and np.max(np.abs(uv[CORNERS] - pose['corners'])) < 1e-6,
            '固定平面正向投影不一致')

    # Backproject observed rays onto the specified plane. Normalise the two
    # edges independently, preserving their signs, and check the full frame.
    if adjustments:
        pred = project(np.linalg.inv(image), pred)
    origin = -r.T @ frame['t']
    rays = np.column_stack(((pred - pp) / frame['f'], np.ones(len(pred)))) @ r
    distance = ((pivot - origin) @ axes[:, 2]) / (rays @ axes[:, 2])
    xyz = origin + distance[:, None] * rays
    edges = xyz[[4, 20]] - xyz[0]
    lengths = np.linalg.norm(edges, axis=1)
    right, down = edges / lengths[:, None]
    normal = np.cross(right, down)
    delta = np.linalg.norm(np.array([right, down, normal]) - axes.T, axis=1).max()
    angle = np.rad2deg(2*np.arcsin(np.clip(delta/2, 0., 1.)))
    center_error = np.linalg.norm(xyz[12] - pivot)
    size_error = np.max(np.abs(lengths/size - 1))
    require(center_error < 1e-8 and angle < 1e-5 and size_error < 1e-8, '逆投影位置、方向或尺寸变化')
    q = uv[CORNERS]
    d = np.linalg.norm(q - np.roll(q, -1, axis=0), axis=1)
    # A large ratio is valid perspective. Record it without a veto.
    ratio = np.max(d/np.roll(d, 2))
    return q, dict(grid_max_px=maximum, center_world=center_error, axes_deg=angle,
                   relative_size_error=size_error, opposite_edge_ratio=ratio)


def locate(glyph, src, shot, corners, box):
    # Glyphs are rasterized at twice native resolution, like the editor's
    # masked composition, without a camera transform, shadow or exposure.
    th, tw = glyph.shape[:2]
    rect = np.array([[-1,-1], [1,-1], [1,1], [-1,1]]) * [box['w'], box['h']] + [tw/2-.5, th/2-.5]
    lo = np.maximum(np.floor(corners.min(0)).astype(int)-14, 0)
    hi = np.minimum(np.ceil(corners.max(0)).astype(int)+14, [shot.shape[1], shot.shape[0]])
    matrix = cv2.getPerspectiveTransform(np.float32(rect), np.float32(corners-lo-.5))
    alpha = cv2.warpPerspective(glyph[:, :, 3], matrix, tuple((hi-lo).tolist()))
    x, y = lo
    xx, yy = hi
    a = src[y:yy, x:xx].astype(np.float32)
    b = shot[y:yy, x:xx].astype(np.float32)
    ink = np.float32(np.median(glyph[glyph[:, :, 3] == 255, :3], axis=0))
    grad = ink-a
    strength = np.maximum(np.sum(grad*grad, axis=2), 2500)
    signal = np.clip(np.sum((b-a)*grad, axis=2)/strength, 0, 1)
    template = np.float32(alpha)/255.
    radius = 8
    score = cv2.matchTemplate(signal, template[radius:-radius, radius:-radius], cv2.TM_CCOEFF_NORMED)
    sy, sx = np.unravel_index(np.argmax(score), score.shape)
    response = float(np.sum(signal*template)/max(1., np.sum(template*template)))

    def peak(v, i):
        if i == 0 or i == len(v)-1:
            return 0.
        a, b, c = v[i-1:i+2]
        denom = c + a - 2*b
        return .5*(a-c)/denom if denom < -1e-8 else 0.

    offset = np.array([sx+peak(score[sy], sx), sy+peak(score[:, sx], sy)])-radius
    return float(score[sy, sx]), float(np.linalg.norm(offset)), response, alpha, lo


def check_background(prefix, camera, plane, split):
    """Cross-check camera motion with a separately tracked static plane.

    Estimate just one inverse-depth plane before split. Only the plane fit
    excludes the tail. The camera and wall tracker see the complete video.
    """
    s = camera['source']
    ref = camera['reference'] - s['start']
    require(plane['source'] == s and plane['reference'] == camera['reference'] and
            ref < split < len(camera['frames']), '平面与相机范围或留出区间不一致')
    pp = np.array([s['width'], s['height']]) / 2
    xy = np.array([project(np.reshape(v['matrix'], (3, 3)), GRID) for v in plane['frames']])
    r = np.array([v['r'] for v in camera['frames']]).reshape(-1, 3, 3)
    t = np.array([v['t'] for v in camera['frames']])
    f = np.array([v['f'] for v in camera['frames']])[:, None, None]
    uv = (xy - pp) / f
    rays = np.column_stack((uv[ref], np.ones(len(GRID))))
    rotated = rays @ r.transpose(0, 2, 1)
    target = uv * rotated[:, :, 2:] - rotated[:, :, :2]
    offset = t[:, None, :2] - t[:, None, 2:] * uv
    coeff = np.einsum('nki,kj->nkij', offset[:split], rays).reshape(-1, 3)
    weight = np.ones_like(target[:split])
    for _ in range(8):
        fit = np.linalg.lstsq(coeff * weight.reshape(-1, 1), (target[:split]*weight).ravel(), rcond=None)[0]
        require(np.min(rays @ fit) > 0, '无法拟合前方背景平面')
        local = rotated / (rays @ fit)[None, :, None] + t[:, None, :]
        pred = pp + local[:, :, :2] * f / local[:, :, 2:]
        delta = pred - xy
        weight = 1 / np.sqrt(1 + (delta[:split]/2)**2)
    error = np.linalg.norm(delta, axis=2)
    with prefix.with_name(prefix.name+'-plane.csv').open('w', encoding='utf-8-sig', newline='') as fp:
        out = csv.writer(fp)
        out.writerow(['frame', 'held_out_for_plane', 'tracked_x', 'tracked_y', 'predicted_x',
                      'predicted_y', 'center_px', 'max_grid_px'])
        for i in range(len(xy)):
            out.writerow([i, i >= split, *xy[i, 12], *pred[i, 12], error[i, 12], error[i].max()])
    print('background held out, grid p50/p95/max', np.percentile(error[split:], [50,95,100]))
    print('center p50/p95/max', np.percentile(error[split:, 12], [50,95,100]))


def check(prefix, source, start, split=None, baseline=None):
    parts = read(prefix.with_name(prefix.name+'-poses.json'))
    specs = read(prefix.with_suffix('.json'))
    require(len(parts) == len(specs) == 4, '需要四个字面')
    if baseline:
        original = read(baseline)
        require(len(original) == len(parts), '原工程字面数不一致')
        for part, raw in zip(parts, original):
            air = {k: v for k, v in part['b']['air'].items() if k not in ('fix', 'lensFix')}
            require({**part['b'], 'air': air} == raw['b'] and part['box'] == raw['box']
                    and part['title'] == raw['title'], '除手动修正外的锚点或字面发生变化')
            for pose, old in zip(part['frames'], raw['frames']):
                if not pose.get('corrected'):
                    require(pose == old, '修正范围外的投影发生变化')
    camera = parts[0]['b']['air']['camera']
    if split is not None:
        check_background(prefix, camera, parts[0]['b']['base']['tracks']['plane'], split)
    targets = [prepare(part, spec, camera) for part, spec in zip(parts, specs)]
    for i, (p, r, *_) in enumerate(targets):
        for q, s, *_ in targets[:i]:
            require(np.linalg.norm(p-q) > 1e-5 and np.linalg.norm(r[:,2]-s[:,2]) > 1e-5,
                    '位置或法向重复')
    glyphs = []
    for i in range(len(parts)):
        data = prefix.with_name(prefix.name+f'-glyph-{i+1}.png').read_bytes()
        glyphs.append(cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED))
    rows = []
    with Source(source) as video, Source(prefix.with_suffix('.mp4')) as movie:
        require(movie.count == len(camera['frames']) and movie.fps == 30 and
                video.fps == camera['source']['fps'] and 0 <= start <= video.count-movie.count,
                '原片范围或成片帧数、帧率不一致')
        require((movie.w, movie.h) == (video.w, video.h) ==
                (camera['source']['width'], camera['source']['height']), '画幅不一致')
        for i, frame in enumerate(camera['frames']):
            require(frame['frame'] == camera['source']['start']+i, '相机帧号跳变')
            src, shot = video[start+i], movie[i]
            for part, target, glyph in zip(parts, targets, glyphs):
                adjustments = part['b']['air'] if baseline else None
                quad, metrics = geometry(frame, part['frames'][i], target, adjustments)
                score, offset, response, alpha, lo = locate(glyph, src, shot, quad, part['box'])
                # Exclude an observation only if the independent template is
                # fully covered by an explicit foreground polygon.
                cover = next((x for x in part['b']['cover'] if x['frame'] == frame['frame']), None)
                outside = alpha.copy()
                if cover:
                    cv2.fillPoly(outside, [np.int32(np.rint(np.array(cover['polygon']) - lo))], 0)
                hidden = not np.any(outside)
                if hidden:
                    require(response < .03, '完全遮挡时检测到字形')
                else:
                    require(score > .4 and offset < 1.5, '字形匹配不足或位置异常，请逐帧复核')
                rows.append(dict(frame=i, source=start+i, camera_frame=frame['frame'], title=part['title'],
                                 **metrics, covered=hidden, correlation=score, ink_response=response,
                                 ink_offset_px=None if hidden else offset))
    with prefix.with_name(prefix.name+'-review.csv').open('w', encoding='utf-8-sig', newline='') as f:
        out = csv.DictWriter(f, fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)
    print('cards', len(rows), 'projection samples', len(rows)*len(GRID))
    print('covered', [(x['title'], x['frame']) for x in rows if x['covered']])
    for key in ['grid_max_px', 'center_world', 'axes_deg', 'relative_size_error',
                'opposite_edge_ratio', 'ink_offset_px']:
        values = [x[key] for x in rows if x[key] is not None]
        print(key, 'n', len(values), 'p95/max', np.percentile(values, [95,100]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('prefix', type=Path)
    parser.add_argument('source', type=Path)
    parser.add_argument('start', type=int, help='原始录屏第一帧，零起点')
    parser.add_argument('--holdout', type=int, help='从此工程帧开始留出背景平面验证段')
    parser.add_argument('--baseline', type=Path, help='手动修正前的四字投影 JSON，用于复算修正及核对原参数')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    check(args.prefix, args.source, args.start, args.holdout, args.baseline)
