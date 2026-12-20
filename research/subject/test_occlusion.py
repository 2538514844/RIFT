import unittest

import numpy as np

from occlusion import Support, resolve_crossing, temporal_support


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


if __name__ == '__main__':
    unittest.main()
