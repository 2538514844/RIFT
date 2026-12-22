import unittest
from unittest.mock import Mock

import numpy as np

from alpha_codec import unpack_alpha
from edge_modes import align, deburr, finish_edges, guided, process_edges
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
