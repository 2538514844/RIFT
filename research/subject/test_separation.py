import unittest

import numpy as np

from separation import Memory, choose, gap_ratio, identify, sample_times


class SeparateTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((224, 400), bool)
        self.body[45:179, 150:223] = True
        self.extra = np.zeros_like(self.body)
        self.extra[60:149, 223:281] = True
        self.seed = self.body | self.extra
        self.box = [105, 38, 290, 190]
        self.parts = [self.body, np.roll(self.extra, 78, axis=1)]
        self.prob = [part.astype(np.float32) for part in (self.body, self.extra)]

    def test_return_must_explain_two_objects(self):
        guess = identify(17, self.parts, self.prob, self.seed, self.box)
        self.assertIsNotNone(guess)
        self.assertEqual(guess.frame, 17)
        np.testing.assert_array_equal(guess.seed, self.body)
        np.testing.assert_array_equal(guess.support, self.body)
        # Reordering the labels does not change the selected instance.
        other = identify(17, self.parts[::-1], self.prob[::-1], self.seed, self.box)
        np.testing.assert_array_equal(other.seed, self.body)
        self.assertIsNone(identify(17, self.parts, [self.prob[0], self.prob[1]*0],
                                   self.seed, self.box))
        self.assertIsNone(identify(17, self.parts, [self.prob[0], self.prob[0]],
                                   self.seed, self.box))
        self.assertIsNone(identify(17, self.parts, [p*.55 for p in self.prob],
                                   self.seed, self.box))

    def test_keep_contact_and_ambiguous_frames_out_of_memory(self):
        parts = [self.body, self.extra]
        self.assertLess(gap_ratio(parts, 0), .1)
        self.assertIsNone(identify(17, parts, self.prob, self.seed, self.box))
        guess = identify(17, self.parts, self.prob, self.seed, self.box)
        duplicate = Memory(24, self.body, self.body, 1.)
        self.assertIsNone(choose([guess, guess], self.fail))
        self.assertIsNone(choose([guess, duplicate], self.fail))
        moved = np.roll(self.body, 50, axis=1)
        opposite = Memory(24, moved, self.extra, 1.)
        self.assertIsNone(choose([guess, opposite], self.fail))
        matching = Memory(24, moved, self.body, 1.)
        self.assertIsNone(choose([guess, matching], lambda i, seed: self.extra))
        self.assertIsNone(choose([guess, matching], lambda i, seed: None))
        selected = choose([guess, matching], lambda i, seed: seed)
        self.assertEqual(selected.frame, 17)
        backup = choose([guess, matching], lambda i, seed: None if i == 17 else seed)
        self.assertEqual(backup.frame, 24)

    def test_sampling_stops_at_bounds_and_absence(self):
        class Track:
            info = {i: (0, 0, 16, 29, 90, None) for i in range(5, 65)}
        track = Track()
        track.info[30] = (0, 0, 0, 0, 0, None)
        self.assertEqual(sorted(sample_times(track, 37, 30)), [31, 43, 46, 49, 52, 55])
        self.assertEqual(sorted(sample_times(track, 37, 60)), [49, 55, 61])
        self.assertEqual(sorted(sample_times(track, 8, 60)), [20, 26])


if __name__ == '__main__':
    unittest.main()
