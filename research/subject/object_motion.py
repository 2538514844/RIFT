"""Temporal evidence for removing a foreground object from a merged mask."""
import cv2
import numpy as np

from matte_motion import bgr8, crop_box, region


def independent_motion(observations, fps):
    """Find an object passing through the subject, in either direction.

    A missed detection is never evidence of separation. Both independent
    tracks must agree on a visible object away from the moving subject.
    Require relative displacement during contact as well, so picking up
    an object after approaching it doesn't create a lasting veto.
    """
    opposed = set()
    window = max(5, round(fps*.24))
    for i, here in observations.items():
        if not here.visible or here.inside < .19:
            continue
        run = []
        for direction in (-1, 1):
            for step in range(window+1):
                j = i+direction*step
                v = observations.get(j)
                if (v is None or v.agreement < .74 or v.match < .33 or
                        not .64 <= v.size/here.size <= 1.55):
                    break
                if direction < 0 or step:
                    run.append((j, v))
        if len(run) < 5:
            continue
        run.sort()
        scale = here.size**.5
        clear = [v for _, v in run if v.gap > max(3., .30*scale) and v.inside < .08]
        contact = [(k,v) for k,v in run if v.visible and v.inside > .25]
        if len(clear) < 2 or len(contact) < 2:
            continue
        def displacement(a,b):
            body = b.body-a.body
            item = b.center-a.center
            return np.linalg.norm(item-body), max(np.linalg.norm(item), np.linalg.norm(body))
        drift, motion = displacement(run[0][1], run[-1][1])
        if drift < max(.15*here.scale, 1.4*scale, .68*motion):
            continue
        # A held object can move with the hand after a pickup. Only veto a
        # part that continues to slide across the subject during overlap.
        nearby = [v for k,v in contact if abs(k-i) <= max(3, window//2)]
        if len(nearby) < 2:
            continue
        slip, travel = displacement(nearby[0], nearby[-1])
        if slip < max(.48*scale, .70*travel):
            continue
        if any(np.linalg.norm(v.center-here.center) < .33*drift or
               np.linalg.norm(v.body-here.body) < .33*drift or
               np.dot(v.body-here.body, v.center-here.center) < 0 for v in clear):
            opposed.add(i)
    return opposed


class RigidView:
    """Recheck the boundary of a small rigid proposal at its tracked location.

    If the scale, shape or actual pixels disagree (e.g. an occlusion),
    keep the tracker result. This never searches for a new instance.
    """
    def __init__(self, frame, mask):
        sl = region(crop_box(mask))
        self.mask = mask[sl].copy()
        self.image = bgr8(frame[sl]).copy()

    def align(self, frame, candidate, *, removal=False):
        """A removal needs a pixel bound even if a tracker merges with a hand.

        For a nearly identical rigid appearance, tolerate moderate overgrowth
        of the tracker, but restrict removal to the actually matched pixels.
        Do not extrapolate a hidden surface through a foreground occluder.
        """
        h, w = self.mask.shape
        if max(h,w) > 384 or not candidate.any():
            return candidate
        pad = max(3, round((.25 if removal else .13)*min(w,h)))
        l,t,r,b = crop_box(candidate, pad)
        limit = 2.8 if removal else 2.
        if r-l < w or b-t < h or r-l > limit*w or b-t > limit*h:
            return candidate
        patch = bgr8(frame[t:b, l:r])
        loss = cv2.matchTemplate(patch, self.image, cv2.TM_SQDIFF,
                                 mask=self.mask.astype(np.uint8))
        y, x = np.unravel_index(loss.argmin(), loss.shape)
        residual = cv2.absdiff(patch[y:y+h,x:x+w], self.image)
        err = residual[self.mask]
        if err.mean() > 5 or (err.max(1) > 20).mean() > .06:
            return candidate
        match = np.zeros_like(candidate)
        match[y+t:y+t+h,x+l:x+l+w] = self.mask
        fraction = .50 if removal else .76
        if np.count_nonzero(match & candidate) < fraction*np.count_nonzero(match | candidate):
            return candidate
        if removal:
            match[y+t:y+t+h,x+l:x+l+w] &= residual.max(2) <= 20
        return match
