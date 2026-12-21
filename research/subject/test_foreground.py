"""Source-grid foreground recovery, temporal isolation and prompt split veto."""
from collections import Counter
import unittest

import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from foreground import recover, review
from revisit import protect_selection


def sequence(move=3, obstruction=0):
    images, masks = [], []
    for t in range(-3, 4):
        frame = np.full((122, 164, 3), (60, 110, 60), np.uint8)
        alpha = np.zeros(frame.shape[:2], np.uint8)
        x = 50+move*t
        frame[18:108, x:x+52] = 118, 51, 193
        alpha[18:108, x:x+52] = 255
        frame[18:48, x:x+52] = 171, 79, 43
        frame[44:48, x:x+52] = 187, 135, 202
        frame[47:64, x+52:x+83] = 118, 51, 193
        alpha[47:64, x+52:x+83] = 255
        if t == 0:
            alpha[18:37, 67:94] = 0
            alpha[47:64, 106:133] = 0
            if obstruction:
                frame[6:116, 49:49+obstruction] = 93, 72, 48
                # Two pixels of the occluder leaked into the initial mask.
                alpha[6:116, 49:49+obstruction-2] = 0
        images.append(frame)
        masks.append(alpha)
    return images, masks


def apply(images, masks, protected=None, **kwargs):
    a = masks[3]
    guard = np.zeros_like(a, bool) if protected is None else protected
    peers = [(images[i], masks[i]) for i in (2, 4)]
    return recover(images[3], a, guard, peers, Counter(), **kwargs)


class TestForeground(unittest.TestCase):
    def test_missing_parts_and_moving_occluder(self):
        for move in (0, 3):
            for width in (0, 18, 28):
                with self.subTest(move=move, width=width):
                    images, masks = sequence(move, width)
                    a = masks[3].copy()
                    result = apply(images, masks)
                    self.assertTrue((result[18:37, 67+max(0, width-18):94] == 255).all())
                    self.assertTrue((result[47:64, 106:133] == 255).all())
                    self.assertFalse(result[6:116, 49:49+width].any())
                    self.assertFalse(result[:, 135:].any())
                    np.testing.assert_array_equal(masks[3], a)
                    np.testing.assert_array_equal(apply(images, masks, colors=False), a)

    def test_actual_visibility_and_protection(self):
        images, masks = sequence()
        images[3][47:64, 106:133] = (60, 110, 60)
        # Identical color on a separate background object.
        images[3][40:66, 140:] = images[3][60, 94]
        keep = np.zeros_like(masks[3], bool)
        keep[18:37, 67:94] = True
        result = apply(images, masks, keep)
        self.assertFalse(result[keep].any())
        self.assertFalse(result[47:64, 110:133].any())
        self.assertFalse(result[:, 140:].any())

    def test_cut_missing_neighbor_and_locked_item(self):
        images, masks = sequence()
        images[4][:] = 255
        np.testing.assert_array_equal(apply(images, masks), masks[3])
        images, masks = sequence()
        part = np.zeros_like(masks[3])
        part[18:37, 67:94] = 44
        masks[3][part > 0] = 44
        rows = [(i, (a, [part], a, None)) for i, a in enumerate(masks)]
        revised = dict(review(rows, images))
        np.testing.assert_array_equal(revised[3][2][part > 0], masks[3][part > 0])
        for data in (rows[:4]+rows[5:], rows[:4]+[(4, None)]+rows[5:]):
            result = dict(review(data, images))
            self.assertIs(result[3][2], masks[3])
        self.assertIs(dict(review(rows, images, pinned={3}))[3][2], masks[3])

    def test_tint_reset_and_frozen_evidence(self):
        images, masks = sequence()
        tint = np.full_like(images[3], 166)
        rows = [(i, (a, [], a, tint)) for i, a in enumerate(masks)]
        output = dict(review(rows, images))
        self.assertFalse(output[3][3][47:64, 106:133].any())
        self.assertEqual(int(output[3][3][48, 65, 0]), 166)
        self.assertTrue((tint == 166).all())
        self.assertFalse(masks[3][47:64, 106:133].any())
        rev = [(6-i, row) for i, row in reversed(rows)]
        for j, data in review(rev, images[::-1]):
            np.testing.assert_array_equal(data[2], output[6-j][2])

    def test_soft_alpha_temporal_review(self):
        image = np.full((68, 86, 3), 130, np.uint8)
        a = np.zeros(image.shape[:2], np.uint8)
        a[10:54, 18:65] = 255
        a[10:54, 18] = 105
        b = a.copy()
        b[10:54, 18] = 55
        out = recover(image, a, a > 250, [(image, b)]*2, Counter())
        self.assertTrue(55 < out[30, 18] < 105)
        np.testing.assert_array_equal(out[a == 255], a[a == 255])
        np.testing.assert_array_equal(out[a == 0], a[a == 0])

    def test_prompt_core_and_external_surface(self):
        a = np.zeros((80, 120), np.uint8)
        a[15:55, 25:95] = 255
        b = a.copy()
        b[15:35, 25:95] = 0
        code = pack_alpha(b)
        def call(box, frames):
            changes = dict.fromkeys(frames, code)
            stats = Counter()
            protect_selection(changes, 1, box, lambda i: (a, a > 255), stats, {0,1,2,3,5})
            return changes, stats
        changes, stats = call([20, 10, 100, 60], [0,1,3,5])
        self.assertEqual(stats['promptRollbacks'], 3)
        self.assertEqual(set(changes), {5})
        np.testing.assert_array_equal(unpack_alpha(changes[5], a.shape), b)
        self.assertFalse(call([20, 30, 100, 60], [0,1])[1])
        self.assertFalse(call([20, 10, 100, 60], [1])[1])
