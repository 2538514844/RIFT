"""RIFT anchor v1. Geometry uses native source pixels and absolute frame indices."""
import math

import numpy as np


VERSION = 'rift.anchor/1'
UNIT = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float64)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def keys(obj, names):
    require(isinstance(obj, dict) and obj.keys() == set(names.split()), f'字段应为 {names}')


def finite(x):
    return type(x) in (int, float) and math.isfinite(x)


def point(x):
    return isinstance(x, list) and len(x) == 2 and all(map(finite, x))


def project(matrix, points):
    p = np.asarray(points, np.float64)
    q = p @ matrix[:2, :2].T + matrix[:2, 2]
    w = p @ matrix[2, :2] + matrix[2, 2]
    require(np.isfinite(w).all() and (w > 1e-8).all(), '贴面跨过投影极点')
    return q / w[:, None]


def homography(corners):
    """Solve in float64 so even sub-pixel edits survive a JSON round trip."""
    quad = np.asarray(corners, dtype=np.float64)
    require(quad.shape == (4, 2) and np.isfinite(quad).all(), '需要四个有限的平面坐标')
    edges = np.roll(quad, -1, axis=0) - quad
    normal = np.roll(edges, -1, axis=0)
    require((edges[:, 0]*normal[:, 1] - edges[:, 1]*normal[:, 0] > 1e-4).all(),
            '贴面翻转、交叉或退化')
    a = np.column_stack((UNIT, np.ones(4)))
    system = np.zeros((8, 8))
    system[::2, :3] = system[1::2, 3:6] = a
    system[:, 6:] = -np.repeat(UNIT, 2, axis=0) * quad.reshape(-1, 1)
    try:
        m = np.append(np.linalg.solve(system, quad.ravel()), 1.).reshape(3, 3)
    except np.linalg.LinAlgError as e:
        raise ValueError('贴面不可逆') from e
    require(np.isfinite(m).all() and np.allclose(project(m, UNIT), quad, atol=1e-5, rtol=0),
            '贴面不可逆')
    return m


def plane(quad):
    corners = np.round(quad, 4).tolist()
    return dict(corners=corners, matrix=homography(corners).ravel().tolist())


def validate(track):
    keys(track, 'version mode engine source reference frames manual')
    require(track['version'] == VERSION, '不支持此轨迹版本')
    require(track['mode'] in ('pin', 'plane') and track['engine'] in ('lk', 'cotracker3'), '模式或引擎不支持')
    src = track['source']
    keys(src, 'width height fps start end')
    require(all(type(v) is int for v in src.values()) and min(src['width'], src['height']) > 0
            and src['fps'] in (30, 60) and 0 <= src['start'] < src['end'], '原片信息无效')
    start, end = src['start'], src['end']
    ref = track['reference']
    require(type(ref) is int and start <= ref < end, '参考帧越界')
    require(isinstance(track['frames'], list) and len(track['frames']) == end-start
            and isinstance(track['manual'], list), '缺帧或手动关键帧格式错误')
    pin = track['mode'] == 'pin'
    for manual in (False, True):
        previous = start-1
        for item in track['manual' if manual else 'frames']:
            fields = 'frame position scale rotation' if pin else 'frame corners'
            if not manual:
                fields += ' confidence occluded held' + ('' if pin else ' matrix')
            keys(item, fields)
            n = item['frame']
            require(type(n) is int and previous < n < end and (manual or n == previous+1), '帧号重复、缺失或越界')
            previous = n
            if not manual:
                c = item['confidence']
                require(finite(c) and 0 <= c <= 1 and type(item['occluded']) is bool
                        and type(item['held']) is bool and (not item['held'] or c == 0), '帧质量标记无效')
            if pin:
                require(point(item['position']) and finite(item['scale']) and item['scale'] > 0
                        and finite(item['rotation']), '钉点参数无效')
                if n == ref and not manual:
                    require(item['scale'] == 100 and item['rotation'] == 0, '参考钉点变换应为原大、无旋转')
            else:
                q = item['corners']
                require(isinstance(q, list) and len(q) == 4 and all(map(point, q)), '四角格式无效')
                homography(q)
                if not manual:
                    m = item['matrix']
                    require(isinstance(m, list) and len(m) == 9 and all(map(finite, m)) and m[8] == 1
                            and np.allclose(project(np.asarray(m).reshape(3, 3), UNIT), q, rtol=0, atol=1e-4),
                            '矩阵与四角不符')
    return track


def resolve(track):
    """Call once on load. Never mutate model output or hide its quality flags."""
    validate(track)
    edits = {key['frame']: key for key in track['manual']}
    result = []
    for item in track['frames']:
        edit = edits.get(item['frame'])
        sample = {**item, 'edited': edit is not None}
        if edit:
            sample.update(edit)
            if 'corners' in edit:
                sample['matrix'] = homography(edit['corners']).ravel().tolist()
        result.append(sample)
    return result
