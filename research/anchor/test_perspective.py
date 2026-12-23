"""A pinhole oracle independent of the editor's corner and grid projection code."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contract import UNIT, project
from perspective_checks import check_truth, shape
from plane_card import calibrate, rectangle, upright


ASPECT = 1.9
CARD = np.array([[-.95, -.5], [.95, -.5], [.95, .5], [-.95, .5]])
GRID = np.array([(x, y) for y in np.linspace(-.5, .5, 5) for x in np.linspace(-.95, .95, 5)])
WALL = np.array([(x, y) for x in (-2., -1., 1., 2.) for y in (-1.2, 0., 1.2)])
# Camera center, yaw, focal length in 1920x1080 pixels, partial visibility.
START = ((-.4, .25, -6.), 11., 925., False)
VIEWS = [START, ((.1, .25, -5.), 11., 925., False), ((1., .25, -5.), 11., 925., True),
         ((1., .25, -5.), -18., 925., False), ((1., .25, -5.), -18., 710., False), START]


def camera(points, view):
    (cx, cy, cz), angle, focal, _ = view
    x, y = (points - [cx, cy]).T
    s, c = np.sin(np.deg2rad(angle)), np.cos(np.deg2rad(angle))
    z = -s*x-c*cz
    return np.column_stack((960+focal*(c*x-s*cz)/z, 540+focal*y/z))


def inverse_reference():
    (x, y, z), theta, f, _ = START
    c, s = np.cos(np.deg2rad(theta)), np.sin(np.deg2rad(theta))
    K = np.array([[f, 0., 960], [0., f, 540], [0., 0., 1.]])
    return np.linalg.inv(K @ [[c, 0., -c*x-s*z], [0., 1., -y], [-s, 0., s*x-c*z]])


def verify(corners, truth=None):
    if truth is None:
        truth = [camera(GRID, v) for v in VIEWS]
    return check_truth(corners, truth, 0, [len(corners)-1], inverse_reference(), ASPECT)


class TestPerspective(unittest.TestCase):
    def test_recover_metric_plane(self):
        # Exclude hidden observations. The nominal card size stays fixed through all views.
        output = []
        for v in VIEWS:
            visible = WALL[WALL[:, 0] < 1.5] if v[-1] else WALL
            H = calibrate(visible, camera(visible, v), max_error=.01)
            output.append(project(H, rectangle([0, 0], 1., ASPECT)))
        report = verify(output)
        self.assertTrue(report['passed'])
        self.assertLess(report['peak_px'], .001)

    def test_wrong_trapezoid_follows_perfectly(self):
        wrong = CARD.copy()
        wrong[[1, 2], 1] *= 1.1
        wrong[[0, 3], 1] *= .9
        report = verify([camera(wrong, v) for v in VIEWS])
        self.assertFalse(report['passed'])
        self.assertGreater(report['reference']['angle_deg'], 1.)
        self.assertGreater(report['reference']['right_minus_left_pct'], 20.)
        H = calibrate(WALL, camera(WALL, START), max_error=.01)
        np.testing.assert_allclose(upright(H, camera(wrong, START), ASPECT),
                                   camera(CARD, START), atol=.001)

    def test_aspect_and_rotation(self):
        bad = verify([camera(CARD*[1.04, 1], v) for v in VIEWS])
        self.assertFalse(bad['passed'])
        self.assertAlmostEqual(bad['reference']['aspect_pct'], 4.)
        self.assertLess(shape(rectangle([1, 4], 5, ASPECT, 123), ASPECT)['angle_deg'], 1e-6)

    def test_each_limit_and_missing_evidence(self):
        clean = [camera(CARD, START)]*100
        truth = [camera(GRID, START)]*100
        for frames, error in [([0], 2.1), ([99], 2.1), ([62], 4.1), (range(10, 20), 2.1)]:
            samples = clean.copy()
            for n in frames:
                samples[n] = samples[n]+[error, 0.]
            self.assertFalse(verify(samples, truth)['passed'])
        with self.assertRaises(ValueError):
            verify(clean, truth[:-1])
        damaged = np.array(truth)
        damaged[4, 12, :] = np.nan
        with self.assertRaises(ValueError):
            verify(clean, damaged)

    def test_invalid_geometry(self):
        for a, b in [(UNIT[:3], UNIT[:3]), (UNIT, UNIT[::-1]), (UNIT, UNIT*0),
                     (UNIT, UNIT*[1, 0]), (UNIT, UNIT[[0, 2, 1, 3]])]:
            with self.assertRaises(ValueError):
                calibrate(a, b, max_error=1.)
        inconsistent = camera(WALL, START)
        inconsistent[3] += 25.
        with self.assertRaises(ValueError):
            calibrate(WALL, inconsistent, max_error=1.)
        # A narrow old card fits. Widening it across the horizon must fail.
        H = np.float64([[1, 0, 0], [0, 1, 0], [1, 0, 1]])
        with self.assertRaisesRegex(ValueError, '极点'):
            upright(H, project(H, UNIT), 4.)


if __name__ == '__main__':
    unittest.main()
