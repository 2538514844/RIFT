"""Synthetic tests for the independent scene review. No visual model required."""
from types import SimpleNamespace
import unittest

import cv2
import numpy as np

from alpha_codec import pack_alpha
from carried import _vote
from paired_motion import Track, consensus, crop
from resegment import Verdict, apply, coherent, decide, independent, _slivers
from revisit_views import (Pose, Proposal, continuous, exterior, interior, poses, probe,
                           recoveries, schedule, select)
from revisit import revisit


def proposal(mode, frame, rank=.85):
    return Proposal(frame, mode, rank, '', .86)


def observe(mode, frame, actor, other, *, external=True, second=None):
    labels = np.stack((actor, other)).astype(np.uint8)*255
    return (proposal(mode, frame), (labels, labels if second is None else second), external)


class Views(unittest.TestCase):
    def test_select_independent_prompts_at_native_locations(self):
        blob = np.zeros((90, 160), bool)
        blob[5:69, 1:56] = True
        blob[33:41, 30:40] = False
        inside = interior(blob, 64)
        outside, distance = exterior(blob, 64)
        self.assertGreater(len(inside), 2)
        self.assertGreater(len(outside), 4)
        self.assertTrue(all(blob[y, x] for x, y in inside))
        self.assertTrue(all(not blob[y, x] and distance[y, x] > 0 for x, y in outside))
        pool = [proposal('split', i) for i in [3, 4, 5, 15, 26, 44]]
        pool += [proposal('branch', 90), proposal('object', 13)]
        chosen = select(pool, 60)
        self.assertEqual(len([v for v in chosen if v.mode == 'split']), 3)
        self.assertEqual(len([v for v in chosen if v.mode == 'branch']), 1)
        self.assertNotIn(4, [v.frame for v in chosen])
        self.assertFalse(any(v.mode == 'branch' for v in select(pool[-3:], 60)))

    def test_closeup_cannot_seed_a_cropped_competition(self):
        primary = np.full((242, 364), 255, np.uint8)
        self.assertEqual(probe(None, None, 2, None, primary, primary > 0), [])

    def test_pose_selection_and_label_memory_end_at_gap(self):
        alpha = np.zeros((100, 145), np.uint8)
        alpha[10:80, 14:100] = 255
        row = ('auto', 98, pack_alpha(alpha), '')
        records = {i: row for i in range(52)}
        alpha[42:80] = 0
        records[31] = ('review', 81, pack_alpha(alpha), '')
        records[23] = ('lost', 0, '', '')
        records[40] = ('hidden', 80, row[2], row[2])
        data = poses(records, alpha.shape)
        self.assertEqual(continuous(data, 31, 99), (24, 39))
        selection = schedule(data, 30, 30)
        self.assertTrue({0, 30, 51} <= set(selection))
        self.assertTrue({23, 40}.isdisjoint(selection))
        indices = [p.frame for p in recoveries(data, 30)]
        self.assertEqual(len(indices), 2)
        self.assertTrue(24 <= min(indices) < 31 < max(indices) <= 39)
        self.assertEqual(revisit(SimpleNamespace(cutie=object(), req={'alpha': row[2]}), []), ({}, {}))

    def test_native_offsets_probabilities_and_track_agreement(self):
        sample = np.zeros((2, 55, 60), np.float32)
        sample[0, 11:41, 5:25] = 1.
        sample[1, 21:38, 22:37] = .74
        one = crop((8, 41), sample)
        part = one.read((9, 48, 41, 71))
        self.assertTrue(np.all(part[1, 14:, 21:] == 189))
        self.assertFalse(part[0, :4].any())
        self.assertFalse(one.read((0, 0, 5, 5)).any())
        tr = Track(proposal('object', 1), [{1: one}, {1: one, 2: one}])
        self.assertIsNone(tr.at(2, (0, 0, 55, 91)))
        a, b, agree = consensus(tr.at(1, (0, 0, 55, 91)), 0)
        self.assertEqual(agree, 1.)
        np.testing.assert_array_equal(a, b)
        self.assertIsNone(_vote([tr], 1, (0, 0, 55, 91)))
        self.assertIsNotNone(_vote([tr, Track(proposal('object', 2), tr.labels)],
                                   1, (0, 0, 55, 91)))

    def test_independent_surface_needs_motion(self):
        data = {n:Pose((42, 44), 64, 1440, 99) for n in range(9)}
        for drift in (0, 4):
            rows = {}
            for n in data:
                m = np.zeros((2, 90, 120), np.float32)
                m[0, 20:68, 18:48] = 1
                m[1, 32:58, 53+n*drift:68+n*drift] = 1
                rows[n] = crop((0, 0), m)
            t = Track(proposal('outside', 0), [rows, rows])
            self.assertEqual(independent(t, data, (90, 120)), bool(drift))


class Recompute(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((100, 128), bool)
        self.body[25:81, 31:72] = True
        self.extra = np.zeros_like(self.body)
        self.extra[31:69, 72:88] = True
        self.lock = np.zeros_like(self.body)
        self.base = (self.body | self.extra).astype(np.uint8)*255
        self.color = np.full(self.body.shape+(3,), 132, np.uint8)

    def test_claim_conflicts_and_lock(self):
        a = observe('split', 4, self.body, self.extra)
        b = observe('split', 12, self.body, self.extra)
        c = observe('split', 20, self.body, self.extra, second=np.zeros_like(a[1][0]))
        self.lock[46, 60:87] = True
        for obs in ([a], [a, c], [a, (b[0], b[1], False)]):
            self.assertFalse(decide(9, self.base, self.lock, obs, None, []).remove.any())
        prior = self.base.copy()
        p = decide(9, self.base, self.lock, [a, b], None, [])
        out = apply(self.color, self.base, self.lock, p)
        self.assertLess(out[self.extra & ~self.lock].mean(), 8)
        self.assertTrue(np.all(out[self.lock] == 255))
        self.assertTrue(np.all(out[self.body] >= 128))
        np.testing.assert_array_equal(self.base, prior)
        self.assertFalse(p.restore.any())

    def test_slivers_require_surface_evidence_and_respect_detail(self):
        remove = self.extra.copy()
        remove[:, 85:] = False
        votes = np.zeros_like(remove, np.uint8)
        self.assertFalse(_slivers(self.base > 0, remove, self.lock, votes, self.lock).any())
        fragment = _slivers(self.base > 0, remove, self.lock, votes, self.extra)
        self.assertTrue(fragment[45, 86])
        self.lock[55, 86] = True
        self.assertFalse(_slivers(self.base > 0, remove, self.lock, votes, self.extra).any())
        remove[:, 85:87] = self.extra[:, 85:87]
        self.assertFalse(_slivers(self.base > 0, remove, self.lock, votes, self.extra).any())

    def test_lost_limb_needs_two_seeds_and_a_second_observation(self):
        missing = self.extra.copy()
        missing[:, 84:] = False
        part = np.zeros_like(missing)
        part[18:25, 28:40] = True
        signals = [observe('object', i, self.body | missing, part) for i in (0, 10)]
        before = self.body.astype(np.uint8)*255
        guess = decide(5, before, self.lock, signals, None, [])
        self.assertTrue(guess.restore[46, 79])
        self.assertFalse(decide(5, before, self.lock, signals[:1], None, []).restore.any())
        rect = (0, 0, 128, 100)
        self.assertFalse(coherent([], 0, rect, guess, []).restore.any())
        match = [(1, rect, guess)]
        ok = coherent([self.color, self.color], 0, rect, guess, match)
        self.assertTrue(ok.restore[46, 79])
        cut = coherent([self.color, self.color*0], 0, rect, guess, match)
        self.assertFalse(cut.restore.any())
        after = apply(self.color, before, self.lock, ok)
        self.assertEqual(int(after[46, 79]), 255)
        self.assertFalse(after[~(self.body | missing)].any())

    def test_no_whole_frame_or_global_cleanup(self):
        empty = Verdict(self.lock, self.lock, self.lock)
        self.assertIs(apply(self.color, self.base, self.lock, empty), self.base)
        slab = self.body.copy()
        slab[38:, :] = False
        other = (self.base > 0) & ~slab
        signals = [observe('split', n, slab, other) for n in (1, 16)]
        self.assertFalse(decide(5, self.base, self.lock, signals, None, []).remove.any())


if __name__ == '__main__':
    unittest.main()
