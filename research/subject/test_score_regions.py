import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from alpha_codec import pack_alpha
from score_regions import score


class RegionTest(unittest.TestCase):
    def test_partial_and_noncontiguous_regions_include_lost_frames(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'request.json').write_text(json.dumps(dict(w=32, h=16, first=8, last=9, origin=8)))
            (root/'report.json').write_text(json.dumps(dict(count=2)))
            tile = np.full((16, 32), 127, np.uint8)
            tile[:5] = 255
            lines = [[8, 'anchor', 100, pack_alpha(tile)], [9, 'lost', 0, '']]
            (root/'samples.ndjson').write_text(''.join(json.dumps(line)+'\n' for line in lines))
            p = root/'regions.json'
            a = [[5, 0], [7, 0], [6, 3]]
            b = [[5, 6], [7, 6], [6, 9]]
            spec = dict(version=1, width=32, height=16, frames={0: {'test': [a, b]}, 1: {'test': [b]}})
            p.write_text(json.dumps(spec))
            first, last = score(root, p)
            self.assertEqual(first['coverage'], .5)
            self.assertAlmostEqual(first['opacity'], (255+127)/510, places=5)
            self.assertEqual(last['coverage'], 0.)
            a[1][0] = 32
            p.write_text(json.dumps(spec))
            with self.assertRaises(ValueError):
                score(root, p)
            (root/'samples.ndjson').write_text(json.dumps(lines[0]))
            with self.assertRaises(ValueError):
                score(root, p)
