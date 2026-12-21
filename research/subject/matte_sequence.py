"""Second, non-recursive validation of local matte and color decisions.

Evaluate *both* adjacent proposals before publishing a frame. A rollback is
local to a disagreement. Never warp a subject into a missing observation or
replace a moving contour using an average of unrelated frames.
"""
from collections import Counter
import cv2
import numpy as np

from matte_motion import bgr8, correspondence, crop_box, different_shot, region


def _appearance(image):
    hi = cv2.dilate(image, np.ones((3,3), np.uint8))
    lo = cv2.erode(image, np.ones((3,3), np.uint8))
    step = cv2.absdiff(hi, lo).max(axis=2)
    jump = step > 37
    gradient = cv2.morphologyEx(image,cv2.MORPH_GRADIENT,np.ones((5,5),np.uint8)).max(axis=2)
    # A soft focus or blurred edge does not warrant a step function.
    sharp = jump & (step.astype(float) >= gradient*.76)
    return sharp


def inspect(current, old, proposal, tint, occupied, views):
    """Review native ROI values using mutually visible, color-consistent pixels.

    old is the continuous candidate before hard keying. views contain the
    neighboring proposals, never the recursively corrected outputs.
    """
    report = Counter()
    if not views:
        return proposal, tint, report
    rgb = bgr8(current)
    differences = proposal.astype(np.float32)-old
    nearby = cv2.morphologyEx((proposal>=128).view(np.uint8), cv2.MORPH_GRADIENT,
                              np.ones((7,7),np.uint8)) > 0
    region_of_interest = (differences!=0) | nearby
    if tint is not None:
        region_of_interest |= tint.any(axis=2)
    if not region_of_interest.any():
        return proposal,tint,report
    pos = np.where(region_of_interest)
    before, after = old[pos].astype(np.float32), proposal[pos].astype(np.float32)
    protected = occupied[pos]
    votes = []
    for frame, other, other_old, corrections in views:
        if different_shot(rgb,frame):
            continue
        motion = correspondence(rgb, frame, precise=True)
        if motion is None:
            continue
        # A local edge can move subpixel distances with respect to optical
        # flow. Prefer an actual neighbouring surface to an interpolated
        # foreground/background blend at an occlusion.
        projected = motion.warp(other)[pos].astype(np.float32)
        ref = motion.warp(other_old)[pos].astype(np.float32)
        color = cv2.absdiff(rgb, motion.warp(bgr8(frame),nearest=True))[pos].max(axis=1)
        support = motion.confidence[pos]
        valid = (support > .39) & (color < 31)
        snapped = motion.warp(other,nearest=True)[pos].astype(np.float32)
        weight = np.clip((24.-color.astype(np.float32))/20., 0,1)
        estimate = projected*(1.-weight)+snapped*weight
        change = projected-ref
        hues = None
        if tint is not None and corrections is not None:
            values = motion.warp(corrections,nearest=True)[pos].astype(np.float32)
            hues = np.where(values==0,0,values-128)
        votes.append((valid, support, estimate, change, hues, projected))
    if not votes:
        return proposal,tint,report
    delta = differences[pos]
    same = np.zeros(len(before),bool)
    worse = np.zeros(len(before),np.uint8)
    reliable = np.zeros(len(before),np.uint8)
    color_votes = np.zeros(len(before),np.uint8)
    color_change = None
    if tint is not None:
        values = tint[pos].astype(np.float32)
        color_change = np.where(values==0,0,values-128)
    for valid, support, estimate, change, hues, _ in votes:
        reliable += valid
        same |= valid & ((np.abs(estimate-after)<20) |
                         ((np.abs(change)>18)&(change*delta>0)))
        worse += valid & (np.abs(estimate-after)>np.abs(estimate-before)+10)
        if hues is not None:
            color_votes += valid & (np.max(np.abs(hues-color_change),axis=1)<24)
    sharp = _appearance(rgb)
    steep = sharp[pos]
    one_sided = ((worse>=1)&~same)
    rollback = (delta != 0)&(one_sided | ((worse==2)&(reliable==2)))
    # An unconfirmed hardening is particularly destructive to soft alpha.
    rollback |= (~steep & (np.abs(delta)>10) & (before>18) & (before<237) &
                 ~same & (reliable>0))
    # A little extra coverage loss on every soft hair is visible in
    # motion. Require independent support for subtle hardening or erosion.
    rollback |= (~same & (np.abs(delta)<128) & (delta!=0) & ~steep)
    rollback |= ((delta<0) & (after<10) & (before>40) & ~same & (reliable>0))
    rollback &= ~(protected & (before<after))
    accepted = np.where(rollback, before, after)
    report['timeRollback'] = int(rollback.sum())
    if len(votes)==2:
        left, right = votes
        agreement = np.abs(left[5]-right[5])
        center = (left[5]+right[5])*.5
        # Eliminate a true one-frame spike only within the observed edge
        # band. Never smooth a moving hard contour or a genuine gap.
        change = center-accepted
        gradual = (accepted>6)&(accepted<249)&(np.abs(change)<90)
        glitch = (np.abs(change)>45) & (np.abs(center-before)+15 < np.abs(accepted-before))
        support = np.minimum(left[1],right[1])
        stable = (support>.44) & (agreement<62)
        safe = (stable & (gradual | glitch) & (~steep | (gradual & (np.abs(change)<39))) &
                nearby[pos] & ~protected & (np.abs(change)>5))
        adjustment = np.clip(change,-70,70)*np.minimum(.83,support*.93)
        accepted[safe] += adjustment[safe]
        report['timeRepair'] = int(safe.sum())
    result = proposal.copy()
    result[pos] = np.uint8(np.rint(accepted))
    if tint is not None:
        tint = tint.copy()
        bad = ((reliable>=2) & (color_votes==0) & (np.max(np.abs(color_change),axis=1)>18))
        clear = bad | (accepted==0) | (rollback & (np.abs(delta)>40))
        tint[pos[0][clear],pos[1][clear]] = 0
        report['colorRollback'] = int((bad & (values!=0).any(axis=1)).sum())
        if not tint.any():
            tint = None
    return result,tint,report


def review_sequence(indices, source, read, estimate, pinned=(), stats=None):
    """Bound the working set, including when a job spans many cuts.

    read(i) returns the immutable base plus independent attachment masks.
    estimate(i,base,parts,neighbors,backup) stores its pre-key alpha if any.
    Batches must include the two context frames on either side.
    """
    pending = {}
    indices = list(indices)
    def prepare(i):
        if i in pending:
            return
        row = read(i)
        if row is None or not row[0].any():
            pending[i] = None
            return
        base, parts = row
        near = [(j,other[0]) for j in (i-1,i+1)
                if (other:=read(j)) is not None and other[0].any()]
        backup = {}
        alpha,tint = estimate(i,base,parts,near,backup)
        if not alpha.any():
            alpha,tint = base,None
            if stats is not None:
                stats['frameFallback'] += 1
        pending[i] = base,parts,alpha,tint,backup.get('continuous',alpha)
    for k,i in enumerate(indices):
        prepare(i)
        if k+1<len(indices) and indices[k+1]==i+1:
            prepare(i+1)
        row = pending[i]
        if row is not None:
            base,parts,alpha,tint,old = row
            peers = [j for j in (i-1,i+1) if pending.get(j) is not None]
            if peers and i not in pinned:
                sl = region(crop_box(np.maximum(alpha,base),38))
                views = []
                for j in peers:
                    _,_,other,colors,reference = pending[j]
                    views.append((source[j][sl],other[sl],reference[sl],
                                  None if colors is None else colors[sl]))
                lock = np.zeros(alpha[sl].shape,bool)
                for part in parts:
                    if part is not None:
                        lock |= part[sl]>0
                candidate,delta,counts = inspect(source[i][sl], old[sl], alpha[sl],
                    None if tint is None else tint[sl],lock,views)
                if candidate.any():
                    alpha = alpha.copy()
                    alpha[sl] = candidate
                    if delta is not None:
                        tint = tint.copy()
                        tint[sl] = delta
                    else:
                        tint = None
                    if stats is not None:
                        stats.update(counts)
            yield i,(base,parts,alpha,tint)
        else:
            yield i,None
        for key in list(pending):
            if key < i:
                del pending[key]
