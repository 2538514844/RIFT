"""Geometry, co-motion and recovery tests without model weights."""
import unittest
from unittest.mock import patch

import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from finish import Finish, details, detail_recovery
from matting import Temporal
from object_appearance import Hint
from object_motion import RigidView, independent_motion
from ownership import (Proposal, appearance, belongs, choose_views, describe,
                       discover, merge_series, ownership_series, partition,
                       related, shortlist)
from whole_object import resolves, suspect


class ObjectTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((146, 182), bool)
        self.body[18:123, 42:93] = True
        self.body[54:80, 93:119] = True
        self.block = np.zeros_like(self.body)
        self.block[57:76, 119:138] = True
        self.image = np.zeros((*self.body.shape, 3), np.uint8)
        self.image[self.body] = [95, 162, 20]
        self.image[self.block] = [218, 112, 82]

    def test_same_block_held_beside_and_touching_in_passing(self):
        def series(offset, follow):
            result = {}
            for i in range(-3, 4):
                actor = np.roll(self.body, i*4, axis=0)
                prop = np.roll(self.block, (4*i if follow else 0, offset), axis=(0, 1))
                result[i] = describe(actor, prop)
            return result
        hand = series(0, True)
        beside = series(9, True)
        stationary = series(0, False)
        self.assertTrue(belongs(hand, 0))
        self.assertFalse(belongs(beside, 0, enclosing=1.))
        self.assertTrue(stationary[0].visible)
        self.assertFalse(belongs(stationary, 0))
        self.assertFalse(belongs(stationary, 0, enclosing=1.))
        self.assertFalse(belongs({0: hand[0]}, 0))
        self.assertFalse(belongs(hand, 0, static=True))
        self.assertTrue(belongs(hand, 0, static=True, enclosing=.9))
        # One uncertain frame cannot bridge a foreground occluder.
        hand[1].agreement = .15
        self.assertFalse(belongs(hand, 1, known=True))

    def test_reject_foreground_crossing_and_guard_thin_swing(self):
        item = self.block.copy()
        item[20:71, 122:125] = True
        self.assertTrue(related(describe(self.body, item), describe(self.body, self.block)))
        front = np.zeros_like(self.body)
        front[60:, 60:180] = True
        self.assertFalse(describe(self.body, front).visible)
        self.assertIsNone(describe(self.body, front & False))
        self.assertFalse(related(None, describe(self.body, item)))
        row = {i: describe(self.body, item, agreement=.42) for i in range(5)}
        self.assertFalse(belongs(row, 2, known=True, seed=True))

    def test_native_candidates_need_independent_support_and_contact(self):
        class Predictor:
            def set_image(self, image):
                self.shape = image.shape
                self.guess = np.all(image == [82, 112, 218], axis=2)
        def proposals(pred, points, w, h):
            self.assertEqual(pred.shape, (h, w, 3))
            for i in (0, 1, 2):
                yield pred.guess, i, .95
        combined = self.body | self.block
        with patch('reframe.point_masks', proposals):
            result = discover(Predictor(), self.image, self.body,
                              [self.body, combined], [{'quality': .9}]*2, static=True)
            self.assertEqual(len(result), 1)
            np.testing.assert_array_equal(result[0].mask, self.block)
            self.assertFalse(discover(Predictor(), self.image, self.body, static=True))
            self.assertFalse(discover(Predictor(), self.image, np.roll(self.body, -12, axis=1)))

    def test_exact_alpha_union_and_sparse_layers(self):
        alpha = (self.body | self.block).view(np.uint8)*255
        alpha[self.block] = 137
        alpha[60, 120] = 0
        part = self.block.view(np.uint8)*255
        another = np.roll(part, -4, axis=1)
        result = partition(alpha, [part, None, another])
        self.assertIsNone(result[2])
        self.assertFalse(np.any((result[1] > 0) & (result[3] > 0)))
        self.assertEqual(result[1][61, 120], 137)
        self.assertEqual(result[1][60, 120], 0)
        np.testing.assert_array_equal(np.maximum.reduce([result[i] for i in (0, 1, 3)]), alpha)
        changes = alpha.copy()
        changes[45, 93] = 56
        record = details(alpha, changes, [part, None, another, None], self.image)
        self.assertEqual(len(record['layers']), 4)
        for key, expected in (('base', alpha), ('auto', changes)):
            layers = [unpack_alpha(l.get(key, l['base']), alpha.shape) for l in record['layers']]
            np.testing.assert_array_equal(np.maximum.reduce(layers), expected)
        self.assertEqual(record['tint'][2], pack_alpha(self.image[:, :, 2]))

    def test_two_tracks_and_unobserved_frame(self):
        body, item = self.body, self.block
        class Track:
            info = {i: (119+i, 57, 19, 19, int(item.sum()), None) for i in range(7)}
            def read(self, i, roi):
                x, y, r, b = roi
                return np.roll(item, i, axis=1)[y:b, x:r].astype(np.float32)
        frames = [np.roll(self.image, i, axis=1) for i in range(7)]
        proposal = Proposal(item, .99, 2, .92, appearance(frames[0], body, item))
        records = {i: ('auto', 95, pack_alpha(np.roll(body, i, axis=1).view(np.uint8)*255), None)
                   for i in range(7)}
        tracks = [Track(), Track()]
        result = ownership_series(frames, records, 0, proposal, tracks, body.shape)
        self.assertEqual(set(result), set(records))
        for i, mask in result.items():
            alpha = unpack_alpha(mask, body.shape)
            self.assertTrue((alpha[np.roll(item, i, axis=1)] > 127).all())
        records[3] = 'lost', 0, '', None
        result = ownership_series(frames, records, 0, proposal, tracks, body.shape, {2})
        self.assertNotIn(3, result)
        self.assertNotIn(2, result)
        self.assertIn(6, result)
        self.assertFalse(ownership_series(frames, records, 0, proposal, [], body.shape))

    def test_neighbor_views_and_recovery_only_with_positive_model_response(self):
        records = {i: ('auto', 85, 'x') for i in range(20)}
        records[18] = 'lost', 0, ''
        checks = choose_views(records, 7, 20, 30)
        self.assertEqual(len(checks), 2)
        self.assertNotIn(18, checks)
        self.assertGreaterEqual(abs(checks[0]-checks[1]), 5)
        alpha = self.body.view(np.uint8)*255
        missing = np.zeros_like(self.block)
        missing[58:75, 119:130] = True
        known = alpha.copy()
        known[missing] = 255
        temporal = Temporal(known.astype(np.float32), np.ones_like(known, np.float32), missing)
        self.assertIs(detail_recovery(self.image, alpha, None, self.fail), alpha)
        self.assertIs(detail_recovery(self.image, alpha, temporal, lambda *args: self.body), alpha)
        restored = detail_recovery(self.image, alpha, temporal, lambda image, mask: mask)
        np.testing.assert_array_equal(restored, known)

    def test_no_attachment_on_lost_frame_and_exact_hand_anchor(self):
        alpha = self.body.view(np.uint8)*255
        job = Finish(dict(w=182, h=146, origin=5, first=5, alpha='manual'), '.', self.fail)
        job.record(0, 'anchor', 100, pack_alpha(alpha), None)
        job.record(1, 'lost', 0, '', None)
        self.assertIsNone(job.mask_at(1, []))
        base, items = job.mask_at(0, [])
        np.testing.assert_array_equal(base, alpha)
        self.assertIs(job.enhance(0, base, items, [])[0], base)

    def test_including_a_verified_item_does_not_replace_the_actor(self):
        body = self.body.view(np.uint8)*255
        body[22,42] = 192
        prop = self.block.view(np.uint8)*255
        full = np.maximum(body, prop)
        full[22:25,42] = 0  # an unrelated edge differs in the other estimate
        full[56,129] = 87   # mixed item edge
        full[15,13] = 255   # unrelated remnant far from the item
        job = Finish(dict(w=182, h=146, origin=0, first=0), '.', self.fail)
        job.record(0, 'anchor', 100, pack_alpha(body), pack_alpha(full))
        combined, parts = job.mask_at(0, [(True, {0:pack_alpha(prop)})])
        self.assertTrue(np.all(combined >= body))
        self.assertEqual(combined[56,129], 87)
        self.assertEqual(combined[15,13], 0)
        np.testing.assert_array_equal(partition(combined, parts)[0], body)
        np.testing.assert_array_equal(job.mask_at(0, [(True,{})])[0], body)
        job.exclusions[0] = [pack_alpha(body)]
        np.testing.assert_array_equal(job.mask_at(0, [])[0], body)

    def test_passing_motion_and_pickup_are_different_even_when_touching(self):
        def row(pickup):
            entries = {}
            for i in range(-4,5):
                dx = i*10
                actor = np.roll(self.body, dx, axis=1)
                item = np.roll(self.block, max(0, dx) if pickup else 0, axis=1)
                entries[i] = describe(actor & ~item, item, inside=float(i>=0))
            return entries
        hand, slide = row(True), row(False)
        self.assertFalse(independent_motion(hand, 30))
        self.assertIn(0, independent_motion(slide, 30))
        self.assertIn(0, independent_motion({-i:v for i,v in slide.items()}, 30))
        for i in range(-4,0):
            slide[i].agreement = .15
        self.assertFalse(independent_motion(slide, 30))

    def test_unrelated_motion_cannot_erase_the_hand_or_an_occluder(self):
        view = RigidView(self.image, self.block)
        propagated = self.block.copy()
        propagated[57:76,109:119] = True
        other = self.image.copy()
        other[61:64,127:129] = [0,5,220]
        cut = view.align(other, propagated, removal=True)
        self.assertFalse((cut & self.body).any())
        self.assertFalse(cut[61:64,127:129].any())
        self.assertEqual(cut.sum(), self.block.sum()-6)
        self.assertIs(view.align(other, propagated), propagated)
        self.assertIs(view.align(other, self.body, removal=True), self.body)

    def test_two_poses_of_one_object_do_not_duplicate_the_layer(self):
        first = Proposal(self.block,.9,2,1.,None,kind='blade',support=.8,rank=.94)
        second = Proposal(self.block,.8,2,1.,None,kind='tool',support=.6,rank=.8)
        third = Proposal(self.block,.8,2,1.,None,kind='weapon',support=.5,rank=.7)
        self.assertEqual([i for i,_ in shortlist([(5,first),(15,second),(30,third)],0,30)], [5,15])
        blob = pack_alpha(self.block.view(np.uint8)*255)
        changed = pack_alpha(np.roll(self.block, 2, axis=1).view(np.uint8)*255)
        layers = [(True, {0:blob, 2:blob})]
        self.assertTrue(merge_series(layers,{0:changed,1:changed},self.body.shape))
        self.assertEqual(layers[0][1], {0:blob,1:changed,2:blob})
        left = pack_alpha(np.roll(self.block, -80, axis=1).view(np.uint8)*255)
        self.assertFalse(merge_series(layers,{0:left},self.body.shape))
        self.assertFalse(merge_series(layers,{9:blob},self.body.shape))

    def test_category_hint_is_insufficient_without_contact_or_two_views(self):
        self.assertFalse(Hint('blade', 2., 4., False).supported)
        self.assertFalse(Hint('hand', 2., -4., True).supported)
        self.assertTrue(Hint('block', 1., 3., True).supported)
        self.assertFalse(Hint('block', -1., .87, True).supported)
        group = dict(score=.93,area=int(self.block.sum()),points=[1,2],views=[1,2],
                     origin=(119,57), mask=self.block[57:76,119:138])
        with patch('ownership._candidates',return_value=[group]):
            self.assertFalse(discover(None,self.image,np.roll(self.body,-14,axis=1),
                                      reader=lambda *a:[Hint('block',1.,3.,True)]))

    def test_still_recheck_needs_an_inverted_or_contained_subject(self):
        box = [0,0,182,140]
        background = ~self.body
        sleeve = self.body.copy()
        sleeve[:53] = False
        sleeve[81:] = False
        self.assertTrue(suspect(background, box))
        self.assertTrue(resolves(background, self.body, box))
        self.assertTrue(suspect(sleeve, box))
        self.assertTrue(resolves(sleeve,self.body,box))
        self.assertFalse(resolves(self.block,self.body,box))
        self.assertFalse(resolves(sleeve,background,box))
        self.assertFalse(suspect(sleeve, [100,50,145,98]))


if __name__ == '__main__':
    unittest.main()
