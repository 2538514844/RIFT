import unittest

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from corrections import polish, process_edit, propagate_patch
from engine import validate_request
from matte_motion import different_shot
from matting import Temporal, aligned, refine, trimap


class MattingTest(unittest.TestCase):
    def setUp(self):
        self.src = np.zeros((116, 128, 3), np.uint8)
        self.alpha = np.zeros(self.src.shape[:2], np.uint8)
        self.alpha[18:93, 25:92] = 255
        self.src[self.alpha > 0] = [80, 188, 222]

    def test_exact_hard_edge_and_no_uniform_feather(self):
        a = self.alpha
        tri, dist = trimap(a)
        self.assertEqual(tri[44, 44], 255)
        self.assertEqual(tri[2, 1], 0)
        self.assertEqual(tri[17, 44], 128)
        out, tint, stats = refine(self.src, a)
        np.testing.assert_array_equal(out, a)
        self.assertIsNone(tint)
        self.assertGreater(stats['hard'], 30)
        self.assertLess(stats['unknown'], .3*a.size)
        np.testing.assert_array_equal(refine(self.src, a*0)[0], a*0)

    def test_motion_blur_fractional_opacity_and_rgb_cleanup(self):
        self.src[30:70, 92] = [40, 94, 111]
        self.src[30:70, 93] = [20, 47, 55]
        inp, src = self.alpha.copy(), self.src.copy()
        out, tint, stats = refine(src, inp)
        self.assertTrue(70 < out[56, 92] < 155)
        self.assertTrue(15 < out[56, 93] < out[56, 92])
        self.assertIsNotNone(tint)
        self.assertGreater(tint[55, 92, 0], 128)
        self.assertGreater(stats['spill'], 12)
        np.testing.assert_array_equal(src, self.src)
        np.testing.assert_array_equal(inp, self.alpha)
        np.testing.assert_array_equal(out, refine(src.astype(np.uint16)*257, inp)[0])
        self.assertEqual(out[39, 88], 255)

    def test_holes_fine_parts_and_local_write_limit(self):
        self.alpha[25:28, 33:35] = 0
        self.alpha[38:41, 58:61] = 0
        self.src[38:41, 58:61] = 0
        self.alpha[54, 91:125] = 255
        self.alpha[4, 4] = 255
        self.alpha[105, 88:115] = 255
        out, _, stats = refine(self.src, self.alpha)
        self.assertGreater(stats['holes'], 0)
        self.assertEqual(out[26, 34], 255)
        self.assertEqual(out[39, 60], 0)
        self.assertEqual(out[4, 4], 0)
        self.assertTrue(out[54, 92:125].all())
        self.assertTrue(out[105, 88:115].all())
        edit = np.zeros_like(self.alpha, bool)
        edit[26, 34] = True
        local, _, _ = refine(self.src, self.alpha, edit=edit)
        self.assertEqual(local[26, 34], 255)
        np.testing.assert_array_equal(local[~edit], self.alpha[~edit])

    def test_temporal_agreement_and_protection(self):
        mask = self.alpha.copy()
        mask[49:71, 92] = 210
        same = (self.src, self.alpha)
        time = aligned(self.src, mask, [same, same])
        self.assertIsNotNone(time)
        self.assertTrue(time.unstable[53, 92])
        self.assertIsNone(aligned(self.src, mask, [same]))
        self.assertIsNone(aligned(self.src, mask, [same, (self.src, self.alpha*0)]))
        out, _, _ = refine(self.src, mask, temporal=time)
        self.assertLess(out[53, 92], mask[53, 92])
        safe, _, _ = refine(self.src, mask, protect=mask > 0, temporal=time)
        self.assertEqual(safe[53, 92], mask[53, 92])

    def test_missing_region_cannot_drag_through_a_cut(self):
        self.assertTrue(different_shot(self.src, 255-self.src))
        self.assertFalse(different_shot(self.src, self.src))
        image = self.src.copy()
        image[36:74, 38:81] = np.random.default_rng(42).integers(50, 250, (38, 43, 3))
        series = [np.roll(image, 3*i, axis=1) for i in range(-2, 3)]+[255-image]
        mask = np.zeros_like(self.alpha, bool)
        mask[39:57, 48:65] = True
        value = mask.view(np.uint8)*125
        hits = {}
        def send(i, m, a):
            hits[i] = m, a
        why = propagate_patch(series, 2, 5, mask, value, self.alpha, send)
        self.assertIn('镜头', why)
        propagate_patch(series, 2, 0, mask, value, self.alpha, send)
        self.assertEqual(sorted(hits), [0, 1, 3, 4])
        for i, (m, a) in hits.items():
            ref = np.roll(mask, 3*(i-2), axis=1)
            self.assertGreater((m & ref).sum()/(m | ref).sum(), .90)
            self.assertTrue(np.all(a[m] == 125))
        hidden = image.copy()
        hidden[25:86, 34:85] = 0
        self.assertTrue(propagate_patch([image, hidden], 0, 1, mask, value, self.alpha, self.fail))

    def test_local_recompute_wire_and_scope(self):
        class Frames(list):
            w, h, count, fps = 128, 116, 1, 30
        mask = self.alpha.copy()
        mask[35:38, 33:36] = 0
        brush = mask*0
        brush[32:41, 30:40] = 255
        req = dict(w=128, h=116, fps=30, first=0, last=0, origin=0, nativeFrames=1, still=True,
                   edit=dict(mode='recompute', source=pack_alpha(mask), subject=pack_alpha(mask),
                             mask=pack_alpha(brush), value=''))
        validate_request(req)
        events = []
        process_edit(Frames([self.src]), req, '', lambda **e: events.append(e))
        self.assertEqual(events[-1]['report']['count'], 1)
        n, m, v = next(e['patch'] for e in events if 'patch' in e)
        self.assertEqual(n, 0)
        changed = unpack_alpha(m, mask.shape)
        self.assertTrue(np.all(unpack_alpha(v, mask.shape)[changed > 0] == 255))
        self.assertFalse(changed[brush == 0].any())
        for edit in ({'mode': 'anything'}, {**req['edit'], 'path': 'x'}):
            with self.assertRaises(ValueError):
                validate_request({**req, 'edit': edit})

    def test_existing_matte_without_inference_preserves_input_layers(self):
        class Frames(list):
            w, h, count, fps = 128, 116, 3, 30
        mask = self.alpha.copy()
        mask[35:38, 33:36] = 0
        item = np.zeros_like(mask)
        item[65, 92:120] = 147
        rows = [[0, pack_alpha(mask)], [1, pack_alpha(mask), pack_alpha(item)], [2, '']]
        req = dict(w=128, h=116, fps=30, first=0, last=2, origin=0, nativeFrames=3, polish=rows)
        validate_request(req)
        events = []
        polish(Frames([self.src]*3), req, lambda **e: events.append(e))
        self.assertEqual(events[-1]['report']['count'], 3)
        for i in range(3):
            n, detail = events[i]['polished']
            self.assertEqual(n, i)
            self.assertEqual([l['base'] for l in detail['layers']], rows[i][1:])
            if i < 2:
                alpha = unpack_alpha(detail['layers'][0]['auto'], mask.shape)
                self.assertEqual(alpha[36, 34], 255)
        for wrong in ([], rows[::-1], [[1]], [[4,'']], [[1,{}]]):
            with self.assertRaises(ValueError):
                validate_request({**req, 'polish': wrong})
