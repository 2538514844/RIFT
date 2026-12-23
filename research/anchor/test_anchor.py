"""Offline invariants and synthetic motion. No weights, user files or browser required."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

import cv2
import numpy as np

from alpha_codec import pack_alpha
from contract import UNIT, homography, plane, project, resolve, validate
from engines import inside, load_model, optical_flow, seeds, windows
from editor import analyze, Foreground as EditorForeground, local_pin, support
from matte import Matte, background
from motion import check_config, fit, solve
from sign import composite

ROOT = Path(__file__).resolve().parents[2]
RECT = [[36, 30], [272, 30], [272, 208], [36, 208]]


def example(mode='plane'):
    return json.loads((ROOT/'examples'/f'anchor-{mode}.json').read_text())


class Protocol(unittest.TestCase):
    def test_edit_keeps_automatic_track(self):
        for mode in ('pin', 'plane'):
            original = example(mode)
            track = copy.deepcopy(original)
            a, b = resolve(track)
            self.assertFalse(a['edited'])
            self.assertTrue(b['edited'])
            self.assertEqual(track, original)
            self.assertEqual(b['confidence'], original['frames'][1]['confidence'])
            if mode == 'plane':
                p = project(np.array(b['matrix']).reshape(3, 3), UNIT)
                np.testing.assert_allclose(p, original['manual'][0]['corners'])
            else:
                self.assertEqual(b['position'], [328, 181])
                self.assertEqual((b['scale'], b['rotation']), (102, 1))

    def test_bad_tracks(self):
        for mutate in (lambda d: d.update(version='next'), lambda d: d.update(engine='unknown'),
                       lambda d: d.update(mode='pin'), lambda d: d.update(reference=239),
                       lambda d: d['frames'].pop(), lambda d: d['manual'].append(d['manual'][0]),
                       lambda d: d['manual'][0].update(frame=242),
                       lambda d: d['frames'][1].update(frame=240),
                       lambda d: d['frames'][0].update(matrix=[0]*8+[1]),
                       lambda d: d['frames'][1].update(confidence=float('nan')),
                       lambda d: d['frames'][1].update(held=True),
                       lambda d: d['frames'][0].update(occluded=0)):
            data = example()
            mutate(data)
            with self.subTest(mutate=mutate), self.assertRaises(ValueError):
                validate(data)
        for bad in (dict(scale=-1), dict(position=[0., float('inf')]), dict(rotation=True)):
            data = example('pin')
            data['manual'][0].update(bad)
            with self.assertRaises(ValueError):
                validate(data)

    def test_matrix_normalization(self):
        corners = [[-90, 20], [510.75, -4], [421, 175], [14, 180]]
        h = homography(corners)
        self.assertEqual(h[2, 2], 1)
        np.testing.assert_allclose(project(h, UNIT), corners, atol=1e-7)
        for invalid in (RECT[::-1], RECT[:2]+RECT[:2], [RECT[i] for i in (0, 2, 1, 3)]):
            with self.assertRaises(ValueError):
                homography(invalid)
        with self.assertRaises(ValueError):
            project(np.diag([1., 1., -1.]), UNIT)


class Foreground(unittest.TestCase):
    def test_inverse_and_guard(self):
        a = np.zeros((96, 128), np.uint8)
        a[42, 30] = 1
        a[52, 60] = 255
        bg = background(a, 3)
        actual = inside(bg, np.float32([[0, 0], [30, 42], [33, 40], [60, 52],
                                        [128, 0], [-1, 2], [float('nan'), 0]]))
        np.testing.assert_array_equal(actual, [True, False, False, False, False, False, False])
        with self.assertRaisesRegex(ValueError, '背景特征不足'):
            seeds(np.zeros((96, 128, 3), np.uint8), 255*np.ones_like(a), RECT)

    def test_v1_frame_mapping_and_manual_keep(self):
        info = dict(start=8, end=10, width=48, height=24, fps=60)
        raw = np.zeros((24, 48), np.uint8)
        raw[2, 3] = 137
        rows = [dict(source=info, edgeMode='B'), [8, 'auto', .9, pack_alpha(raw)], [9, 'lost', 0, '']]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'v1.jsonl'
            def write(values):
                path.write_text(''.join(json.dumps(r)+'\n' for r in values))
            write(rows)
            keep = [dict(frame=9, polygon=[[10, 5], [30, 5], [30, 19], [10, 19]])]
            m = Matte(path, info, keep)
            np.testing.assert_array_equal(m[8], raw)
            self.assertEqual(m[9][12, 20], 255)
            self.assertFalse(Matte(path, info)[9].any())
            with self.assertRaises(ValueError):
                Matte(path, dict(info, fps=30))
            for values in (rows[:2], [rows[0], rows[2], rows[1]], rows+[rows[2]]):
                write(values)
                with self.assertRaises(ValueError):
                    Matte(path, info)

    def test_soft_occlusion_and_clipping(self):
        raw = np.zeros((80, 80, 3), np.uint8)
        tex = np.full((50, 70, 4), 255, np.uint8)
        alpha = np.zeros((80, 80), np.uint8)
        alpha[:, 30:40] = 128
        alpha[:, 40:] = 255
        quad = [[-10, 10], [60, 10], [60, 60], [-10, 60]]
        result = composite(raw, alpha, tex, plane(quad))
        self.assertEqual(list(result[22, [8, 34, 50, 74], 0]), [255, 127, 0, 0])
        self.assertFalse(raw.any())
        np.testing.assert_array_equal(composite(raw, alpha, tex, plane(np.array(quad)+100)), raw)


class Tracking(unittest.TestCase):
    def setUp(self):
        cv2.setNumThreads(2)
        self.src = dict(width=320, height=240, fps=60, start=100, end=105)
        self.config = dict(source=self.src, region=RECT, reference=102, corners=RECT)
        self.alpha = {n: np.zeros((240, 320), np.uint8) for n in range(100, 105)}
        self.points = np.mgrid[40:275:20, 35:210:20].reshape(2, -1).T.astype(np.float32)

    def test_ransac_and_outliers(self):
        src = self.points
        h = np.array([[1.05, -.1, 9], [.1, 1.04, -7], [.0007, -.0002, 1]])
        dst = project(h, src)
        dst[::4] += 110
        m, report = fit(src, dst, False, 2., np.array(RECT))
        self.assertEqual(report['method'], 'projective')
        np.testing.assert_allclose(project(m, RECT), project(h, RECT), atol=.08)
        self.assertLess(report['confidence'], 1)
        self.assertIsNone(fit(src[:4], dst[:4], False, 2., np.array(RECT)))

    def test_affine_and_bad_request(self):
        class Clip:
            w, h, count, fps = 320, 240, 105, 60
        check_config(self.config, Clip)
        for change in (dict(reference=101.5), dict(crop=[0, 0, 350, 240]),
                       dict(region=RECT[::-1]), dict(source=dict(self.src, fps=30)),
                       dict(position=[5, 8])):
            with self.assertRaises(ValueError):
                check_config(dict(self.config, **change), Clip)
        p = self.points[[0, 3, 7, 26, 60, 81, 92, 103]]
        m, report = fit(p, p+[6, 8], False, 2., np.asarray(RECT))
        self.assertEqual(report['method'], 'affine')
        np.testing.assert_allclose(project(m, RECT), np.array(RECT)+[6, 8])

    def test_pin(self):
        angle = np.deg2rad(15)
        a, b = np.cos(angle)*1.25, np.sin(angle)*1.25
        h = np.array([[a, -b, 10], [b, a, -7], [0, 0, 1.]])
        config = dict(self.config, position=[120, 100])
        del config['corners']
        pairs = {n: (self.points, project(h, self.points)) for n in (100, 101, 103, 104)}
        for engine in ('cotracker3', 'lk'):
            track, _ = solve(engine, config, self.alpha, pairs)
            f = track['frames'][-1]
            np.testing.assert_allclose(f['position'], project(h, [[120, 100]])[0], atol=.01)
            self.assertAlmostEqual(f['scale'], 125, places=3)
            self.assertAlmostEqual(f['rotation'], 15, places=3)
            self.assertEqual(track['frames'][2]['scale'], 100)

    def test_full_occlusion_and_reentry(self):
        p = self.points
        self.alpha[103][:] = 255
        pairs = {100: (p, p-4), 101: (p, p-2), 103: (p[:0], p[:0]), 104: (p, p+4)}
        track, _ = solve('lk', self.config, self.alpha, pairs)
        f = track['frames'][3]
        self.assertTrue(f['held'] and f['occluded'])
        self.assertEqual(f['confidence'], 0)
        self.assertEqual(f['corners'], RECT)
        self.assertFalse(track['frames'][-1]['held'])
        track['manual'] = [dict(frame=103, corners=(np.array(RECT)+3).tolist())]
        self.assertEqual(resolve(track)[3]['corners'][0], [39, 33])

    def test_true_lk_and_inverted_foreground(self):
        img = np.random.default_rng(5987).integers(0, 256, (240, 320, 3), dtype=np.uint8)
        img = cv2.GaussianBlur(img, (5, 5), 1.2)
        frames = {}
        for n, a in self.alpha.items():
            offset = n-102
            frames[n] = np.roll(img, (offset, offset*4), axis=(0, 1))
            left = 110-6*offset
            a[80:140, left:left+56] = 255
            frames[n][a > 0] = (48, 230, 80)
        seeds0 = seeds(frames[102], self.alpha[102], RECT)
        self.assertTrue(inside(background(self.alpha[102]), seeds0).all())
        pairs, _ = optical_flow(frames, self.alpha, self.src, 102, seeds0)
        for n, (_, q) in pairs.items():
            self.assertTrue(inside(background(self.alpha[n]), q).all())
        track, _ = solve('lk', self.config, self.alpha, pairs)
        for i, f in enumerate(track['frames']):
            self.assertFalse(f['held'])
            np.testing.assert_allclose(f['corners'], np.asarray(RECT)+[4*(i-2), i-2], atol=.4)

    def test_missing_model_is_not_flow(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp)/'weights'
            with self.assertRaisesRegex(ValueError, '缺少 CoTracker3'):
                load_model(tmp, bad, 'cuda')
            bad.write_bytes(b'not a real checkpoint')
            with self.assertRaisesRegex(ValueError, '权重校验失败'):
                load_model(tmp, bad, 'cuda')

    def test_editor_both_modes_same_footage(self):
        class Clip(dict):
            w, h, count, fps = 320, 240, 105, 60

        rng = np.random.default_rng(81)
        image = rng.integers(0, 256, (240, 320, 3), dtype=np.uint8)
        clip = Clip((n, np.roll(image, (n-102)*2, axis=1)) for n in self.alpha)
        self.alpha[103][:] = 255
        rows = [[n, pack_alpha(a)] for n, a in self.alpha.items()]
        req = dict(source=self.src, engine='lk', reference=102, region=RECT, alpha=rows)
        events = []
        analyze(clip, req, lambda **e: events.append(e))
        tracks = events[-1]['anchor']
        for mode in ('pin', 'plane'):
            t = tracks[mode]
            self.assertEqual(validate(t)['mode'], mode)
            self.assertTrue(t['frames'][3]['held'])
            self.assertFalse(t['frames'][4]['held'])
        self.assertEqual(tracks['support'][3], [0, 0])
        self.assertEqual(events[-1]['report']['foreground'], 1)
        for alpha in (rows[:-1], rows[::-1], rows[1:]+[rows[0]]):
            with self.assertRaises(ValueError):
                EditorForeground(self.src, alpha)
        with self.assertRaises(ValueError):
            analyze(clip, dict(req, engine='other'))

    def test_editor_local_similarity_and_measured_motion(self):
        p = self.points
        pairs = {n: (p, p+[(n-102)*.25, 0]) for n in (100, 101, 103, 104)}
        measures = support(p, pairs, self.src, 102, RECT)
        self.assertEqual(measures[2][2:], [.25, 0])
        plane_track, _ = solve('lk', self.config, self.alpha, pairs)
        config = dict(self.config, position=[154, 119])
        del config['corners']
        absent = {n: (p[:0], p[:0]) for n in pairs}
        pin, _ = solve('lk', config, self.alpha, absent)
        self.assertTrue(pin['frames'][0]['held'])
        converted = local_pin(pin['frames'][2]['position'], plane_track, self.alpha)
        for item in converted['frames']:
            self.assertFalse(item['held'])
            np.testing.assert_allclose(item['position'], [154+(item['frame']-102)*.25, 119], atol=.001)
            self.assertAlmostEqual(item['scale'], 100, places=3)
            self.assertAlmostEqual(item['rotation'], 0, places=3)

    def test_lk_retries_from_visible_background(self):
        im = np.random.default_rng(44).integers(0, 256, (240, 320, 3), dtype=np.uint8)
        frames = {n: im.copy() for n in self.alpha}
        frames[103][:] = 150
        self.alpha[103][:] = 255
        frames[104] = np.roll(im, 4, axis=1)
        points = seeds(im, self.alpha[102], RECT)
        pairs, _ = optical_flow(frames, self.alpha, self.src, 102, points)
        track, _ = solve('lk', self.config, self.alpha, pairs)
        lost, visible = track['frames'][-2:]
        self.assertTrue(lost['held'] and lost['occluded'])
        self.assertFalse(visible['held'] or visible['occluded'])
        np.testing.assert_allclose(visible['corners'], np.asarray(RECT)+[4, 0], atol=.25)

    def test_temporal_batches(self):
        for seq in (range(776, 834), range(830, 140, -1), range(0, 1)):
            batches = list(windows(seq))
            self.assertEqual([i for batch, skip in batches for i in batch[skip:]], list(seq)[1:])
            self.assertTrue(all(batch[0] == seq[0] and len(batch) <= 88 for batch, _ in batches))


if __name__ == '__main__':
    unittest.main()
