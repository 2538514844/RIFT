import unittest

import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from engine import validate_request
from background import align, remove_background
from resolve import (Check, competitor_votes, consensus, cut_points, edge_alpha, reverse_intervals,
                     usable_range)


class AlphaTest(unittest.TestCase):
    def test_javascript_vector(self):
        a = np.uint8([[0, 3, 44, 255, 255], [0, 255, 1, 128, 254]])
        self.assertEqual(pack_alpha(a), 'AQUDLAAEAQIABwGA/g==')
        self.assertTrue(np.array_equal(a, unpack_alpha(pack_alpha(a), a.shape)))

    def test_cropped_roundtrip_and_bounds(self):
        rng = np.random.default_rng(42)
        for h, w, x, y in [(32, 24, 0, 0), (1080, 1920, 1859, 873), (2160, 3840, 3509, 1912)]:
            alpha = np.zeros((h, w), np.uint8)
            tile = alpha[y:, x:]
            tile[:] = rng.choice([0, 0, 255, 255, 1, 254, 44], size=tile.shape)
            tile[-1, -1] = 15
            code = pack_alpha(tile, (x, y), alpha.shape)
            self.assertTrue(np.array_equal(unpack_alpha(code, alpha.shape), alpha))
            self.assertEqual(code, pack_alpha(alpha))
        with self.assertRaises(ValueError):
            pack_alpha(np.ones((4, 4), np.uint8), (2, 1), (4, 6))
        for code in ['!', 'AAI=', 'AAIAAg==', 'AAMA', 'AAH/']:
            with self.assertRaises(ValueError):
                unpack_alpha(code, (0, 2) if code == 'AAI=' else (2, 2))

    def test_edge_preserves_interior_and_source(self):
        color = np.zeros((440, 44, 3), np.uint8)
        color[:, :22] = 255
        color[:, 22] = 92
        src = color.copy()
        p = np.zeros((440, 44), np.float32)
        p[:, :22] = 1
        a = edge_alpha(color, p)
        self.assertTrue(np.all(a[:, 22] > 45) and np.all(a[:, 22] < 130))
        self.assertTrue(np.all(a[:, :21] == 255) and np.all(a[:, 23:] == 0))
        self.assertTrue(np.array_equal(src, color))
        self.assertTrue(np.array_equal(a, edge_alpha(color.astype(np.uint16)*257, p)))
        self.assertEqual(edge_alpha(color, p*0).sum(), 0)
        self.assertEqual(edge_alpha(color, p*0+1).min(), 255)


class TrackingTest(unittest.TestCase):
    def test_texture_gate_protects_flat_foreground(self):
        image = np.zeros((90, 90, 3), np.uint8)
        p = np.ones((90, 90), np.float32)
        distance = np.full((90, 90), 255, np.float32)
        distance[25:60, 25:60] = 0
        self.assertIs(remove_background(p, image, distance), p)
        image[::2] = 200
        filtered = remove_background(p, image, distance)
        self.assertGreater(filtered.sum(), 6000)
        self.assertEqual(filtered[40, 40], 0.)
        self.assertEqual(filtered[70, 40], 1.)
        self.assertIsNone(align(([], None), ([], None)))

    def test_check_protocol(self):
        req = dict(w=1920, h=1080, fps=60, nativeFrames=416, first=174, last=413, origin=282,
                   box=[935, 385, 1180, 625])
        self.assertEqual(validate_request(req), req)
        for patch in [dict(origin=True), dict(unknown=1), dict(first=300), dict(last=416),
                      dict(box=[1, 1, 2, 2]), dict(point=[1000, 480]), dict(fps=59),
                      dict(box=[20., 25., 33., 45.]), dict(w=8192, h=8192)]:
            with self.assertRaises(ValueError):
                validate_request({**req, **patch})
        del req['box']
        validate_request({**req, 'point': [0, 5]})
        for patch in [dict(point=[1920, 20]), dict(alpha=''), dict(point=[False, 1])]:
            with self.assertRaises(ValueError):
                validate_request({**req, **patch})

    def test_short_section_in_a_long_original(self):
        req = dict(w=1920, h=1080, fps=60, nativeFrames=120057,
                   first=35610, last=35849, origin=35718, box=[935, 385, 1180, 625])
        self.assertEqual(validate_request(req), req)
        validate_request({**req, 'last': req['first']+35999})
        with self.assertRaises(ValueError):
            validate_request({**req, 'last': req['first']+36000})

    def test_return_never_crosses_prompt_or_absence(self):
        ok = Check(200, 1, 1, 8, 1)
        risk = Check(120, .5, .4, 1, .6)
        gap = Check(0, 0, 0, -6, 0)
        checks = {i: ok for i in range(40)}
        checks[12] = checks[24] = checks[27] = risk
        self.assertEqual(reverse_intervals(checks, 18, 30), [(28, 24), (11, 12)])
        checks[13] = checks[26] = gap
        self.assertEqual(reverse_intervals(checks, 18, 30), [(28, 27), (11, 12)])

    def test_scene_change_and_flash(self):
        class Clip(list):
            @property
            def count(self):
                return len(self)
        a = np.zeros((48, 80, 3), np.uint8)
        b = a + 246
        cuts = cut_points(Clip([a, a, b, a, a, b, b, b, b, a, a]))
        self.assertEqual(cuts, {5, 9})
        self.assertEqual(usable_range(cuts, 7, 11), (5, 8))
        self.assertEqual(usable_range(cuts, 3, 11), (0, 4))

    def test_preserve_disconnected_part_and_reject_unrelated_reverse(self):
        q = np.zeros((60, 120), np.float32)
        q[20:40, 50:70] = 1
        q[22:25, 82:85] = 1
        wrong = np.roll(q, 45, axis=1)
        self.assertTrue(np.array_equal(consensus([q, q], [wrong, wrong]) > .5, q > .5))
        self.assertIsNone(competitor_votes([(q > .5, .9)]*4, q))
        q[24:27, 50:70] = .57
        m = np.zeros_like(q, bool)
        m[0:27, :50] = True
        m[24:27, 50:70] = True
        self.assertIsNone(competitor_votes([(m, .81)], q))
        self.assertTrue(np.array_equal(competitor_votes([(m, .81), (m, .82)], q), m))


if __name__ == '__main__':
    unittest.main()
