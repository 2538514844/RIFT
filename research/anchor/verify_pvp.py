"""Independent checks on the PVP example. Test marks never enter the tracking process."""
import argparse
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent/'subject')]

import cv2
import numpy as np
from contract import homography, require, resolve
from matte import Matte
from sign import composite
from source_frames import Source


def read(path):
    return Path(path).read_text(encoding='utf-8-sig')


def measure(track, points):
    reference = track['frames'][track['reference']-track['source']['start']]
    inv = np.linalg.inv(homography(reference['corners']))
    origin, *marks = points['samples'][0]
    require(origin == points['reference'] == track['reference'], '标注不是同一参考帧')
    probes = np.float64(marks)[:, None]
    frames = resolve(track)
    distances = []
    for n, *target in points['samples'][1:]:
        frame = frames[n-track['source']['start']]
        h = np.array(frame['matrix']).reshape(3, 3) @ inv
        projected = cv2.perspectiveTransform(probes, h)[:, 0]
        distances.extend(np.linalg.norm(projected-target, axis=1))
    return np.percentile(distances, [50, 90, 100]).round(3).tolist()


def inspect(args):
    job = json.loads(read(ROOT/'examples/anchor-pvp.json'))
    source, folder = job['source'], args.out
    alpha = Matte(args.matte, source, job['foreground'])
    points = json.loads(read(ROOT/'tests/anchor-wall-points.json'))
    code = read(folder/'index.html').split('const data = ', 1)[1].split(';\n', 1)[0]
    payload = json.loads(code)
    require(source == payload['source'], '网页原片信息不符')
    for engine in ('cotracker3', 'lk'):
        track = json.loads(read(folder/(engine+'.json')))
        samples = resolve(track)
        require(track['source'] == source and engine == track['engine']
                and samples == payload['tracks'][engine], '网页和轨迹文件不一致')
        errors = measure(track, points)
        print(engine, 'wall errors (px, median / P90 / max)', errors)
        require(not any(f['held'] for f in samples), '样片有未定位帧')
        require(errors[0] < 6 and errors[-1] < 12, '抽查墙纹误差超出当前样片基线')
    verify_movies(args.source, folder, source, alpha, payload)


def verify_movies(path, folder, source, alpha, payload):
    start = source['start']
    count = source['end']-start
    tex = cv2.imread(str(folder/'rift.png'), cv2.IMREAD_UNCHANGED)
    require(tex is not None and tex.shape[2] == 4, '发光贴图丢失')
    errors = []
    covered, foreground = 0, 0
    with (Source(path) as raw, Source(folder/'source.mp4') as preview,
          Source(folder/'RIFT-wall-60.mp4') as full, Source(folder/'RIFT-wall.mp4') as slow):
        for movie, fps in ((preview, 60), (full, 60), (slow, 30)):
            require((movie.w, movie.h, movie.count, movie.fps) == (1920, 1080, count, fps),
                    '视频时长、帧率或尺寸不符')
        for i, frame in enumerate(payload['tracks']['cotracker3']):
            n = start+i
            original = raw[n]
            a = alpha[n]
            rect = payload['crops'][i]
            if rect:
                x, y, w, h = rect
                sl = np.s_[y:y+h, x:x+w]
                crop = cv2.imread(str(folder/'fg'/f'{n}.png'), cv2.IMREAD_UNCHANGED)
                require([x, y, w, h] == list(cv2.boundingRect(a))
                        and np.array_equal(crop[:, :, 3], a[sl])
                        and np.array_equal(crop[:, :, :3], original[sl]), '网页前景与原片不同步')
                foreground += 1
            else:
                require(not a.any(), '网页前景缺帧')
            expected = composite(original, a, tex, frame)
            top = composite(original, np.zeros_like(a), tex, frame)
            protected = a == 255
            require(not np.any((a == 255) & np.any(original != expected, axis=2)), '发光穿过实心前景')
            if np.any(protected & (cv2.absdiff(original, top).max(axis=2) > 64)):
                covered += 1
            roi = cv2.boundingRect(np.float32(frame['corners']))
            x, y, w, h = roi
            sl = np.s_[max(0, y):y+h, max(0, x):x+w]
            require(np.count_nonzero(cv2.absdiff(expected[sl], original[sl]) > 80) > 1000,
                    f'第 {n} 帧未见文字')
            errors.append([np.mean(cv2.absdiff(preview[i], original)),
                           np.mean(cv2.absdiff(full[i][sl], expected[sl])),
                           np.mean(cv2.absdiff(slow[i][sl], expected[sl]))])
    peaks = np.max(errors, axis=0)
    print('native frames', count, 'foreground crops', foreground, 'strong occlusion frames', covered)
    print('worst single-frame MAE (preview, full ROI, slow ROI)', np.round(peaks, 3).tolist())
    require(covered > 0 and np.all(peaks < 7), '验收片缺少前景遮挡或与无损合成不符')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='核对同源逐帧合成及独立墙面标记')
    for arg in ('source', 'matte', 'out'):
        parser.add_argument('--'+arg, type=Path, required=True)
    cv2.setNumThreads(2)
    inspect(parser.parse_args())
