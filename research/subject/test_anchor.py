import unittest

import numpy as np

from anchor import components, resolve_seed, suspect, views


class SeedReviewTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((300, 360), bool)
        self.body[102:198, 155:205] = True
        self.box = [121, 90, 239, 210]
        self.merged = self.body.copy()
        self.merged[126:195, 205:280] = True

    def returns(self, mask):
        return [(i, mask.astype(np.float32), .88) for i in [3, 10, 14]]

    def test_require_multiple_times_not_a_vote_per_component(self):
        self.assertTrue(suspect(self.merged, self.box))
        trip = self.returns(self.body)
        self.assertIsNone(resolve_seed(self.merged, self.box, trip[:1]*5))
        self.assertIsNone(resolve_seed(self.merged, self.box, []))
        corrected = resolve_seed(self.merged, self.box, trip)
        np.testing.assert_array_equal(corrected, self.body)
        self.assertTrue(self.merged[167, 274])

    def test_no_switch_to_another_object_or_partial_head(self):
        other = np.roll(self.body, -56, axis=1)
        head = self.body.copy()
        head[128:] = False
        for wrong in [other, head, ~self.body, self.merged]:
            self.assertIsNone(resolve_seed(self.merged, self.box, self.returns(wrong)))
        self.assertIsNone(resolve_seed(self.merged, self.box,
            [(i, self.body.astype(np.float32), .22) for i in range(10)]))

    def test_protect_an_intentionally_small_drag_and_a_disconnected_hand(self):
        self.assertFalse(suspect(self.body, [160, 108, 197, 138]))
        hand = self.body.copy()
        hand[140:161, 130:149] = True
        self.assertIsNone(resolve_seed(hand, self.box, self.returns(self.body)))
        self.assertFalse(suspect(self.body, self.box))
        self.assertFalse(suspect(np.zeros_like(hand), self.box))

    def test_multiple_foreground_components_separate_in_other_frames(self):
        pair = self.body.copy()
        pair[125:185, 225:277] = True
        pair[20:23, 30:35] = True
        parts = list(components(pair))
        self.assertEqual(len(parts), 2)
        np.testing.assert_array_equal(parts[0], self.body)
        self.assertFalse((parts[1] & self.body).any())
        self.assertEqual(len(list(components(pair & ~pair))), 0)

    def test_never_cross_missing_or_absent_tracking_samples(self):
        class Track:
            info = {i: (0, 0, 10, 12, 88, None) for i in range(5, 58)}
        track = Track()
        track.info[22] = (0, 0, 0, 0, 0, None)
        del track.info[45]
        self.assertEqual(sorted(views(track, 30, 30)), [24, 36, 42])
        self.assertEqual(list(views(track, 30, 60)), [42])
        self.assertEqual(list(views(track, 5, 30)), [11, 17])


if __name__ == '__main__':
    unittest.main()
