"""An intruder must be observed now and the actor on both temporal sides."""
import unittest

import numpy as np

from crossing_view import flanks, intercept, verify
from resegment import decide
from revisit_views import Pose, Proposal


def scene():
    original = np.zeros((154, 185), np.uint8)
    original[38:120, 45:107] = 255
    front = np.zeros_like(original, bool)
    front[16:145, 71:87] = True
    behind = np.where(original[:, :, None], [190, 41, 136], [20, 128, 40]).astype(np.uint8)
    frame = behind.copy()
    frame[front] = [62, 187, 206]
    visible = (original > 0) & ~front
    visible[38:92, 87:93] = False
    return frame, visible, front, (behind, original, (0., 0.))


class CrossingTest(unittest.TestCase):
    def test_require_views_both_sides_in_one_shot(self):
        data = {n:Pose((100, 80), 110, 4135, 95) for n in range(10)}
        data[4] = Pose((100, 80), 82, 1954, 79, .61)
        self.assertEqual(flanks(data, 4, 30), (3, 5))
        self.assertIsNone(flanks(data, 5, 30))
        data.pop(5)
        self.assertIsNone(flanks(data, 4, 30))
        image, mask, front, peer = scene()
        flash = (np.full_like(image, 254), *peer[1:])
        self.assertIsNone(verify(image, mask, 82, [(front, .92, 0), (front, .91, 1)],
                                 [peer, flash]))

    def test_only_a_surface_penetrating_the_actor_is_eligible(self):
        _, mask, front, _ = scene()
        aside = np.roll(front, 55, 1)
        for proposals in ([(front, .9, 1)], [(front, .96, 1), (front, .9, 1)],
                          [(front, .92, 0), (aside, .92, 1)], [(aside, .75, 0), (aside, .92, 1)]):
            self.assertIsNone(intercept(mask, 82, proposals))

    def test_recover_visible_limb_without_filling_a_weapon_or_same_color_rival(self):
        image, mask, front, peer = scene()
        flank = np.zeros_like(front)
        flank[28:115, 107:130] = True
        image[flank] = [190, 41, 136]
        candidates = [(part, .9, view) for view in (1, 2) for part in (front, flank)]
        info = verify(image, mask, 82, candidates, [peer, peer])
        self.assertIsNotNone(info)
        self.assertTrue(info.front[55, 78])
        self.assertTrue(info.actor[65, 89])
        self.assertFalse(info.actor[65, 108])
        # Each individual memory deliberately wants to restore both the
        # missing piece and the foreground occluder. Never paste from memory.
        predictions = peer[1] > 0
        predictions[54:80, 107:112] = True
        votes = np.array([predictions], np.uint8)*255
        evidence = [(Proposal(n, 'recover', .9, '', 1.), (votes, votes), False)
                    for n in (1, 9)]
        lock = np.zeros_like(mask)
        lock[64, 89] = True
        base = mask.view(np.uint8)*255
        verdict = decide(5, base, lock, evidence, None, [], crossing=info)
        self.assertTrue(verdict.restore[65, 89])
        self.assertFalse(verdict.restore[64, 89])
        self.assertFalse(verdict.restore[front | flank].any())
        self.assertFalse(decide(5, base, lock, evidence[:1], None, [], crossing=info).restore.any())
        votes[:, flank] = 255
        self.assertFalse(decide(5, base, lock, evidence, None, [], crossing=info).restore.any())


if __name__ == '__main__':
    unittest.main()
