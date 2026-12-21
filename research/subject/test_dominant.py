import unittest

import numpy as np

from dominant import (background_points, candidates, collect, complete_part, elect, needs_review,
                      opposing_views, remove_spill, replace, retry_background)


class DominantTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((121, 145), bool)
        self.body[7:118, 51:94] = True
        self.body[42:60, 16:124] = True
        self.box = [0, 0, 145, 121]
        self.half = self.body.copy()
        self.half[:77] = False

    def choose(self, guesses):
        return elect(self.body.shape, self.box, collect(self.box, guesses))

    def test_select_foreground_over_confident_background_without_inverting(self):
        foreground = self.body.copy()
        foreground[49:57, 123:129] = True
        background = ~self.body
        self.assertTrue(needs_review(background, self.box))
        pool = [(background, i, j, False, .99) for i in range(2) for j in range(11)]
        pool += [(foreground, i, j, False, .85) for i in range(2) for j in range(4)]
        result = self.choose(pool)
        self.assertEqual(result[2], 4)
        chosen = replace(background, self.box, result)
        np.testing.assert_array_equal(chosen, foreground)
        self.assertTrue(chosen[52, 126])
        self.assertFalse(chosen[119, 130])

    def test_one_model_or_repeated_location_cannot_approve_replacement(self):
        self.assertIsNone(self.choose([(self.body, 0, j, False, .98) for j in range(8)]))
        repeats = [(self.body, i, 0, boxed, .9) for i in (0, 1) for boxed in (True, False)]
        self.assertIsNone(self.choose(repeats*8))
        self.assertIsNone(self.choose(repeats+[(self.body, 1, j, False, np.nan) for j in range(6)]))
        self.assertIsNone(self.choose([]))

    def test_expand_verified_part_and_reject_an_adjacent_object(self):
        self.assertTrue(needs_review(self.half, self.box))
        np.testing.assert_array_equal(replace(self.half, self.box, (self.body, 1.25, 4)), self.body)
        adjacent = np.zeros_like(self.body)
        adjacent[13:110, 0:27] = True
        self.assertIs(replace(adjacent, self.box, (self.body, 1.4, 6)), adjacent)
        # A nearby wheel with the same color is only linked by box prompts.
        person = self.body.copy()
        person[55:101, 57:94] = False
        person[:19, :] = False
        person[42:60, :51] = False
        self.assertIs(replace(person, self.box, (self.body, 1.35, 0)), person)

    def test_trim_requires_free_clicks_and_protects_already_good_masks(self):
        enclosing = self.body.copy()
        enclosing[10:115, 3:142] = True
        self.assertIs(replace(enclosing, self.box, (self.body, 1.30, 2)), enclosing)
        np.testing.assert_array_equal(replace(enclosing, self.box, (self.body, 1.30, 6)), self.body)
        self.assertIs(replace(self.body, self.box, None), self.body)
        other = self.body.copy()
        other[5, 1] = True
        self.assertIs(replace(self.body, self.box, (other, 1.3, 5)), self.body)
        self.assertFalse(needs_review(self.body, [14, 14, 25, 25]))
        self.assertFalse(needs_review(self.body, [42, 30, 101, 88]))

    def test_automatic_probes_and_box_never_modify_source(self):
        calls = []
        class Predictor:
            def set_image(_, rgb):
                self.assertEqual(rgb.shape, (121, 145, 3))

            def predict(_, point_coords, point_labels, multimask_output, box=None):
                self.assertTrue(multimask_output)
                self.assertTrue(np.all(point_labels == 1))
                if box is None:
                    self.assertEqual(point_coords.shape[1:], (1, 2))
                    n = point_coords.shape[0]
                    calls.append(n)
                    return np.tile(self.body, (n, 3, 1, 1)), np.full((n, 3), .9), None
                self.assertTupleEqual(tuple(box), (0, 0, 144, 120))
                self.assertEqual(point_coords.shape, (1, 2))
                return np.tile(self.body, (3, 1, 1)), np.full(3, .9), None

        image = np.zeros((121, 145, 3), np.uint8)
        image.flags.writeable = False
        guesses = candidates([Predictor(), Predictor()], image, self.box)
        result = self.choose(guesses)
        self.assertEqual(sum(calls), 26)
        self.assertEqual(result[2], 13)
        np.testing.assert_array_equal(result[0], self.body)
        self.assertFalse(image.any())

    def test_expansion_needs_extension_or_evidence_of_fragmentation(self):
        torso = self.body.copy()
        torso[:42] = False
        torso[42:60, :27] = False
        self.assertTrue(needs_review(torso, self.box))
        found = (self.body, 1.33, 5)
        np.testing.assert_array_equal(replace(torso, self.box, found), self.body)
        self.assertIs(replace(torso, self.box, (self.body, 1.33, 1)), torso)
        fragments = np.zeros_like(self.body)
        fragments[::5, ::5] = self.body[::5, ::5]
        np.testing.assert_array_equal(replace(fragments, self.box, (self.body, 1.2, 1)), self.body)
        intact = np.zeros_like(self.body)
        intact[12:23, 71:82] = True
        self.assertIs(replace(intact, self.box, (self.body, 1.2, 1)), intact)

    def test_flat_background_needs_positive_and_negative_evidence(self):
        image = np.zeros((*self.body.shape, 3), np.uint8)
        image[self.body] = 220
        background = ~self.body
        self.assertTrue(needs_review(background, [8, 8, 136, 114]))
        self.assertIsNone(background_points(image*0, background, self.box))
        self.assertIsNone(background_points(image, self.body, self.box))
        pos, neg = background_points(image, background, self.box)
        self.assertGreaterEqual(len(pos), 3)
        self.assertTrue(all(self.body[y, x] for x, y in pos))
        self.assertTrue(all(background[y, x] for x, y in neg))
        result = self.body.copy()
        result[61, 43] = True
        class Predictor:
            def __init__(_, repeat):
                _.repeat = repeat

            def set_image(_, rgb):
                self.assertEqual(rgb.shape, image.shape)

            def predict(_, point_coords, point_labels, box, multimask_output):
                self.assertTrue(multimask_output)
                self.assertGreaterEqual(np.count_nonzero(point_labels == 0), 3)
                confidence = .87 if _.repeat or sum(point_labels) == 2 else .25
                return [result, result, background], [confidence, confidence, .99], None

        self.assertIs(retry_background(Predictor(False), image, background, self.box), background)
        retried = retry_background(Predictor(True), image, background, self.box)
        np.testing.assert_array_equal(retried, result)

    def test_cleanup_needs_similar_complete_silhouettes_at_distinct_points(self):
        image = np.full((*self.body.shape, 3), 255, np.uint8)
        image[self.body] = 50
        # A white patch on the shirt must survive on a white background.
        image[36:58, 61:83] = 255
        noisy = self.body.copy()
        noisy[::5, ::5] = True
        self.assertIs(remove_spill(image, noisy, []), noisy)
        def pool(masks):
            return collect(self.box, [(m, i % 2, i, True, .94) for i, m in enumerate(masks)])
        self.assertIs(remove_spill(image, noisy, pool([self.half]*4)), noisy)
        self.assertIs(remove_spill(image, noisy, pool([self.body]*2)), noisy)
        cleaned = remove_spill(image, noisy, pool([self.body]*4))
        np.testing.assert_array_equal(cleaned, self.body)
        self.assertTrue(cleaned[47, 72])

    def test_two_tone_line_art_allows_light_patches_inside_the_outline(self):
        image = np.full((*self.body.shape, 3), 185, np.uint8)
        image[self.body] = 24
        image[45:100, 53:89] = 185
        self.assertIsNotNone(background_points(image, ~self.body, self.box))
        image[14:112, 53:89] = 185
        self.assertIsNone(background_points(image, ~self.body, self.box))

    def test_strong_consensus_cannot_remove_a_correct_smooth_outline(self):
        rgb = np.zeros((*self.body.shape, 3), np.uint8)
        clipped = self.body.copy()
        clipped[:22] = False
        votes = collect(self.box, [(clipped, i % 2, i, False, .99) for i in range(6)])
        self.assertIs(remove_spill(rgb, self.body, votes), self.body)

    def test_parent_requires_independent_backdrop_and_repeated_resegmentation(self):
        parent = self.body.copy()
        parent[20:90, 28:118] = True
        shirt = np.zeros_like(parent)
        shirt[42:82, 31:115] = True
        whole = [(parent, 1, p, False, .94) for p in range(5)]
        backdrop = [(~parent, p % 2, p, False, .96) for p in range(6)]
        self.assertIsNone(opposing_views(shirt, self.box, collect(self.box, whole)))
        one = [x for x in backdrop if x[1] == 1]
        self.assertIsNone(opposing_views(shirt, self.box, collect(self.box, one + whole)))
        rows = collect(self.box, whole+backdrop)
        self.assertIsNotNone(opposing_views(shirt, self.box, rows))
        recovered = parent.copy()
        recovered[24:29, 45:54] = False
        class Predictor:
            def __init__(_, once):
                _.once = once

            def predict(_, point_coords, point_labels, box, multimask_output):
                self.assertGreaterEqual(area_count := int(point_labels.sum()), 2)
                self.assertGreaterEqual(len(point_coords)-area_count, 3)
                score = .91 if not _.once or area_count == 2 else .15
                return [recovered, ~parent], [score, .99], None
        self.assertIs(complete_part(Predictor(True), shirt, self.box, rows), shirt)
        np.testing.assert_array_equal(complete_part(Predictor(False), shirt, self.box, rows), recovered)

    def test_two_separate_objects_are_not_one_parent(self):
        objects = np.zeros_like(self.body)
        objects[8:110, 24:64] = True
        objects[8:110, 75:115] = True
        seed = objects.copy()
        seed[:, 70:] = False
        guesses = [(m, p % 2, p, False, .95) for m in [objects, ~objects] for p in range(6)]
        self.assertIsNone(opposing_views(seed, self.box, collect(self.box, guesses)))

    def test_connected_coat_at_frame_edge_but_not_a_second_object(self):
        torso = np.zeros_like(self.body)
        torso[9:, 39:104] = True
        coat = torso.copy()
        coat[52:, 0:48] = True
        coat[95:, 98:122] = True
        np.testing.assert_array_equal(replace(torso, self.box, (coat, 1.3, 7)), coat)
        split = coat.copy()
        split[:, 35:39] = False
        self.assertIs(replace(torso, self.box, (split, 1.3, 7)), torso)
        self.assertIs(replace(torso, self.box, (coat, 1.3, 2)), torso)
