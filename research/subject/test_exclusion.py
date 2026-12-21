import unittest

import numpy as np

from exclusion import refine, refine_contact, rejected, separated, suspect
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

    def test_external_prompt_needs_two_global_masks_and_three_dissenting_views(self):
        alt = [self.full, self.plain, self.plain]
        region, strength = rejected(self.plain, alt, alt)
        self.assertGreater((region & self.part).sum(), .95*self.part.sum())
        self.assertGreater(strength, .23)
        self.assertIsNone(rejected(self.plain, alt, [self.plain]*3))
        self.assertIsNone(rejected(self.plain, self.fwd, self.fwd))
        self.assertIsNone(rejected(self.full, alt, alt))
        self.assertIsNone(rejected(self.full, self.fwd, []))

    def test_contact_remains_local_and_cannot_punch_an_interior_hole(self):
        all_views = [self.full]*3
        out = refine_contact(self.full, self.fwd, all_views, self.other, self.other)
        np.testing.assert_array_equal(out, self.plain)
        self.assertIs(refine_contact(self.full, all_views, all_views, self.other, self.other), self.full)
        self.assertIs(refine_contact(self.full, self.fwd, all_views, self.other, self.other*0), self.full)
        hole = np.zeros_like(self.plain)
        hole[45:102, 58:102] = 1.
        views = [self.full, self.full-hole, self.full]
        self.assertIs(refine_contact(self.full, views, all_views, hole, hole), self.full)
        # A soft competitor crossing an arm would split the original body.
        strip = np.zeros_like(self.plain)
        strip[60:90, 40:148] = .72
        views = [self.plain, self.plain*(strip == 0), self.plain]
        self.assertIs(refine_contact(self.plain, views, all_views, strip, strip), self.plain)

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
