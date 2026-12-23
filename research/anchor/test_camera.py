"""Independent camera fixtures. Only the tests know the scene and camera motion."""
from pathlib import Path
import sys
import unittest

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contract import project, homography
from perspective_checks import GRID, check_truth
from camera_solve import solve_camera


def path(t, zoom=True, rotation=False):
    x, y = .16*np.sin(2*np.pi*t), .06*np.sin(np.pi*t)
    # Compose two elementary rotations without using the solver.
    rx = np.array([[1., 0, 0], [0., np.cos(y), -np.sin(y)], [0., np.sin(y), np.cos(y)]])
    ry = np.array([[np.cos(x), 0., np.sin(x)], [0., 1., 0.], [-np.sin(x), 0., np.cos(x)]])
    center = np.zeros(3) if rotation else np.array([1.25*np.sin(2*np.pi*t), .33*np.sin(np.pi*t), 1.4*np.sin(np.pi*t)])
    return rx@ry, center, 1.+.22*np.sin(t*np.pi)**2 if zoom else 1.


def camera(xyz, view, size, focal):
    R, c, factor = view
    X, Y, Z = (R@(xyz-c).T)
    return np.column_stack((X/Z, Y/Z))*(factor*focal)+np.array(size)*.5


def sequence(size=(1920,1080), count=51, focal=1260., zoom=True, rotation=False, planar=False,
             noise=.12, seed=2, outliers=True):
    rng = np.random.default_rng(seed)
    uv = rng.uniform([30, 30], np.array(size)-30, (640,2))
    z = np.full(len(uv), 8.) if planar else rng.uniform(4., 14., size=len(uv))
    world = np.column_stack(((uv-np.array(size)*.5)/focal, np.ones(len(uv))))*z[:,None]
    poses = [path(t, zoom, rotation) for t in np.linspace(0., 1., count)]
    data = np.array([camera(world,v,size,focal) for v in poses])
    data[1:] += rng.normal(0., noise, data[1:].shape)
    if outliers:
        data[:, :40] = data[0,:40]
        data[1:, 50:95] += rng.uniform(-100., 100., (count-1,45,2))
        data[count//3:count//2, 100:230] = np.nan
    data[(data<0).any(axis=2) | (data>=size).any(axis=2)] = np.nan
    return data, poses, world



def source(size, n):
    return dict(width=size[0], height=size[1], fps=30, start=7, end=n+7)


def solved_card(model, scale, center, width, aspect, depth):
    s = model['source']
    principal = np.array([s['width'],s['height']])*.5
    offsets = ((GRID[[0,4,24,20]]-.5)*[width,width/aspect]+center-principal)/model['frames'][0]['f']
    X = np.column_stack((offsets, np.ones(4)))*depth/scale
    result = []
    for frame in model['frames']:
        P = X@np.array(frame['r']).reshape(3,3).T+frame['t']
        result.append(principal+P[:,:2]*frame['f']/P[:,2:])
    return result


def compare_solution(model, poses, center, size, focal, world, depth, width, aspect=1.78):
    xyz = np.r_[(np.array(center)-np.array(size)*.5)/focal, 1.]*depth
    card = xyz+np.column_stack(((GRID-.5)*[width, width/aspect]*depth/focal, np.zeros(len(GRID))))
    expected = [camera(card, v, size, focal) for v in poses]
    # Recover the single arbitrary unit only. No rotation, time-varying scale or alignment.
    initial = camera(world,poses[0],size,focal)
    ratios = []
    for x,y,z in model['samples']:
        dist = np.linalg.norm(initial-[x,y],axis=1)
        if dist.min() < .01:
            ratios.append(world[dist.argmin(),2]/z)
    scale = 1 if model['model']=='rotation' else np.median(ratios)
    predicted = solved_card(model,scale,center,width,aspect,depth)
    return check_truth(predicted, expected, 0, [len(poses)-1], np.eye(3), aspect)


class Camera(unittest.TestCase):
    def test_depth_displacements(self):
        for size, focal, zoom, fixed in [((1920,1080),1260.,False,True),
                                          ((1920,1080),1230.,True,False),
                                          ((1080,1620),1780.,True,False),
                                          ((1280,720),840.,False,False)]:
            with self.subTest(size=size,zoom=zoom):
                data,poses,world = sequence(size,focal=focal,zoom=zoom)
                angle = float(np.rad2deg(2*np.arctan(size[0]/(2*focal)))) if fixed else None
                c = solve_camera(data,source(size,len(poses)),7,angle)
                for depth in (6.,10.):
                    result = compare_solution(c,poses,np.array(size)*.5-[125,133],size,focal,world,depth,310.)
                    self.assertTrue(result['passed'],result)

    def test_no_depth_without_parallax(self):
        for kind in ('rotation','plane'):
            data,poses,world = sequence(rotation=kind=='rotation',planar=kind=='plane')
            with self.assertRaises(ValueError):
                solve_camera(data,source((1920,1080),len(poses)),7)

    def test_rotation_is_explicit(self):
        data,poses,world = sequence(zoom=False, rotation=True)
        fov = float(np.rad2deg(2*np.arctan(960/1260)))
        c = solve_camera(data,source((1920,1080),len(poses)),7,fov,True)
        self.assertEqual(c['samples'],[])
        self.assertTrue(all(not any(v['t']) for v in c['frames']))
        result = compare_solution(c,poses,[720,430],(1920,1080),1260.,world,9.,225.)
        self.assertTrue(result['passed'],result)
        with self.assertRaises(ValueError):
            solve_camera(data,source((1920,1080),len(poses)),7,None,True)

    def test_missing_frame_or_cut_is_not_carried(self):
        data,poses,_ = sequence(zoom=False)
        data[28] = np.nan
        with self.assertRaises(ValueError):
            solve_camera(data,source((1920,1080),len(poses)),7)
        data[28] = np.random.default_rng(77).uniform([0.,0.],[1920.,1080.],data[28].shape)
        with self.assertRaises(ValueError):
            solve_camera(data,source((1920,1080),len(poses)),7)


if __name__=='__main__':
    unittest.main()
