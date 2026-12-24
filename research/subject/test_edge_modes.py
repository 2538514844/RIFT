import unittest
from unittest.mock import Mock

import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from edge_modes import align, deburr, finish_edges, guided, process_edges, refine_coverage
from engine import validate_request
from finish import Finish
from matte_prior import MattePrior


class EdgeModeTest(unittest.TestCase):
    def setUp(self):
        self.prob = np.zeros((79, 107), np.float32)
        self.prob[:, :60] = 1
        self.prob[:, 60] = .5
        self.bg, self.fg = np.float32([48, 199, 164]), np.float32([233, 116, 76])
        self.frame = np.rint(self.bg+self.prob[..., None]*(self.fg-self.bg)).astype(np.uint8)

    def test_a_uses_source_color_and_never_calls_vitmatte(self):
        forbidden = Mock()
        forbidden.estimate.side_effect = AssertionError('unexpected ViTMatte')
        before = self.prob.copy()
        alpha, tint = process_edges(self.frame, self.prob, 'A', forbidden)
        self.assertLess(abs(int(alpha[32, 60])-128), 6)
        self.assertTrue(np.all(alpha[:, :40] == 255))
        self.assertTrue(np.all(alpha[:, 80:] == 0))
        self.assertFalse(forbidden.estimate.called)
        np.testing.assert_array_equal(self.prob, before)
        # The same alpha on flat RGB has no color edge to align to.
        flat = guided(self.frame*0, self.prob)
        self.assertGreater(alpha[32, 59]/255, flat[32, 59]+.2)
        delta = tint[32, 60, ::-1].astype(int)
        clean = self.frame[32, 60]+np.where(delta, delta-128, 0)
        self.assertLess(np.linalg.norm(clean-self.fg), 10)

    def test_thin_projection_survives_on_flat_background(self):
        self.prob[34, 60:101] = 1
        self.assertLessEqual(np.max(abs(deburr(self.prob)-self.prob)), 6/255+1e-6)
        alpha, _ = process_edges(self.frame*0, self.prob, 'A')
        self.assertTrue(np.all(alpha[34, 60:101] > 160))

    def test_b_only_sends_six_pixel_band_even_with_uncertain_tails(self):
        estimator = MattePrior(None, 'cpu')
        estimator.predict = Mock(return_value=self.prob.copy())
        soft = self.prob*.6+.2
        alpha, tint = process_edges(self.frame, soft, 'B', estimator)
        image, tri = estimator.predict.call_args.args
        np.testing.assert_array_equal(image, self.frame)
        self.assertTrue((tri[:, :58] == 255).all())
        self.assertTrue((tri[:, 58:64] == 128).all())
        self.assertTrue((tri[:, 64:] == 0).all())
        self.assertLess(abs(int(alpha[32, 60])-128), 6)
        self.assertTrue(tint[32, 60].any())
        with self.assertRaises(ValueError):
            process_edges(self.frame, soft, 'B')

    def test_odd_crop_has_no_tile_seam(self):
        rng = np.random.default_rng(11)
        frame = rng.integers(0, 256, (41, 789, 3), np.uint8)
        p = rng.random(frame.shape[:2], dtype=np.float32)
        expected = p+np.clip(.85*(guided(frame, p)-p), -.28, .28)
        np.testing.assert_allclose(align(frame, p, .85), expected, atol=2e-6)

    def test_edge_estimate_cannot_flip_a_pixel_or_create_a_halo_in_flat_alpha(self):
        levels = np.arange(256, dtype=np.float32)[None, :]/255
        for guess in (np.zeros_like(levels), np.ones_like(levels), 1-levels):
            adjusted = refine_coverage(levels, guess)
            np.testing.assert_array_equal(adjusted >= .5, levels >= .5)
        for value in (0., .25, .7, 1.):
            p = np.full_like(self.prob, value)
            np.testing.assert_array_equal(refine_coverage(p, 1.-p), p)
            weaker = np.full_like(p, .51 if value >= .5 else .49)
            np.testing.assert_array_equal(refine_coverage(p, weaker), p)
            sharp = (p >= .5).astype(np.float32)
            np.testing.assert_array_equal(refine_coverage(p, sharp), sharp)

    def test_edge_estimator_cannot_cut_a_thin_grip_or_fill_an_occlusion(self):
        p = self.prob.copy()
        p[45, 60:97] = .86
        p[39:52, 30:33] = 0.
        p[3:9, 101:104] = 1.
        for value in (0., 1.):
            model = Mock()
            model.estimate.return_value = np.full_like(p, value)
            for mode in ('A', 'B'):
                alpha, _ = process_edges(self.frame, p, mode, model)
                np.testing.assert_array_equal(alpha >= 128, p >= .5)
                self.assertTrue(np.all(alpha[12:30, 77:] == 0))
                self.assertTrue(np.all(alpha[12:30, :48] == 255))

    def test_apply_uses_resolved_contours_even_when_the_reference_disagrees(self):
        base = np.zeros_like(self.prob, dtype=np.uint8)
        base[31:73, 33:62] = 255
        base[50:58, 42:59] = 0
        base[48, 62:78] = 193
        full = base.copy()
        full[43:55, 77] = 255
        full[44, 78:107] = 160
        for mode in ('A', 'B', 'AB'):
            events = []
            req = dict(w=107, h=79, first=40, last=42, origin=41, edgeMode=mode)
            job = Finish(req, '.', lambda **e: events.append(e))
            job.source = [self.frame, self.frame, None]
            job.tracks = [None, None]
            job.estimator = Mock(tiles=0)
            job.estimator.estimate.side_effect = lambda image, tri, fallback: 1.-fallback
            job.record(0, 'review', 63, pack_alpha(base), '')
            job.record(1, 'anchor', 100, pack_alpha(base), pack_alpha(full))
            job.record(2, 'lost', 0, '', '')
            job.apply({'seconds': 0})
            rows = [e for e in events if 'sample' in e]
            self.assertEqual([r['sample'][:3] for r in rows],
                             [[40, 'review', 63], [41, 'anchor', 100], [42, 'lost', 0]])
            self.assertEqual(rows[2]['sample'][3], '')
            for event, expected in zip(rows[:2], (base, full)):
                for name in (['detail', 'edgeB'] if mode == 'AB' else ['detail']):
                    layer = event[name]['layers'][0]
                    np.testing.assert_array_equal(unpack_alpha(layer['base'], base.shape), expected)
                    code = layer.get('auto', layer['base'])
                    np.testing.assert_array_equal(unpack_alpha(code, base.shape) >= 128, expected >= 128)
                    if name == 'detail':
                        self.assertEqual(code, event['sample'][3])

    def test_video_only_and_shared_soft_base(self):
        req = dict(w=107, h=79, fps=60, nativeFrames=80, origin=41, first=41, last=43,
                   point=[20, 40], edgeMode='AB')
        validate_request(req)
        for patch in [dict(edgeMode='C'), dict(last=41), dict(polish=[])]:
            with self.assertRaises(ValueError):
                validate_request({**req, **patch})
        events = []
        job = Finish(req, '.', lambda **e: events.append(e))
        job.source = [self.frame, self.frame, None]
        job.estimator = MattePrior(None, 'cpu')
        job.estimator.predict = Mock(return_value=self.prob.copy())
        maps = Mock(shape=self.prob.shape, info={i:(0, 0, 61, 79, 4740, None) for i in (0, 1)})
        maps.crop.return_value = (0, 0, self.prob)
        job.record(0, 'anchor', 100, 'unused', '')
        job.record(1, 'auto', 80, 'unused', '')
        job.record(2, 'lost', 0, '', '')
        finish_edges(job, maps, {'seconds': 0})
        rows = [e for e in events if 'sample' in e]
        self.assertEqual(maps.crop.call_count, 2)
        self.assertEqual([e['sample'][0] for e in rows], [41, 42, 43])
        for e in rows[:2]:
            layer = e['detail']['layers'][0]
            self.assertEqual(layer['base'], e['edgeB']['layers'][0]['base'])
            np.testing.assert_array_equal(unpack_alpha(layer['base'], maps.shape), np.rint(255*self.prob))
        self.assertEqual(rows[-1]['sample'], [43, 'lost', 0, ''])
        self.assertEqual(rows[-1]['detail'], rows[-1]['edgeB'])
