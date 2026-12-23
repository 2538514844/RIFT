"""Check the exported gallery shot against independent camera geometry and decoded ink."""
import argparse
import csv
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contract import homography, project, require
from perspective_checks import GRID, shape

CORNERS = [0, 4, 24, 20]


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def world_points(scene, part, angles=None):
    """The editor supplies the specified size. Only the fixture supplies axes, location and lens."""
    b = part['b']
    aspect = part['box']['w']/part['box']['h']
    down = np.array([0.,1,0])
    if b['mode'] == 'plane':
        center = np.array(scene['wall'])
        right = np.array(scene['right'])
        height = b['wall']['height']*scene['size'][1]
        require(b['wall']['angle'] == 0 and np.allclose(b['wall']['center'], [b['wall']['ratio']/2,.5]),
                '样片要求贴墙字在标尺正中')
    else:
        center = np.array(scene['air'])
        right = np.array([1.,0,0])
        height = b['air']['height']*scene['depth']/scene['camera'][0]['f']
        air = b['air']
        require(not air['facing'] and air['camera']['reference'] == 0, '样片要求固定参考朝向')
        if angles is None:
            require(air['angle'] == 0 and not air.get('card'), '三维字面需要单独指定测试朝向')
        else:
            # Construct one local frame from the experiment inputs. Never
            # infer axes from the editor's projected corners or camera fit.
            card = air['card']
            require([card['pitch'],card['yaw'],air['angle']] == list(angles)
                    and card['wide'] == 1 and card['pivot'] == [.5,.5], '字面参数与指定实验不符')
            rx,ry,rz = [cv2.Rodrigues(v)[0] for v in np.diag(np.deg2rad(angles))]
            right,down = (ry @ rx @ rz).T[:2]
    xyz = center+(GRID[:,:1]-.5)*(height*aspect)*right+(GRID[:,1:]-.5)*height*down
    return xyz, aspect


def expected(camera, xyz):
    local = (xyz-camera['pos'])@np.asarray(camera['rotation']).T
    return local[:,:2]/local[:,2:]*camera['f']+[960.,540.]


def facing_truth(scene, part):
    """Build the quad again in world space using the fixture camera's right and down axes."""
    air = part['b']['air']
    require(air['facing'] and air['angle'] == 0 and air['camera']['reference'] == 0,
            '悬空样片要求整段正对镜头')
    aspect = part['box']['w']/part['box']['h']
    height = air['height']*scene['depth']/scene['camera'][0]['f']
    offsets = (GRID-.5)*[height*aspect, height]
    truth = []
    for camera in scene['camera']:
        right_down = np.asarray(camera['rotation'])[:2]
        xyz = np.asarray(scene['air'])+offsets@right_down
        truth.append(expected(camera, xyz))
    return np.asarray(truth), aspect


def edges(image, corners, size):
    # Pixel centers in the editor are half a pixel from their cell corners.
    w, h = size
    target = np.float32([[0,0],[w,0],[w,h],[0,h]])-.5
    matrix = cv2.getPerspectiveTransform(np.float32(corners)-.5, target)
    front = cv2.warpPerspective(image, matrix, size)
    ink = np.uint8(front.min(axis=2)>217)
    require(ink.mean()>.08,'净片未检出完整亮色字形')
    outline = ink-cv2.erode(ink, np.ones((3,3),np.uint8))
    return outline, cv2.distanceTransform(1-outline, cv2.DIST_L2, cv2.DIST_MASK_PRECISE), front


def check(folder, prefix, facing=False, angles=None):
    scene, parts = read(folder/'truth.json'), read(prefix.with_name(prefix.name+'-poses.json'))
    n = len(scene['camera'])
    require(len(parts)==2 and {p['b']['mode'] for p in parts}=={'pin','plane'}, '需要两个不同模式的字面')
    paths = []
    for part in parts:
        require(len(part['frames'])==n and all(f and f['frame']==i for i,f in enumerate(part['frames'])), '缺帧或错帧')
        if facing and part['b']['mode'] == 'pin':
            truth, aspect = facing_truth(scene, part)
        else:
            xyz, aspect = world_points(scene,part,angles)
            truth = np.asarray([expected(c,xyz) for c in scene['camera']])
        w = round(np.linalg.norm(truth[0,4]-truth[0,0]))
        paths.append((part,aspect,truth,(w,round(w/aspect))))
    shot = cv2.VideoCapture(str(prefix.with_suffix('.mp4')))
    require(abs(shot.get(cv2.CAP_PROP_FPS)-30)<.001,'帧率不符')
    previous = {}
    rows, contact = [], []
    try:
        for i in range(n):
            ok, frame = shot.read()
            require(ok and frame.shape==(1080,1920,3),'净片缺帧或尺寸错误')
            row = {'frame': i}
            cards = []
            for part,aspect,truth,size in paths:
                key = 'wall' if part['b']['mode']=='plane' else 'air'
                pred = np.array(part['frames'][i]['corners'])
                diff = project(homography(pred), GRID)-truth[i]
                ref = truth[i,CORNERS]
                front = project(np.linalg.inv(homography(ref)),pred)*[aspect,1.]
                result = shape(front, aspect)
                row[key+'_max_px'] = float(np.linalg.norm(diff,axis=1).max())
                row[key+'_angle_deg'] = result['angle_deg']
                row[key+'_aspect_pct'] = result['aspect_pct']
                outline, distance, view = edges(frame, ref, size)
                if i==0:
                    previous[key] = outline,distance,diff
                old, dist, motion = previous[key]
                row[key+'_delta_px'] = float(np.linalg.norm(diff-motion,axis=1).max())
                row[key+'_edge_p95_px'] = float(np.percentile(np.r_[distance[old>0],dist[outline>0]],95))
                previous[key] = outline,distance,diff
                cards.append(cv2.resize(view,(round(144*aspect),144),interpolation=cv2.INTER_AREA))
            if i in (0,27,54,80,n-1):
                contact.append(np.hstack(cards))
            rows.append(row)
        require(not shot.read()[0], '净片存在额外帧')
    finally:
        shot.release()
    ok, encoded = cv2.imencode('.png', np.vstack(contact))
    require(ok, '无法编码正视对照图')
    prefix.with_name(prefix.name+'-front.png').write_bytes(encoded.tobytes())
    with prefix.with_name(prefix.name+'-review.csv').open('w',encoding='utf-8-sig',newline='') as out:
        writer=csv.DictWriter(out,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    for key in list(rows[0])[1:]:
        v = np.array([r[key] for r in rows])
        p95, peak = np.percentile(v,[95,100])
        print(key,'p95',round(p95,4),'max',round(peak,4),'at',v.argmax(),'return',round(v[-1],4))
        if key.endswith('_max_px'):
            require(p95<=2 and peak<=4 and max(v[0],v[-1])<=2, '投影超差')
        elif key.endswith('_angle_deg'):
            require(peak<=1,'正视角度超差')
        elif key.endswith('_aspect_pct'):
            require(peak<=2,'正视比例超差')


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('prefix', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--facing', action='store_true', help='悬空字面使用独立真值相机的朝向')
    mode.add_argument('--angles', nargs=3, type=float, metavar=('X','Y','Z'), help='独立指定固定朝向，单位为度')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    check(args.folder,args.prefix,args.facing,args.angles)
