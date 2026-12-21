import unittest

import cv2
import numpy as np

from scene_plate import reconstruct, _consensus


def moving_object():
    r = np.random.default_rng(42)
    canvas = r.integers(10, 245, (220, 361, 3), dtype=np.uint8)
    canvas = cv2.GaussianBlur(canvas, (5, 5), .9)
    canvas[40:135, 120:150] = [80, 120, 110]
    frames, masks = [], []
    for dx, x in [(-8, 41), (-4, 57), (0, 130), (5, 215), (9, 232)]:
        im = np.roll(canvas, dx, axis=1)
        alpha = np.zeros(canvas.shape[:2], np.uint8)
        im[50:134, x:x+55] = [80, 120, 110]
        im[50:134, x+23:x+55] = [15, 235, 190]
        alpha[50:134, x:x+55] = 255
        frames.append(im)
        masks.append(alpha)
    masks[2][63:125, 185:207] = 255
    return frames, masks


class BackgroundPlate(unittest.TestCase):
    def test_registered_background_is_not_a_same_color_key(self):
        frames, masks = moving_object()
        rec = reconstruct(frames, 2, (90, 12, 237, 167), masks[2], enumerate(masks))
        self.assertIsNotNone(rec)
        self.assertGreaterEqual(rec.views, 2)
        exposed = np.s_[55:107, 100:112]
        self.assertGreater(rec.same[exposed].mean(), .92)
        self.assertGreater(rec.different[55:107, 68:86].mean(), .90)
        self.assertFalse(rec.same[55:100, 43:55].any())
        self.assertLess(cv2.absdiff(rec.color, frames[2][12:167, 90:237])[exposed].mean(), 2)

    def test_no_plate_for_missing_evidence(self):
        frames, masks = moving_object()
        roi = (100, 20, 237, 170)
        for views in ([(0, masks[0])], [(1, masks[2]), (3, masks[2])]):
            # Overlapping silhouettes do not expose enough of the selected area.
            same = [frames[2]]*5
            self.assertIsNone(reconstruct(same, 2, roi, masks[2], views))
        frames[1][:] = 255
        frames[3][:] = 255
        self.assertIsNone(reconstruct(frames, 2, roi, masks[2], [(1, masks[1]), (3, masks[3])]))

    def test_disagreeing_plates_and_occluded_samples(self):
        samples = np.zeros((4, 3, 5, 3), np.uint8)
        samples[:2] = 190
        samples[2:] = 20
        seen = np.ones(samples.shape[:3], bool)
        seen[2:, 0] = False
        seen[0, 1] = False
        rgb, counts = _consensus(samples, seen)
        self.assertTrue(np.all(rgb[0] == 190))
        self.assertTrue(np.all(rgb[1] == 20))
        self.assertTrue(np.all(counts[:2] == 2))
        self.assertFalse(counts[2].any())
