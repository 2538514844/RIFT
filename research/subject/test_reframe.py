import unittest

import numpy as np

from reframe import (
    Evidence, Proposal, accepts, component_at, extent, frame_box, locate,
    measure, probe, queries, reframe, central_proposal, confirms_center,
)


class ReframeTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((128, 160), bool)
        self.body[37:98, 68:96] = True
        self.box = [26, 10, 141, 116]
        self.good = Evidence(.93, .94, 1., .32)
        self.weak = Evidence(.34, .51, .93, .23)

    def test_loose_drag_recovers_object_over_surrounding_background(self):
        # More guesses of a high-scoring background do not constitute
        # independent support when they all originate at the same point.
        wall = np.zeros_like(self.body)
        wall[5:54, 2:63] = True
        guesses = [(wall, (0, 0, 160, 128), 3, .98)]*12
        guesses.extend((self.body, (0, 0, 160, 128), p, .83) for p in (0, 1, 3))
        guesses.append((self.body[5:121, 19:149], (19, 5, 130, 116), 0, .79))
        result = locate(self.body.shape, self.box, guesses)
        self.assertEqual((result.support, result.views), (3, 2))
        np.testing.assert_array_equal(result.mask, self.body)
        self.assertTrue(accepts(wall, self.weak, result.mask, self.body, self.good))
        self.assertFalse(accepts(wall, self.good, result.mask, self.body, self.good))
        self.assertFalse(accepts(wall, self.weak, result.mask, self.body, self.weak))

    def test_never_select_enclosing_image_over_repeated_inner_object(self):
        entire = np.ones_like(self.body)
        entire[self.body] = False
        candidates = [(entire, (0, 0, 160, 128), i, .96) for i in range(6)]
        candidates += [(self.body, (0, 0, 160, 128), i, .97) for i in (0, 1, 3)]
        chosen = locate(self.body.shape, [0, 0, 160, 128], candidates)
        np.testing.assert_array_equal(chosen.mask, self.body)
        self.assertIsNone(locate(self.body.shape, self.box, []))

    def test_automatic_points_are_separate_and_clipped_masks_are_skipped(self):
        points = []
        class Sam:
            def set_image(_, tile):
                _.shape = tile.shape[:2]

            def predict(_, point_coords, point_labels, multimask_output):
                points.extend(point_coords)
                n = len(point_coords)
                assert point_coords.shape == (n, 1, 2) and point_labels.shape == (n, 1)
                h, w = _.shape
                masks = np.zeros((n, 3, h, w), bool)
                masks[:, 0, :h//2, :w//2] = True
                masks[:, 1, 3:h//2, 4:w//2] = True
                return masks, np.tile([.85, .86, np.nan], (n, 1)), None
        image = np.zeros((*self.body.shape, 3), np.uint8)
        box = [69, 42, 91, 67]
        candidates = list(probe(Sam(), image, box))
        self.assertEqual(len(queries(box)), 13)
        self.assertEqual(len(points), 39)
        self.assertEqual(len(candidates), 4*13)
        self.assertEqual(sum(m[0, 0] for m, *_ in candidates), 13)
        self.assertEqual({i for _, _, i, _ in candidates}, set(range(13)))

    def test_part_with_external_distractor_needs_corroboration(self):
        head = self.body.copy()
        head[61:] = False
        other = self.body.copy()
        other[32:105, 107:151] = True
        core = component_at(other, head)
        np.testing.assert_array_equal(core, self.body)
        self.assertIsNone(component_at(other & ~self.body, head))
        hat = head.copy()
        hat[48:] = False
        proof = Evidence(.95, .95, .9, .8)
        proposal = reframe(self.body, [66, 34, 98, 63], head, proof,
                           lambda: Proposal(hat, 3, 2, .92), lambda p: other)
        np.testing.assert_array_equal(proposal[0], self.body)
        self.assertIsNone(reframe(self.body, [66, 34, 98, 63], head, proof,
                                  lambda: Proposal(hat, 3, 2, .92), lambda p: None))
        self.assertFalse(accepts(head, proof, core, other, self.good))

    def test_stable_box_does_not_invoke_extra_queries(self):
        all_masks = [self.body, self.body, ~self.body]
        scores = [dict(quality=.9, multi=False), dict(quality=.88, multi=False),
                  dict(quality=.1, multi=True)]
        stats = measure(self.body, all_masks, scores, self.box)
        self.assertTrue(stats.steady)
        self.assertFalse(stats.tight)
        self.assertAlmostEqual(stats.quality, .89)
        self.assertIsNone(reframe(self.body, self.box, self.body, stats, self.fail, self.fail))
        self.assertTrue(measure(self.body, all_masks, scores, [70, 40, 90, 91]).tight)

    def test_tiny_fragments_only_affect_the_reframing_box(self):
        body = self.body.copy()
        body[2, 3] = True
        self.assertEqual(extent(body), (68, 37, 96, 98))
        self.assertEqual(frame_box(body), [66, 35, 98, 100])
        self.assertTrue(body[2, 3])
        self.assertEqual(frame_box(np.zeros_like(body)), [0]*4)
        self.assertFalse(accepts(self.body, self.good, self.body, None, self.weak))

    def test_stray_wall_must_have_a_separate_verified_central_alternative(self):
        wall = np.zeros_like(self.body)
        wall[24:82, 27:50] = True
        inside = lambda p: self.body
        candidate = central_proposal(wall, self.box, inside)
        self.assertIs(candidate, self.body)
        self.assertTrue(confirms_center(candidate, self.body, self.good, self.box))
        self.assertFalse(confirms_center(candidate, wall, self.good, self.box))
        self.assertFalse(confirms_center(candidate, self.body, self.weak, self.box))
        self.assertFalse(confirms_center(candidate, self.body | wall, self.good, self.box))
        self.assertIsNone(central_proposal(wall, self.box, lambda p: None))
        self.assertIsNone(central_proposal(wall, self.box, lambda p: wall))
        hollow = self.body.copy()
        hollow[40:90, 72:90] = False
        self.assertIsNone(central_proposal(hollow, self.box, self.fail))
        self.assertIsNone(central_proposal(self.body, [70, 38, 90, 60], self.fail))

if __name__ == '__main__':
    unittest.main()
