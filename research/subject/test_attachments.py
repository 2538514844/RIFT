import json
from pathlib import Path
import tempfile
import unittest

import cv2
import numpy as np

from alpha_codec import pack_alpha
from attachments import candidates, filter_prediction, histogram, lookup, select
from score_alpha import metrics, read_prediction, score
from source_frames import Source, write_png


class AttachmentTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((300, 360), bool)
        self.body[102:192, 119:179] = True
        self.part = np.zeros_like(self.body)
        self.part[106:158, 109:119] = True
        self.seed = self.body | self.part
        self.masks = [self.body, self.seed, self.body, self.seed]
        self.info = [dict(quality=.9, multi=False)] * 4

    def test_require_whole_alternative_and_independent_views(self):
        s, pool, disputed, pts = next(candidates(self.seed, self.masks, self.info))
        self.assertTrue(len(pts))
        self.assertTrue(all(self.part[int(y), int(x)] for x, y in pts))
        def guess(view):
            return self.part[s], self.part.sum(), .9, view
        same = [guess(1)] * 4
        distinct = same+[guess(2)]
        self.assertIsNone(select(self.seed[s], pool, disputed, same))
        self.assertTrue(np.array_equal(select(self.seed[s], pool, disputed, distinct), self.part[s]))
        self.assertIsNone(select(self.seed[s], np.stack([self.seed[s]]*4), disputed, distinct))
        self.assertEqual(list(candidates(self.body, [self.body]*4, self.info)), [])

    def test_no_splitting_core_or_two_separate_limbs(self):
        body = self.seed.copy()
        middle = np.zeros_like(body)
        middle[102:192, 142:148] = True
        pool = np.stack([body, body, body & ~middle])
        self.assertIsNone(select(body, pool, middle, [(middle, middle.sum(), .9, i) for i in range(6)]))

    def test_extend_a_partial_attachment_only_with_color_and_view_support(self):
        half = self.part.copy()
        half[136:] = False
        image = np.zeros((*self.seed.shape, 3), np.uint8)
        image[self.body] = [200, 190, 193]
        image[self.part] = [60, 10, 10]
        pool = np.stack([self.seed, self.seed, self.seed & ~half, self.body])
        guesses = [(half, half.sum(), .9, i % 2) for i in range(4)]
        more = [(self.part, self.part.sum(), .82, i % 3) for i in range(9)]
        # A separate alternative covering the core can corroborate an item.
        # The larger mask is only an approximate match to that alternative.
        larger = self.seed.copy()
        larger[144:160, 119:145] = False
        pool[-1] = larger & ~self.part
        self.assertTrue(np.array_equal(select(self.seed, pool, half, guesses+more[:6], image), half))
        self.assertTrue(np.array_equal(select(self.seed, pool, half, guesses+more, image), self.part))
        image[self.part & ~half] = image[self.body][0]
        self.assertTrue(np.array_equal(select(self.seed, pool, half, guesses+more, image), half))

    def test_part_tracker_drift_protection_and_16_bit_colors(self):
        im = np.zeros((*self.seed.shape, 3), np.uint8)
        im[self.part] = [190, 80, 20]
        im[self.body] = [190, 190, 190]
        good = histogram(im, self.part)
        bg = histogram(im, self.body)
        col = good/(good+bg+.001)
        self.assertGreater(lookup(col, im[self.part]).mean(), .9)
        self.assertLess(lookup(col, im[self.body]).mean(), .1)
        p, q = self.seed.astype(np.float32), self.part.astype(np.float32)
        self.assertTrue(np.array_equal(filter_prediction(im, col, p, q, q), self.body))
        self.assertIs(filter_prediction(im, col, p, q, q*0), p)
        self.assertIs(filter_prediction(im, col, p, p, p), p)
        sixteen = im.astype(np.uint16)*257
        self.assertTrue(np.array_equal(filter_prediction(sixteen, col, p, q, q), self.body))
        im[self.part] = [190, 190, 190]
        self.assertIs(filter_prediction(im, col, p, q, q), p)


class ScoringTest(unittest.TestCase):
    def test_metrics_and_unmarked_frames(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            labels = root/'truth'
            labels.mkdir()
            g = np.uint8([[0, 0, 255], [255, 0, 255]])
            self.assertEqual(metrics(g, g > 127), (1., 1., 1.))
            write_png(labels/'0000.png', g)
            write_png(labels/'0002.png', g)
            (root/'request.json').write_text(json.dumps(dict(w=3, h=2, first=40, origin=40, last=42)))
            (root/'report.json').write_text(json.dumps(dict(count=3)))
            samples = [[40, 'anchor', 100, pack_alpha(g)], [42, 'lost', 0, '']]
            file = root/'samples.ndjson'
            file.write_text(''.join(json.dumps(s)+'\n' for s in samples))
            with self.assertRaises(ValueError):
                read_prediction(root)
            samples.append([41, 'auto', 95, pack_alpha(g)])
            file.write_text(''.join(json.dumps(s)+'\n' for s in samples))
            result = score(root, labels)
            self.assertEqual(result['all']['mean'], [.5]*3)
            self.assertEqual(result['prompt']['mean'], [1.]*3)
            self.assertEqual(result['held']['mean'], [0.]*3)
            self.assertEqual(result['held']['worstFrame'], 2)

    def test_original_dataset_never_reads_neighbor_labels(self):
        with tempfile.TemporaryDirectory() as d:
            image = np.full((32, 48, 3), 127, np.uint8)
            cv2.imencode('.jpg', image)[1].tofile(str(Path(d)/'00000.jpg'))
            write_png(Path(d)/'00000.png', 0*image)
            with Source(d, image_ext='.jpg') as src:
                self.assertEqual(src.count, 1)
                self.assertTrue(np.array_equal(src[0], image))
            with self.assertRaises(ValueError):
                Source(d, image_ext='.*')
