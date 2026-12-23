"""Real-shot fixture. Only the calibration command writes placement input."""
import argparse
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import cv2
import numpy as np

from contract import project, require
from perspective_checks import GRID, shape
from plane_card import calibrate, upright
from verify_surface import ROOT, Source, cells, read, reference


SPEC = read(ROOT/'tests/anchor-gate.json')
REF = SPEC['reference']
START = 54486


def gate(image, n):
    key = str(n)
    g = cells(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), SPEC['grid'][key])
    result = {}
    for i, count in enumerate(SPEC['counts'][key]):
        row, g = g[:count], g[count:]
        require(len(row) == count, '门格缺失')
        result.update({(i, j): p for j, p in enumerate(sorted(row, key=lambda p: p[0]))})
    # The last partial row meets the floor and is outside the annotated eight rows.
    require(len(g) == SPEC['counts'][key][-1] and g[:, 1].min() > row[:, 1].max(), '底部残格分组不符')
    return result


def lattice(points, held_out):
    # Fixture only. Every third cell repeats, with a full block period of 16 texels.
    def offset(i):
        return i//3*16 + i%3*5
    keys = [k for k in points if (k[0] % 3 == k[1] % 3 == 0) == held_out]
    return np.float64([[offset(j), offset(i)] for i, j in keys]), np.float64([points[k] for k in keys])


def aspect(shot):
    return shot['bounds']['w']/shot['bounds']['h']


def placement(frame, old):
    i = REF-START
    require(old['mode'] == 'plane' and old['poses'][i]['frame'] == old['reference'], '工程参考帧不符')
    points = gate(frame, REF)
    world, pixels = lattice(points, False)
    require(len(world) == 31, '标定点数量变化')
    H = calibrate(world, pixels, max_error=1.)
    q = upright(H, old['poses'][i]['corners'], aspect(old))
    return dict(reference=old['reference'], timeline=i, corners=q.tolist(), wall=H.tolist(),
                calibration_points=len(world), left_extension_px=float(SPEC['region'][0][0]-q[:, 0].min()))

def matrix(shot, i):
    return np.float64(shot['poses'][i]['matrix']).reshape(3, 3)


def verify(clip, old, new, stability, out):
    require(len(old['poses']) == len(new['poses']) == 138, '工程帧数不符')
    for k in ('automatic', 'bounds', 'manual', 'support', 'refined', 'mode', 'reference'):
        require(old[k] == new[k], '摆放以外的数据发生变化 · '+k)
    require(not new['manual'] and new['mode'] == 'plane', '不得添加手动轨迹')
    i0 = REF-START
    contours, _ = reference(clip, SPEC)
    gates = {int(n): gate(clip[int(n)], int(n)) for n in SPEC['grid']}
    placement_at_ref = placement(clip[REF], old)
    require(np.allclose(placement_at_ref['corners'], new['poses'][i0]['corners'], atol=1e-5, rtol=0),
            '实际摆放与标定结果不同')
    fixed = np.linalg.inv(matrix(old, i0)) @ matrix(new, i0)
    with stability.open(encoding='utf-8-sig', newline='') as stream:
        pairs = {int(float(r['frame'])): r for r in csv.DictReader(stream)}
    require(sorted(pairs) == list(range(1, 138)), '相邻帧记录不全')
    rows = []
    for i, sample in enumerate(new['poses']):
        n = START+i
        require(sample['frame'] == i+105 and not sample['hold'], '片段帧号或保持状态不符')
        difference = project(matrix(old, i) @ fixed, GRID)-project(matrix(new, i), GRID)
        require(abs(difference).max() < 1e-5, '不是同一张固定字牌')
        pair = pairs.get(i, {})
        row = {'工程帧': i, '原片帧': n, '绝对投影真值': '无',
               '成片相邻偏差px': pair.get('film', ''), '三帧反弹px': pair.get('pulse_px', ''),
               '相邻弱参照': pair.get('uncertain', ''), '局部证据': '无格心标注'}
        if n in contours:
            row['局部证据'] = '首行三点'
            for label, shot in [('旧', old), ('新', new)]:
                front = project(np.linalg.inv(matrix(shot, i)), contours[n])*[aspect(shot), 1.]
                a, b = np.linalg.norm(np.diff(front, axis=0), axis=1)
                row[label+'首行右段偏短%'] = round(float(1-b/a)*100, 4)
        if n in gates:
            world, pixels = lattice(gates[n], True)
            require(len(pixels) == 6, '需要六个独立格心')
            wall = calibrate(world, pixels, max_error=1.)
            row['局部证据'] = '六点正视估计'
            if n == REF:
                dev = project(np.array(placement_at_ref['wall']), world)-pixels
                print('6 held-out points, max px', np.linalg.norm(dev, axis=1).max())
            else:
                keys = sorted(gates[REF].keys() & gates[n].keys())
                a, b = (np.array([gates[j][k] for k in keys]) for j in (REF, n))
                transfer = cv2.findHomography(a, b, 0)[0]
                row['跨帧格心数'] = len(keys)
            for label, shot in [('旧', old), ('新', new)]:
                v = shape(project(np.linalg.inv(wall), shot['poses'][i]['corners']), aspect(shot))
                row[label+'右边相对左边高%'] = round(v['right_minus_left_pct'], 4)
                row[label+'正视角差度'] = round(v['angle_deg'], 4)
                row[label+'宽高比误差%'] = round(v['aspect_pct'], 4)
                if n != REF:
                    delta = project(transfer, project(matrix(shot, i0), GRID))-project(matrix(shot, i), GRID)
                    row[label+'网格外推最大差px'] = round(float(np.linalg.norm(delta, axis=1).max()), 4)
            print(i, row)
        rows.append(row)
    for label in ('旧', '新'):
        name = label+'首行右段偏短%'
        values = [row[name] for row in rows if name in row]
        require(len(values) == 20, '首行检查不全')
        print(label, 'signed median, absolute median and max %', np.median(values),
              np.median(np.abs(values)), np.max(np.abs(values)))
    with out.open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ('source', 'old', 'out'):
        parser.add_argument('--'+name, type=Path, required=True)
    parser.add_argument('--check', type=Path, help='新工程回读和成片检查的文件名前缀')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    with Source(args.source) as clip:
        if args.check:
            verify(clip, read(args.old), read(Path(str(args.check)+'-poses.json')),
                   Path(str(args.check)+'-stability.csv'), args.out)
        else:
            data = placement(clip[REF], read(args.old))
            args.out.write_text(json.dumps(data, indent=2), encoding='utf-8')
            print(data)
