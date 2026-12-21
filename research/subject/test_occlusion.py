import unittest

import numpy as np

from occlusion import Support, detached_intruder, resolve_crossing, temporal_support


class CrossingTest(unittest.TestCase):
    def setUp(self):
        self.prob = np.zeros((116, 128), np.float32)
        self.prob[23:93, 30:90] = .94
        self.front = np.zeros(self.prob.shape, bool)
        self.front[:, 45:69] = True
        self.weak = (self.prob > .5) & self.front
        self.support = Support(np.where(self.weak, 0., 6.), np.where(self.weak, .02, .94),
                               np.where(self.weak, 44., 4.))
        self.guess = (self.front, .75, 9200)

    def test_only_confirmed_overlap_is_removed(self):
        before = self.prob.copy()
        result = resolve_crossing(self.prob, self.support, lambda _: [self.guess])
        np.testing.assert_array_equal(self.prob, before)
        np.testing.assert_array_equal(result, self.prob*~self.front)

    def test_targeted_prompts_when_a_grid_misses_the_crossing(self):
        calls = []
        def probe(scale, positive, negative):
            self.assertTrue(all(self.weak[y, x] for x, y in positive))
            self.assertTrue(all(not self.weak[y, x] for x, y in negative))
            calls.append(scale)
            return [(self.front, .54, 5400)]
        result = resolve_crossing(self.prob, self.support, lambda _: [], probe)
        np.testing.assert_array_equal(result, self.prob*~self.front)
        self.assertEqual(calls, [4., 2.4])
        single = lambda scale, *args: [self.guess] if scale == 4. else []
        self.assertIs(resolve_crossing(self.prob, self.support, lambda _: [], single), self.prob)
        self.assertIs(resolve_crossing(self.prob, None, self.fail, self.fail), self.prob)

    def test_local_agreement_needs_motion_and_same_subject_in_a_fresh_pass(self):
        from recheck import detail_parts, recover_detail
        q = self.prob.copy()
        arm = np.zeros_like(self.front)
        arm[45:59, 90:113] = True
        whole = (q > .5) | arm
        views = [q, q, whole.astype(np.float32)]
        self.assertFalse(detail_parts(q, views, []))
        self.assertFalse(detail_parts(q, views, [q]*3))
        pieces = detail_parts(q, views, views)
        self.assertEqual(len(pieces), 1)
        self.assertIs(recover_detail(q, pieces, None, self.fail), q)
        self.assertIs(recover_detail(q, pieces, self.support, lambda _: arm), q)
        self.assertIs(recover_detail(q, pieces, self.support, lambda _: q > .5), q)
        result = recover_detail(q, pieces, self.support, lambda _: whole)
        np.testing.assert_array_equal(result > .5, whole)
        np.testing.assert_array_equal(result[~arm], q[~arm])
        apart = np.roll(whole & arm, 10, 1)
        self.assertFalse(detail_parts(q, [q, q, apart], [q, q, apart]))

    def test_disagreeing_windows_or_internal_limb_cannot_remove_subject(self):
        def one(scale):
            return [self.guess] if scale == 4. else []
        self.assertIs(resolve_crossing(self.prob, self.support, one), self.prob)
        self.assertIs(resolve_crossing(self.prob, self.support,
                      lambda _: [(self.front, .95, int(self.front.sum()))]), self.prob)
        self.assertIs(resolve_crossing(self.prob, None, self.fail), self.prob)
        support = Support(self.support.matches, self.support.membership, self.prob*4.)
        self.assertIs(resolve_crossing(self.prob, support, self.fail), self.prob)

    def test_preserve_visible_edge_but_no_floating_patch_inside(self):
        for sl in (np.s_[45:58, 45:50], np.s_[55:61, 58:62]):
            self.support.membership[sl] = .93
            self.support.matches[sl] = 5.
            self.support.difference[sl] = 4.
        q = resolve_crossing(self.prob, self.support, lambda _: [self.guess])
        self.assertGreater(q[48, 48], .9)
        self.assertEqual(q[57, 60], 0.)

    def test_gap_and_shot_boundary_prevent_temporal_check(self):
        class Map:
            info = {i: (0, 0, 24, 24, 400) for i in range(7)}
            shape = (96, 96)

            def read(_, j, bounds):
                return np.ones((96, 96), np.float32)
        layers = [Map(), Map(), Map()]
        roi = (10, 10, 86, 86)
        frames = [np.zeros((96, 96, 3), np.uint8)]*7
        self.assertIsNone(temporal_support(frames, layers, 1, roi))
        support = temporal_support(frames, layers, 3, roi)
        self.assertEqual(support.membership.shape, (76, 76))
        self.assertGreater(support.matches.mean(), 5.)
        Map.info[4] = (0, 0, 0, 0, 0)
        self.assertIsNone(temporal_support(frames, layers, 3, roi))

    def test_detached_patch_must_reappear_apart_in_neighboring_frames(self):
        body = np.zeros((128, 164), np.float32)
        body[22:106, 34:84] = .94
        both = body.copy()
        both[40:58, 106:124] = .92
        class Layer:
            shape = body.shape
            info = {i: (0, 0, 16, 16, 256) for i in range(5)}

            def read(_, i, roi):
                x, y, r, b = roi
                return body[y:b, x:r]
        layers = [Layer() for _ in range(3)]
        frames = np.zeros((5, 128, 164, 3), np.uint8)
        patch = np.random.default_rng(42).integers(0, 256, (18, 18, 3), np.uint8)
        for i in range(3):
            frames[i, 40:58, 106+i:124+i] = patch
        def run(q=both, reverse=()):
            return detached_intruder(frames, layers, 0, (0, 0, 164, 128), q, [body, q, q], reverse)
        np.testing.assert_array_equal(run(), body)
        self.assertIs(run(reverse=[both]), both)
        touching = both.copy()
        touching[46, 80:110] = .9
        self.assertIs(run(touching), touching)
        thin = both.copy()
        thin[44:58, 106:124] = 0.
        self.assertIs(run(thin), thin)
        Layer.info[1] = (0, 0, 0, 0, 0)
        self.assertIs(run(), both)
        Layer.info[1] = Layer.info[2]
        frames[2] = 0
        self.assertIs(run(), both)


if __name__ == '__main__':
    unittest.main()
