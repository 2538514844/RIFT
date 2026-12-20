import unittest

import numpy as np

from recheck import ShapeReview, corroborated, disputes, motion_votes, persistent, reconcile
from resolve import Check


class Source:
    w, h = 176, 128

    def __init__(self):
        self.image = np.random.default_rng(16).integers(0, 256, (self.h, self.w, 3), dtype=np.uint8)

    def __getitem__(self, i):
        if not 0 <= i < 5:
            raise IndexError(i)
        return self.image


class Layer:
    def __init__(self, mask):
        self.info = {i: (0, 0, *mask.shape, int(mask.sum())) for i in range(5)}
        self.data = mask.astype(np.float32)

    def read(self, i, region):
        x, y, r, b = region
        return self.data[y:b, x:r]


class ReviewTest(unittest.TestCase):
    def setUp(self):
        self.src = Source()
        self.region = (0, 0, self.src.w, self.src.h)
        self.body = np.zeros((self.src.h, self.src.w), bool)
        self.body[20:100, 34:114] = True
        self.arm = np.zeros_like(self.body)
        self.arm[40:51, 114:140] = True
        self.full = self.body | self.arm
        self.q = self.body.astype(np.float32)
        self.votes = [self.q, self.full.astype(np.float32)]
        self.layers = [Layer(self.full), Layer(self.full)]
        self.check = Check(int(self.body.sum()), .95, .96, 7, .97)

    def test_require_motion_and_independent_image(self):
        self.assertEqual(disputes(self.q, [self.q, self.q]), [])
        parts = disputes(self.q, self.votes)
        self.assertEqual(len(parts), 1)
        self.assertTrue(np.array_equal(parts[0], self.arm))
        self.assertFalse(corroborated(parts, np.ones_like(self.body)))
        self.assertIs(reconcile(self.q, self.body, parts, []), self.q)
        self.assertIs(reconcile(self.q, ~self.body, parts, []), self.q)
        self.assertIs(reconcile(self.q, None, parts, []), self.q)
        review = ShapeReview(self.src, self.layers, lambda im, mask: self.full)
        result = review.correct(2, self.region, self.q, self.votes, self.check)
        self.assertTrue(np.array_equal(result > .5, self.full))
        self.assertEqual((review.probes, review.changes), (1, 1))
        self.assertTrue(np.array_equal(self.q, self.body))

    def test_absence_and_image_mismatch_block_fill(self):
        for i in (1, 3):
            self.layers[0].info[i] = (0, 0, 0, 0, 0)
        self.assertFalse(motion_votes(self.src, self.layers, 2, self.region).any())
        review = ShapeReview(self.src, self.layers, lambda *_: self.fail('unexpected image query'))
        self.assertIs(review.correct(2, self.region, self.q, self.votes, self.check), self.q)
        self.assertFalse(motion_votes(self.src, self.layers, 0, (0, 0, 42, 42)).any())

    def test_detached_hand_needs_continuity_and_contrary_evidence_to_remove(self):
        detached = self.body.copy()
        detached[52:62, 135:147] = True
        prob = detached.astype(np.float32)
        review = ShapeReview(self.src, self.layers, lambda *_: self.body)
        for i in range(1, 4):
            review.record(i, self.region, detached)
        self.assertIs(review.correct(2, self.region, prob, [prob, prob], self.check), prob)
        review.record(0, self.region, detached)
        review.record(4, self.region, detached)
        self.assertTrue(persistent(review.history, 2, review.history[2][0]))
        review.detect = lambda *_: detached
        self.assertIs(review.correct(2, self.region, prob, [prob, prob], self.check), prob)
        review.detect = lambda *_: self.body
        result = review.correct(2, self.region, prob, [prob, prob], self.check)
        self.assertTrue(np.array_equal(result > .5, self.body))
        self.assertEqual((review.probes, review.changes), (2, 1))

    def test_a_lost_track_or_unrelated_area_cannot_grow(self):
        review = ShapeReview(self.src, self.layers, lambda *_: self.fail('unexpected image query'))
        poor = Check(0, .35, .50, -6, .2)
        self.assertIs(review.correct(2, self.region, self.q, self.votes, poor), self.q)
        extra = self.full.copy()
        extra[85:99, 144:170] = True
        result = reconcile(self.q, extra, [self.arm], [])
        self.assertTrue(np.array_equal(result > .5, self.full))
