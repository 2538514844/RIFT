"""The held-item review is optional and additive. No weights or video files."""
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from edge_modes import TrackedContours
from held_review import View, addition, grip, pair, resolve, review, schedule


class HeldReviewTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((150, 220), bool)
        self.body[12:138, 64:123] = True
        self.body[58:82, 123:156] = True
        self.prop = np.zeros_like(self.body)
        self.prop[28:90, 155:162] = True
        self.image = np.zeros((*self.body.shape, 3), np.uint8)
        self.image[self.body] = [60, 100, 120]
        self.image[self.prop] = [170, 40, 33]
        self.colors = np.ones((16,)*3, np.float32)
        self.mask = self.body.view(np.uint8)*255
        self.views = [View(i, support, self.colors, '', '') for i, support in [(3, .76), (7, .35)]]

    def test_schedule_limits_cost_and_skips_clean_and_missing_frames(self):
        checks = {i: SimpleNamespace(agree=.6, area=1500+i) for i in range(42)}
        checks[39].agree = .95
        checks[38].area = 20
        self.assertEqual(schedule(checks, set(range(40)), 60, 3), [37, 31, 25])

    def test_inclusive_only_record_is_valid_but_lost_and_hidden_are_empty(self):
        full = pack_alpha((self.body | self.prop).view(np.uint8)*255)
        records = {0: ('auto', 95, '', full), 1: ('lost', 0, '', full),
                   2: ('hidden', 0, full, ''), 3: ('review', 70, '', '')}
        track = TrackedContours(SimpleNamespace(shape=self.body.shape, records=records))
        self.assertEqual(track.info, {0: full})

    def test_pair_needs_real_inclusion_and_continuous_visibility(self):
        self.assertEqual([v.frame for v in pair(self.views, range(12), 30)], [7, 3])
        self.assertIsNone(pair(self.views, set(range(12))-{5}, 30))
        self.views[0].inside = .2
        self.assertIsNone(pair(self.views, range(12), 30))

    def test_skip_user_paint_and_missing_local_models(self):
        job = SimpleNamespace(req={'alpha': 'explicit'}, reader=Mock(), checks={3: object()})
        self.assertFalse(review(job, None, {}))
        job.reader = None
        job.req = {}
        self.assertFalse(review(job, None, {}))

    def test_reject_detached_object_competing_instances_and_changed_material(self):
        def estimate(tool, colors):
            return addition(self.image, self.mask, tool.astype(np.float32), None, colors)
        self.assertIsNotNone(estimate(self.prop, [self.colors]))
        self.assertIsNone(estimate(self.prop, [self.colors, np.zeros_like(self.colors)]))
        self.assertIsNone(estimate(np.roll(self.prop, 22, axis=1), [self.colors]))
        self.assertIsNone(estimate(self.prop | np.roll(self.prop, 18, axis=1), [self.colors]))

    def test_small_detached_rival_cannot_use_the_main_blades_contact(self):
        tool = self.prop.copy()
        tool[64:69, 179:186] = True
        tool[62:67, 143:148] = True
        _, (x, y, patch) = addition(self.image, self.mask, tool.astype(np.float32),
                                     None, [self.colors])
        result = np.zeros_like(self.mask)
        result[y:y+len(patch), x:x+patch.shape[1]] = patch
        self.assertTrue((result[35:55, 157:160] >= 128).all())
        self.assertTrue((result[63:66, 144:147] >= 128).all())
        self.assertFalse(result[64:69, 179:186].any())

    def test_grip_needs_an_independent_observation_and_stays_local(self):
        actor = self.body.copy()
        actor[58:82, 145:156] = False
        whole = self.body.astype(np.float32)
        whole[100:109, 59:65] = 1
        hand = grip(actor, self.prop, whole, 126)
        self.assertTrue(hand[64:72, 146:154].all())
        self.assertFalse(hand[:, :64].any())
        self.assertFalse(grip(actor, self.prop, None, 126).any())
        self.assertFalse(grip(actor, self.prop, np.ones_like(whole), 126).any())
        self.assertFalse(grip(actor, self.prop, actor.astype(np.float32), 126).any())

    def test_fresh_grip_pixels_do_not_change_the_measured_pivot(self):
        prop = self.prop.astype(np.float32)
        whole = self.body.astype(np.float32)
        original, _ = addition(self.image, self.mask, prop, None, [self.colors])
        expanded = self.body.copy()
        expanded[43:60, 145:156] = True
        with patch('held_review.fresh_view', return_value=expanded) as query:
            measured, (x, y, added) = addition(
                self.image, self.mask, prop, whole, [self.colors], predictor=Mock())
        query.assert_called_once()
        self.assertGreaterEqual(added[49-y, 149-x], 128)
        np.testing.assert_array_equal(measured.contact, original.contact)
        np.testing.assert_array_equal(measured.center, original.center)
        np.testing.assert_array_equal(measured.body, original.body)

    def test_no_gap_interpolation_or_reappearance_past_a_blocked_frame(self):
        class Film:
            w, h = 220, 150
            def __getitem__(_, i):
                return self.image
        class Track:
            info = {i: (155,28,7,62,434,5.) for i in range(11)}
            def read(_, i, box):
                x, y, r, b = box
                return self.prop[y:b, x:r].astype(np.float32)
        code = pack_alpha(self.mask)
        records = {i: ('auto', 80, code, '') for i in range(11)}
        track = Track()
        contours = TrackedContours(SimpleNamespace(shape=self.mask.shape, records=records))
        self.assertFalse(resolve(Film(), contours, self.views, track, None, {5}))
        contours.held = resolve(Film(), contours, self.views, track, None, {1, 9})
        self.assertEqual(set(contours.held), set(range(2, 9)))
        x, y, q = contours.crop(4)
        self.assertTrue(q[34-y:78-y, 158-x].all())
        np.testing.assert_array_equal(unpack_alpha(contours.info[4], self.mask.shape), self.mask)
        # A rejected pivot keeps its original contour. Two independent
        # verified views still support the contiguous runs on each side.
        with patch('held_review.supported', side_effect=lambda rows, i: i != 5):
            held = resolve(Film(), contours, self.views, track, None, {1, 9})
        self.assertEqual(set(held), {2, 3, 4, 6, 7, 8})
        # Missing observations invalidate the pair itself.
        track.info[5] = (0, 0, 0, 0, 0, -4.)
        self.assertFalse(resolve(Film(), contours, self.views, track, None, set()))
