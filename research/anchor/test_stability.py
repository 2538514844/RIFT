"""Independent synthetic regressions for localized and time-compensated registration."""
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent/'subject')]

from contract import project, validate
from editor import air_region, analyze
from engines import optical_flow, seeds
from motion import solve
from stability import Stabilizer
from surface import Surface, estimate, tracking_points


class Clip(dict):
    w, h, fps, count = 640, 360, 60, 400


REGION = [[228, 116], [392, 116], [392, 254], [228, 254]]
SOURCE = dict(width=640, height=360, fps=60, start=10, end=25)
CONFIG = dict(source=SOURCE, reference=16, region=REGION, corners=REGION)


def shifted(x, y=0):
    return np.float64([[1, 0, x], [0, 1, y], [0, 0, 1]])


class Stability(unittest.TestCase):
    def setUp(self):
        cv2.setNumThreads(2)
        self.rng = np.random.default_rng(28)
        self.texture = cv2.GaussianBlur(self.rng.integers(0, 256, (360, 640), np.uint8), (5, 5), .9)
        self.image = cv2.cvtColor(self.texture, cv2.COLOR_GRAY2BGR)
        self.zero = np.zeros_like(self.texture)
        self.indices = range(SOURCE['start'], SOURCE['end'])

    def test_no_lag_on_reversal_or_duplicate_frames(self):
        # Feed deliberately alternating registration errors, including
        # identical input images and an abrupt change of direction.
        offsets = [0, 0, 0, 0, 0, 0, 0, 30, 75, 23, -48, -48, -48, -48, -48]
        stabilizer, poses = Stabilizer(CONFIG), {}
        for n, dx in zip(self.indices, offsets):
            base = shifted(dx)
            pose = base if n == CONFIG['reference'] else base @ shifted((-1)**n*1.4, .4)
            frame = cv2.warpPerspective(self.texture, base, (640, 360))
            stabilizer.observe(n, frame, self.zero, pose)
            if n != CONFIG['reference']:
                poses[n] = pose, dict(fraction=.9, spread=.9)
        self.assertEqual(len(stabilizer.links), len(offsets)-1)
        result = stabilizer.finish(poses)
        errors = []
        for n, dx in zip(self.indices, offsets):
            pose = result[n][0] if n in result else np.eye(3)
            errors.append(project(pose, REGION)-REGION-[dx, 0])
        self.assertLess(np.abs(errors).max(), .9)
        self.assertLess(np.abs(np.diff(errors[:6], axis=0)).max(), .12)
        self.assertLess(np.abs(np.diff(errors[-4:], axis=0)).max(), .12)

    def test_unrelated_cut_and_unobservable_frames_split_support(self):
        stabilizer = Stabilizer(CONFIG)
        blank = self.zero
        for n, gray in enumerate([self.texture, self.texture, np.flipud(self.texture).copy(), blank, self.texture]):
            stabilizer.observe(n, gray, blank, np.eye(3))
        self.assertEqual(list(stabilizer.links), [1])
        stabilizer.observe(5, self.texture, np.full_like(blank, 255), None)
        stabilizer.observe(6, self.texture, blank, np.eye(3))
        self.assertNotIn(6, stabilizer.links)

    def test_wrong_wide_search_hint_retries_local_flow_but_not_a_covered_frame(self):
        frames = Clip((n, np.roll(self.image, (n-16)*3, axis=1)) for n in range(16, 20))
        src = dict(SOURCE, start=16, end=20)
        alpha = {n: self.zero for n in frames}
        alpha[18] = np.full_like(self.zero, 255)
        p = seeds(frames[16], self.zero, REGION)
        with patch('engines.coarse_shift', return_value=np.float32([610., 15.])):
            failed, _ = optical_flow(frames, alpha, src, 16, p, retry=False)
            pairs, _ = optical_flow(frames, alpha, src, 16, p)
        self.assertLess(len(failed[17][0]), 6)
        self.assertEqual(len(pairs[18][0]), 0)
        for n in (17, 19):
            a, b = pairs[n]
            self.assertGreater(len(a), 70)
            np.testing.assert_allclose(np.median(b-a, axis=0), [(n-16)*3, 0], atol=.1)

    def test_only_consistent_magnified_detail_can_refine_a_link(self):
        s = Stabilizer(CONFIG)
        coarse = shifted(.2, -.5)
        mapped = project(coarse, s.quad)
        s.detail.pair = Mock(return_value=shifted(.8, -.2))
        frame = (self.texture, self.zero)
        for left, right, scale in [(None, frame, 2), (frame, None, 2), (frame, frame, .98)]:
            self.assertIs(s.refine_link(coarse, mapped, left, right, scale), coarse)
        s.detail.pair.assert_not_called()
        for scale, fraction in ((1.05, .1), (2.75, .5)):
            link = s.refine_link(coarse, mapped, frame, frame, scale)
            np.testing.assert_allclose(project(link, s.quad), mapped+[.6*fraction, .3*fraction], atol=1e-4)
        for bad in (None, shifted(21, -2), np.zeros((3, 3))):
            s.detail.pair.return_value = bad
            self.assertIs(s.refine_link(coarse, mapped, frame, frame, 2), coarse)

    def test_automatic_search_recovers_pan_from_a_smaller_visible_tile(self):
        frames = Clip({16: self.image, 17: np.roll(self.image, 135, axis=1),
                       18: np.roll(self.image, 145, axis=1)})
        src = dict(SOURCE, start=16, end=19)
        alpha = {16: self.zero, 17: self.zero, 18: np.full_like(self.zero, 255)}
        points = seeds(self.image, self.zero, REGION)

        def hint(prev, current, prev_mask, mask, p):
            return None if len(p) > 50 else np.float32([135., 0.])

        with patch('engines.coarse_shift', side_effect=hint):
            pairs, _ = optical_flow(frames, alpha, src, 16, points, auto_region=True)
        a, b = pairs[17]
        self.assertGreater(len(a), 75)
        np.testing.assert_allclose(np.median(b-a, axis=0), [135, 0], atol=.1)
        self.assertFalse(len(pairs[18][0]))

    def test_zoom_keeps_a_wide_label_stable_during_fast_reversal(self):
        s = Stabilizer(CONFIG)
        s.detail.pair = Mock(wraps=s.detail.pair)
        # Project a label wider than the observed patch. A tiny change in
        # perspective can kick the endpoints while leaving the center steady.
        label = [[185, 121], [436, 121], [436, 240], [185, 240]]
        truth, poses = {}, {}
        motion = [0, 3, 8, 10, 14, 18, 0, -21, -14, -5, 4, 5, 5, 5, 5]
        for n, dx in zip(self.indices, motion):
            k = n-CONFIG['reference']
            zoom = 1+min(abs(k)*.18, .86)
            base = shifted(320+dx, 180) @ np.diag([zoom, zoom, 1]) @ shifted(-320, -180)
            truth[n] = project(base, label)
            pose = base if not k else base @ shifted((-1)**n*.55, -.2)
            frame = cv2.warpPerspective(self.texture, base, (640, 360))
            s.observe(n, frame, self.zero, pose)
            if k:
                poses[n] = pose, dict(fraction=.9, spread=.9)
        self.assertEqual(len(s.links), len(motion)-1)
        self.assertEqual(s.detail.pair.call_count, len(motion)-3)
        tracks = s.finish(poses)
        residual = np.array([project(tracks.get(n, (np.eye(3),))[0], label)-truth[n] for n in self.indices])
        self.assertLess(np.linalg.norm(residual, axis=2).max(), 1.2)
        self.assertLess(np.linalg.norm(np.diff(residual[-4:], axis=0), axis=2).max(), .2)

    def test_planar_texture_with_competing_depth_occlusion_and_reentry(self):
        frames, alpha, observations, truth = Clip(), {}, {}, {}
        p = self.rng.uniform([210, 100], [410, 280], (96, 2)).astype(np.float32)
        for n in self.indices:
            k = n-CONFIG['reference']
            pose = shifted(2.6*k, -.94*k) @ np.float64([
                [1+.002*k, -.001*k, 0], [.0009*k, 1, 0], [.000006*k, -.000004*k, 1]])
            truth[n] = project(pose, REGION)
            im = cv2.warpPerspective(self.image, pose, (640, 360))
            mask = self.zero.copy()
            if n == 20:
                mask[:] = 255
            elif n in (18, 19, 21):
                mask[150:270, 362:433] = 255
            im[mask != 0] = [100, 0, 200]
            alpha[n], frames[n] = mask, im
            q = project(pose, p)+[.85, -.6]+self.rng.normal(0, .14, p.shape)
            q[::4] = p[::4]+[9*k, 23]
            observations[n] = (p[:0], p[:0]) if n == 20 else (p, q)
        breaks = []
        result = estimate(frames, alpha, CONFIG, observations, breaks=breaks)
        track, _ = solve('lk', CONFIG, alpha, observations, result)
        self.assertTrue({20, 21}.issubset(breaks))
        self.assertTrue(any(q and q[1].get('rechecked') for q in result.values()))
        samples = track['frames']
        for item in samples:
            n = item['frame']
            if n == 20:
                self.assertTrue(item['held'] and item['occluded'])
                self.assertEqual(item['corners'], samples[9]['corners'])
            else:
                self.assertFalse(item['held'])
                np.testing.assert_allclose(item['corners'], truth[n], atol=.55)

    def test_blank_or_covered_reference_and_invalid_click(self):
        full = np.full_like(self.zero, 255)
        for mask, image in [(full, self.image), (self.zero, self.image//90)]:
            with self.assertRaisesRegex(ValueError, '没有可跟踪'):
                air_region(image, mask, [230, 145])
        for pt in ([-1, 42], [640, 122], [20, 360], [np.nan, 50], [True, 19], None):
            with self.subTest(pt=pt), self.assertRaises(ValueError):
                air_region(self.image, self.zero, pt)
        with self.assertRaises(ValueError):
            tracking_points(self.image, full, REGION)
        self.assertIsNone(Surface(self.image, full, REGION).align(self.texture, full, np.eye(3)))

    def test_sky_click_tracks_nearby_texture_without_foreground(self):
        spot = [250, 162]
        raw = np.full_like(self.image, 142)
        raw[103:224, 328:490] = self.image[103:224, 328:490]
        # High contrast camera-independent foreground must not become the reference.
        other, mask = raw.copy(), self.zero.copy()
        mask[110:211, 190:304] = 255
        other[mask > 0] = self.image[mask > 0]
        q = air_region(other, mask, spot)
        self.assertGreater(np.mean(q, axis=0)[0], 320)
        frames = Clip((n, np.roll(raw, 2*(n-16), axis=1)) for n in self.indices)
        events = []
        analyze(frames, dict(source=SOURCE, reference=16, region=REGION, spot=spot, engine='lk',
                             alpha=[[n, ''] for n in self.indices]), lambda **e: events.append(e))
        t = events[-1]
        self.assertTrue(t['report']['refined'])
        self.assertEqual(t['report']['foreground'], 0)
        start = t['anchor']['pin']['frames'][6]['position']
        self.assertGreater(start[0], spot[0]+60)
        outer = np.float64(air_region(raw, self.zero, spot))
        inner = np.float64(t['anchor']['plane']['frames'][6]['corners'])
        np.testing.assert_allclose(inner.mean(axis=0), outer.mean(axis=0))
        np.testing.assert_allclose(2*np.ptp(inner, axis=0), np.ptp(outer, axis=0))
        for mode in ('pin', 'plane'):
            track = validate(t['anchor'][mode])
            self.assertFalse(any(p['held'] for p in track['frames']))
        for p in t['anchor']['pin']['frames']:
            np.testing.assert_allclose(np.subtract(p['position'], start), [2*(p['frame']-16), 0], atol=.5)


if __name__ == '__main__':
    unittest.main()
