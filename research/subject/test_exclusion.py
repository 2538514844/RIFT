import unittest

import numpy as np

from exclusion import refine, separated, suspect
from resolve import subtract


class ExclusionTest(unittest.TestCase):
    def setUp(self):
        self.body = np.zeros((180, 240), bool)
        self.body[25:155, 40:148] = True
        self.part = np.zeros_like(self.body)
        self.part[55:118, 148:207] = True
        self.full = (self.body | self.part).astype(np.float32)
        self.plain = self.body.astype(np.float32)
        self.fwd = [self.full, self.plain, self.full]
        self.rev = [self.full, self.full, self.plain]
        self.other = self.part.astype(np.float32)

    def test_require_context_and_return_disagreement_at_exterior(self):
        patch, strength = suspect(self.full, self.fwd, self.rev)
        self.assertGreater((patch & self.part).sum(), .95*self.part.sum())
        self.assertGreater(strength, .11)
        self.assertIsNone(suspect(self.full, self.fwd, []))
        self.assertIsNone(suspect(self.full, self.fwd, [self.full]*3))
        self.assertIsNone(suspect(self.full, [self.full]*3, self.rev))
        middle = self.full.copy()
        middle[52:110, 75:128] = 0
        middle[55:118, 148:207] = 1
        self.assertIsNone(suspect(self.full, [self.full, middle, self.full],
                                  [self.full, self.full, middle]))

    def test_must_follow_same_rival_until_it_visibly_separates(self):
        inside = (.92, 500., .88)
        away = (.93, 510., .04)
        example = {0: inside, 1: inside, 3: inside, 4: away, 5: away}
        self.assertTrue(separated(example, 2, (0, 5), 500))
        for bad in ((.33, 490., .01), (.99, 22., .01)):
            self.assertFalse(separated({**example, 3: bad}, 2, (0, 5), 500))
        self.assertFalse(separated({**example, 4: inside}, 2, (0, 5), 500))
        self.assertFalse(separated(example, 2, (0, 4), 500))

    def test_cannot_remove_an_agreed_limb_or_replace_the_instance(self):
        result = refine(self.full, self.fwd, self.rev, self.other, self.other)
        self.assertTrue(np.array_equal(result, self.plain))
        self.assertIs(refine(self.full, self.fwd, self.rev, self.other, self.other*0), self.full)
        self.assertIs(refine(self.full, self.fwd, self.rev, self.full, self.full), self.full)
        self.assertIs(refine(self.full, [self.full]*3, [self.full]*3, self.other, self.other), self.full)
        protected = self.plain.copy()
        protected[75:89, 148:174] = 1
        result = refine(self.full, [self.full, protected, self.full],
                        [self.full, self.full, protected], self.other, self.other)
        self.assertTrue(np.array_equal(result, protected))

    def test_only_new_residue_is_removed(self):
        p = self.full.copy()
        p[26:27, 170:173] = 1
        p[70:71, 207:209] = 1
        p[100:108, 207:214] = 1
        q = subtract(p, self.part)
        self.assertTrue(q[26, 170])
        self.assertFalse(q[70, 207])
        self.assertTrue(q[103, 210])
        self.assertTrue(p[70, 207])
        self.assertIs(subtract(p, self.part & False), p)
