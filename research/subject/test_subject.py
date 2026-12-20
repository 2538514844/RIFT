import unittest

import numpy as np

from measure import patch_budget, patch_region
from probe import cutout, seeds
from rank import rank


class SubjectTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((75, 120), bool)
        self.body[14:65, 20:53] = True
        self.part = self.body.copy()
        self.part[25:] = False
        self.point = (28, 20)

    def test_selected_pixels_keep_source_colors(self):
        image = np.full((*self.body.shape, 3), (10, 200, 30), np.uint8)
        layer = cutout(image, self.body)
        np.testing.assert_array_equal(layer[self.body, :3], image[self.body])
        self.assertTrue((layer[self.body, 3] == 255).all())
        self.assertFalse(layer[~self.body].any())
        self.assertFalse(cutout(image, None).any())

    def test_isolated_points_and_duplicate_suppression(self):
        unrelated = np.roll(self.body, 60, axis=1)
        masks = [self.body, self.part, unrelated, self.body.copy()]
        probes = seeds(masks, self.point)
        self.assertEqual(len(probes), 2)
        for i, x, y in probes:
            self.assertTrue(masks[i][y, x])
            self.assertTrue(masks[i][20, 28])

    def test_verified_whole_can_outrank_confident_part(self):
        groups = ['full', 'medium', 'close', 'reverse', 'pair']
        idx, _ = rank([self.part, self.body] * 5, [0.95, 0.4] * 5,
                      [g for g in groups for _ in range(2)], self.point, [False] * 10)
        self.assertEqual(idx % 2, 1)

    def test_empty_and_off_target_candidates(self):
        masks = [np.zeros_like(self.body), np.roll(self.body, 60, axis=1)]
        best, _ = rank(masks, [1., 1.], ['full', 'pair'], self.point, [False] * 2)
        self.assertIsNone(best)

    def test_patch_selection_independent_of_label(self):
        a, cover, bound = patch_budget(self.part, self.body, radius=2)
        b, _, _ = patch_budget(self.part, self.part, radius=2)
        self.assertEqual(a, b)
        self.assertLess(cover, 1.)
        self.assertLess(bound, 1.)
        more, c, _ = patch_budget(self.part, self.body, radius=2, alternative=self.body)
        self.assertGreater(more, a)
        self.assertEqual(c, 1.)

    def test_matched_spends_same_blocks_on_boundary(self):
        body = self.body[:72]
        other = np.roll(body, 60, axis=1)
        combined = patch_region(body, 2, other)
        matched = patch_region(body, 2, other, matched=True)
        self.assertEqual(combined.sum(), matched.sum())
        self.assertTrue(combined[40, 100])
        self.assertFalse(matched[40, 100])


if __name__ == '__main__':
    unittest.main()
