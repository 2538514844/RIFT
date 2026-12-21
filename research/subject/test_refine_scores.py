import unittest
from unittest.mock import patch

import numpy as np

from score_refine import alpha_error, instances, stability


class PairedTest(unittest.TestCase):
    def setUp(self):
        self.seed = np.zeros((96, 168), np.uint8)
        self.seed[15:80, 35:98] = 255

    def test_alpha_separates_hair_outside_initial_edge_from_local_progress(self):
        reference = self.seed.copy()
        reference[19:42, 98] = 180
        reference[19:42, 140] = 180
        final = self.seed.copy()
        final[19:42, 98] = 180
        data = alpha_error(dict(initial=self.seed, final=final), reference)
        self.assertEqual(data['mixedPixels'], 46)
        self.assertEqual(data['nearMixedPixels'], 23)
        self.assertEqual(data['final_nearMixedMAE'], 0)
        self.assertAlmostEqual(data['final_mixedMAE'], 90/255)
        self.assertGreater(data['initial_bandMAE'], data['final_bandMAE'])
        self.assertGreater(data['final_alphaMAE'], 0)
        with self.assertRaises(ValueError):
            alpha_error(dict(initial=self.seed), reference[::2,::2])

    def test_measure_each_item_separately_and_ignore_void(self):
        ids = (self.seed > 0).astype(np.uint8)*4
        ids[18:23, 98:106] = 1
        ids[30:76, 80:93] = 3
        ids[:2, :] = 255
        item = np.uint8(ids == 1)*255
        merged = np.maximum(self.seed,item)
        merged[:2,:] = 255
        row = instances(dict(initial=self.seed, item=item, final=merged), ids, 4, [1,3,5])
        self.assertEqual(row['item_object1'], 1.)
        self.assertEqual(row['item_object3'], 0.)
        self.assertIsNone(row['item_object5'])
        self.assertEqual(row['final_iou'], 1.)
        self.assertEqual(row['final_false'], 0)
        self.assertEqual(row['final_bodyRecall'], 1.)
        self.assertEqual(row['initial_object1'], 0.)
        with self.assertRaises(ValueError):
            instances(dict(initial=self.seed),ids,4,[4])

    def test_pair_uses_same_band_when_only_final_contour_changes(self):
        class Static:
            def __init__(self, size):
                self.confidence = np.ones(size, np.float32)
            def warp(self, mask):
                return mask
        image = np.zeros((*self.seed.shape, 3), np.uint8)
        previous = dict(initial=self.seed, final=self.seed)
        final = self.seed.copy()
        final[45,97] = 0
        with patch('score_refine.correspondence', lambda a,b:Static(a.shape[:2])):
            a = stability(image,image,dict(initial=self.seed,final=final),previous)
            final[32:52,112:128] = 255
            b = stability(image,image,dict(initial=self.seed,final=final),previous)
        self.assertEqual(a,b)
        self.assertGreater(a['final'],a['initial'])
