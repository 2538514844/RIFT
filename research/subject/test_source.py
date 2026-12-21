import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from source_frames import Source, native_crop, model_rgb8, with_alpha, write_png
from box_prompt import box_views, check_box, choose_box


class SourceTest(unittest.TestCase):
    def test_native_alpha_dynamic_range_and_original_colors(self):
        alpha = np.arange(256, dtype=np.uint8).reshape(16, 16)
        for dtype, scale in [(np.uint8, 1), (np.uint16, 257)]:
            bgr = np.repeat((alpha.astype(dtype)*scale)[:, :, None], 3, axis=2)
            rgba = with_alpha(bgr, alpha)
            ok, buf = cv2.imencode('.png', rgba)
            self.assertTrue(ok)
            saved = cv2.imdecode(buf, cv2.IMREAD_UNCHANGED)
            np.testing.assert_array_equal(saved[:, :, :3], bgr)
            np.testing.assert_array_equal(saved[:, :, 3].astype(float)/np.iinfo(dtype).max, alpha/255.)
        with self.assertRaises(ValueError):
            with_alpha(bgr, alpha[:1])

    def test_native_grayscale_sequence(self):
        for dtype in (np.uint8, np.uint16):
            with self.subTest(dtype=dtype), tempfile.TemporaryDirectory() as d:
                gray = np.arange(256*256, dtype=dtype).reshape(256, 256)
                write_png(Path(d) / '灰度.png', gray)
                with Source(d) as src:
                    self.assertEqual(src[0].dtype, dtype)
                    self.assertFalse(src[0].flags.writeable)
                    np.testing.assert_array_equal(src[0], np.repeat(gray[:, :, None], 3, axis=2))

    def test_lossless_sequence_shuffled_and_native_edges(self):
        with tempfile.TemporaryDirectory() as d:
            raw = np.arange(60 * 40 * 3, dtype=np.uint16).reshape(40, 60, 3) * 8
            for i in range(5):
                write_png(Path(d) / f'帧{i}.png', raw + i)
            with Source(d, rate=60, cache_bytes=1) as src:
                self.assertEqual((src.count, src.w, src.h, src.fps), (5, 60, 40, 60))
                for i in [3, 0, 4, 1, 3]:
                    img = src[i]
                    self.assertTrue(np.array_equal(img, raw+i))
                    self.assertFalse(img.flags.writeable)
                    tile, origin = native_crop(img, (59, 39), 19)
                    self.assertEqual(origin, (41, 21))
                    self.assertTrue(np.array_equal(tile, (raw+i)[21:, 41:]))
                    self.assertTrue(np.array_equal(model_rgb8(img), np.rint((raw+i)[:, :, ::-1] / 257.).astype('uint8')))
                with self.assertRaises(IndexError):
                    src[-1]
                with self.assertRaises(IndexError):
                    src[5]

    def test_independent_decode(self):
        with tempfile.TemporaryDirectory() as d:
            path = str(Path(d) / 'video.avi')
            out = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*'FFV1'), 30., (80, 48))
            self.assertTrue(out.isOpened())
            rng = np.random.default_rng(358)
            frames = rng.integers(0, 256, (36, 48, 80, 3), dtype=np.uint8)
            for image in frames:
                out.write(image)
            out.release()
            with Source(path, cache_bytes=25000) as src:
                for n in (1, 3, 34, 20, 2, 0, 35, 18):
                    np.testing.assert_array_equal(src[n], frames[n])

    def test_box_bounds(self):
        for rect in [(0, 0, 0, 0), (0, 0, 6, 9.0), (-1, 0, 16, 20), (0, 0, 60, 11),
                     (10, 9, 0, 0), (10, 5, 14, 25), (0, 0, 3, 12)]:
            with self.assertRaises(ValueError):
                check_box((20, 40), rect)
        check_box((20, 40), (0, 0, 40, 20))

    def test_detached_parts_and_background(self):
        body = np.zeros((96, 128), bool)
        body[22:75, 38:74] = True
        body[56:68, 80:87] = True
        core = body.copy()
        core[:, 76:] = False
        foreign = np.zeros_like(core)
        foreign[:, :34] = True
        masks = [body, core, body, foreign, ~body]
        info = [dict(view=str(i), multi=False, quality=.83 if i < 3 else .98) for i in range(len(masks))]
        np.testing.assert_array_equal(choose_box(masks, info, (28, 12, 97, 81)), body)
        with self.assertRaises(ValueError):
            choose_box([foreign], info[:1], (38, 12, 97, 81))

    def test_box_views_keep_integer_origin_and_rgb(self):
        class Probe:
            def set_image(_, tile):
                _.image = tile
                inputs.append(tile)

            def predict(_, box, multimask_output):
                a, b = _.image.shape[:2]
                m = np.zeros((1, a, b), bool)
                x, y, X, Y = box.astype(int)
                m[0, y:Y+1, x:X+1] = True
                return m, [.75], None
        inputs = []
        shape = (540, 1300, 3)
        frame = np.random.default_rng(21).integers(0, 256, shape, dtype=np.uint8)
        before = frame.copy()
        box = (1110, 430, 1299, 538)
        masks, meta = box_views(Probe(), frame, box)
        np.testing.assert_array_equal(frame, before)
        self.assertEqual(len(meta), 2 * len(inputs))
        np.testing.assert_array_equal(inputs[1][:540], frame[:, -1024:, ::-1])
        for m in masks:
            self.assertEqual(int(m.sum()), 189 * 108)
            self.assertTrue(m[430:538, 1110:1299].all())
