"""Cross-check a merged video subject against other poses and visible surfaces.

An accepted decision is local. Never replace a complete frame with a
different model's mask. The source observations used here are immutable.
"""
from collections import Counter
from dataclasses import dataclass

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from matte_motion import bgr8, crop_box, region, correspondence, different_shot
from paired_motion import consensus
from resolve import edge_alpha, subtract
from revisit_views import continuous
from scene_plate import reconstruct

area = np.count_nonzero
K3 = np.ones((3, 3), np.uint8)


def _center(mask):
    moments = cv2.moments(mask.view(np.uint8), binaryImage=True)
    return np.array([moments['m10'], moments['m01']])/max(1., moments['m00'])


def independent(track, data, shape):
    """A changing radius alone is not proof of two objects.

    Require visible, independently moving, consistently distinct instances
    over time. Outside proposals must also have been seen clear of the actor.
    """
    if track.proposal.mode not in ('split', 'outside'):
        return False
    rows = []
    clear = 0
    for i in sorted(set(track.labels[0]) & set(track.labels[1])):
        x, y = data[i].center
        d = max(68, round(data[i].span*1.1))
        roi = max(0, int(x)-d), max(0, int(y)-d), min(shape[1], int(x)+d), min(shape[0], int(y)+d)
        joint = track.at(i, roi)
        if joint is None:
            continue
        actor, a, primary = consensus(joint, 0)
        second, z, agreement = consensus(joint, 1)
        m, p = a >= 125, z >= 125
        if (agreement < .57 or primary < .55 or area(m) < .24*data[i].size
                or area(p) < max(45, .05*data[i].size)):
            continue
        span = max(cv2.boundingRect(m.view(np.uint8))[2:])
        relative = (_center(p)-_center(m))/max(12, span)
        rows.append((i, relative, area(p)/area(m)))
        contact = (cv2.dilate(m.view(np.uint8), K3, iterations=2) > 0) & p
        if area(contact) < .025*area(p):
            clear += 1
    if len(rows) < 5 or (track.proposal.mode == 'outside' and clear < 2):
        return False
    positions = np.stack([r[1] for r in rows])
    spread = np.linalg.norm(np.percentile(positions, 90, axis=0)-np.percentile(positions, 10, axis=0))
    small, large = np.percentile([r[2] for r in rows], [15, 85])
    return spread > .25 or (spread > .14 and large > 2.2*small)


def _components(mask, evidence, minimum, *, fraction=.20, touches=None):
    """Require evidence inside every changed component, including holes."""
    count, ids, stats, _ = cv2.connectedComponentsWithStats(mask.view(np.uint8))
    strong = np.bincount(ids[evidence], minlength=count)
    size = stats[:, 4]
    valid = (size >= minimum) & (strong >= np.maximum(2., fraction*size))
    if touches is not None:
        valid &= np.bincount(ids[touches], minlength=count) > 0
    valid[0] = False
    return valid[ids]


def _slivers(mask, removed, lock, votes, dispute):
    """Discard pieces stranded between an external surface and the old rim.

    Only consider a residual if the accepted split cut its connection. A
    detached accessory, a narrow wire and a visible island across an
    occluder can otherwise have a very similar shape.
    """
    count, ids, stats, _ = cv2.connectedComponentsWithStats((mask & ~removed).view(np.uint8))
    result = np.zeros_like(mask)
    if count <= 2:
        return result
    boundary = cv2.dilate(removed.view(np.uint8), K3) > 0
    limit = .085*area(mask)
    for j in np.flatnonzero((stats[:, 4] > 4) & (stats[:, 4] < limit)):
        if not j:
            continue
        x, y, w, h, size = stats[j]
        sl = np.s_[y:y+h, x:x+w]
        part = ids[sl] == j
        if (lock[sl][part].any() or np.mean(votes[sl][part] > 0) > .06 or
                area(part & boundary[sl]) < max(3, .035*size) or
                area(part & dispute[sl]) < .16*size):
            continue
        # When the remnant has no interior it may be a genuine detail.
        if cv2.erode(part.view(np.uint8), K3, borderType=cv2.BORDER_CONSTANT,
                     borderValue=0).any():
            result[sl] |= part
    return result


def _exposure(source, i, data, roi, primary, read):
    # At high frame rates consecutive frames can be duplicates. Look a bit
    # farther either side, but never across a tracking gap or shot boundary.
    step = max(2, round(.055*source.fps))
    low, high = continuous(data, i, step*5)
    order = [j for n in (1, 2, 3, 5) for j in (i-n*step, i+n*step) if low <= j <= high]
    return reconstruct(source, i, roi, primary, ((j, read(j)[0]) for j in order))


def _nearby(source, data, i, roi, read):
    """Validate visible detail against real neighbors, including color."""
    current = bgr8(source[i][region(roi)])
    for step in (-1, 1):
        j = i+step
        if j not in data:
            continue
        frame = bgr8(source[j][region(roi)])
        if different_shot(current, frame):
            continue
        motion = correspondence(current, frame, precise=True)
        if motion is None:
            continue
        other, _ = read(j)
        seen = motion.warp(other[region(roi)], nearest=True)
        error = cv2.absdiff(current, motion.warp(frame, nearest=True)).max(axis=2)
        valid = (motion.confidence > .33) & (error < 33)
        yield valid & (seen > 166), valid & (seen < 43)


@dataclass
class Verdict:
    remove: np.ndarray
    restore: np.ndarray
    strong: np.ndarray
    available: np.ndarray = None
    body: np.ndarray = None


def decide(i, original, lock, observations, plate, neighbors, fps=30, crossing=None):
    """Separate evidence for each direction. Disagreement always vetoes growth."""
    mask = original >= 128
    size = area(mask)
    split, rivals, certain = (np.zeros(mask.shape, np.uint8) for _ in range(3))
    before = np.zeros_like(mask)
    after = np.zeros_like(mask)
    foreground = np.zeros(mask.shape, np.uint8)
    recover = np.zeros_like(mask)
    occupied = np.zeros_like(mask)
    split_yes = np.zeros(mask.shape, np.float32)
    alternative = np.zeros(mask.shape, np.float32)
    preserved = np.zeros_like(split)
    side = np.zeros_like(split)
    new_body = np.zeros_like(split)
    verified = np.zeros_like(split)
    possible = np.zeros_like(split)
    close_split = False
    margin = max(4., fps*.25)
    for proposal, votes, external in observations:
        actor, lower, agreement = consensus(votes, 0)
        predicted = actor >= 128
        overlap = area(predicted & mask)
        if (agreement < .54 or overlap < .29*size or
                overlap < .48*area(predicted) or area(predicted) > 1.65*size):
            continue
        if proposal.mode in ('branch', 'split') and not external:
            continue
        if proposal.mode == 'object':
            # Only admitted after establishing a shared identity at
            # independent seeds. Check for the wrist or limb missing from
            # the original track, not just for the carried object itself.
            if agreement > .65 and overlap > .66*size and area(predicted) < 1.35*size:
                new_body += (lower >= 96) & (actor >= 128)
                verified += (lower >= 184)
                possible += (lower >= 32) & (actor >= 76)
            continue
        if proposal.mode in ('outside', 'split', 'branch'):
            other, minimum, match = consensus(votes, 1)
            if match < .42 or area(other >= 128) < .032*size:
                continue
            claim = (other >= 133) & (minimum > 73) & (actor < 111)
            occupied |= claim
            if external:
                weight = float(np.exp(-abs(i-proposal.frame)/margin))
                if proposal.mode == 'branch':
                    # Near an independent surface seed, a shoulder that
                    # was initially fused to the surface is visible again.
                    side += claim
                    alternative += (lower > 167)*weight
                elif proposal.mode == 'split':
                    close_split |= abs(i-proposal.frame) < margin
                    split += claim
                    split_yes += claim*weight
                    preserved += lower > 95
                else:
                    rivals += claim
                    if match > .70 and agreement > .75:
                        certain += (minimum >= 209) & (actor < 38)
        # A missing arm is not evidence that the object next to it should
        # be filled. Both sides of the event need to identify the pixels.
        if (proposal.mode in ('recover', 'outside') and agreement >= .60 and
                overlap >= .60*size and proposal.frame != i):
            visible = (lower > 163) & (actor > 185)
            foreground += visible
            if proposal.frame < i:
                before |= visible
            else:
                after |= visible
            if proposal.mode == 'recover':
                recover |= visible
    outside = cv2.erode(mask.view(np.uint8), K3) == 0
    # Two independent seeds plus the two fields of view from each seed.
    # A branch seeded on only one tile of a larger surface can still
    # label the adjacent tile as part of the person. Do not let this
    # relabel a unanimous separation by three two-view instance tracks.
    unanimous = (split >= 3) & (preserved == 0)
    shared = (split >= 2) & (side > 0)
    if side.any() and not close_split:
        # A stale memory can jump to a different limb. A new component
        # must still physically join the independently identified surface.
        touch = cv2.dilate((side > 0).view(np.uint8), K3) > 0
        continued = _components((split >= 2) & (side == 0) & mask & ~lock,
                                unanimous | (alternative < split_yes), 3,
                                fraction=.55, touches=touch)
        separated = shared | continued
    else:
        separated = shared | ((split >= 2) & (alternative < split_yes))
    several = separated | (rivals >= 2) | ((side >= 2) & (split >= 1))
    same = np.zeros_like(mask) if plate is None else plate.same
    different = np.zeros_like(mask) if plate is None else plate.different
    hard = several | ((certain > 0) & same)
    exposed = same & ~different
    confirmed = (rivals > 0) & ((certain > 0) | exposed) & (foreground == 0)
    # Interior matches without a path to the exterior may be parts of a
    # repeated texture on the actor. A plate can reopen a hole only when
    # there is a second, independent segmentation vote.
    plate_mask = _components(exposed & ~lock, same, max(24, .002*size),
                             fraction=.6, touches=outside & ~mask)
    interior = cv2.distanceTransform(mask.view(np.uint8), cv2.DIST_L2, 5)
    thin = mask & (cv2.dilate(interior, np.ones((5, 5), np.uint8)) < 2.8)
    plate_mask &= (foreground == 0) & ~thin
    potential = ((several | confirmed | plate_mask) & (original > 0) & ~lock)
    removed = _components(potential, hard | (certain > 0) | plate_mask,
                          max(10, .0009*size), fraction=.32)
    # A one-sided rival cannot overwrite the observation of a changed
    # foreground texture without a second independent vote.
    removed &= ~different | several
    extension = (before & after & recover & ~occupied & ~lock & ~same &
                 (foreground >= 2) & ~mask)
    plausible = ((possible >= 2) & (new_body >= 1) & (rivals == 0) &
                 (split == 0) & ~lock & ~same & ~mask)
    bridge = (new_body >= 2) & plausible
    old_votes = np.zeros(mask.shape, np.uint8)
    clear_votes = np.zeros_like(old_votes)
    if extension.any() or (removed & ~hard).any():
        for yes, no in neighbors:
            old_votes += yes
            clear_votes += no
    # Allow a visible occlusion when all the rival models agree. Do not
    # import the previously hidden surface via the optical flow itself.
    removed &= hard | (old_votes < 2)
    hard |= confirmed & (clear_votes > 0)
    near = cv2.dilate(mask.view(np.uint8), K3, iterations=4) > 0
    support = (old_votes > 0) & (clear_votes == 0)
    extension &= (clear_votes == 0) & (cv2.dilate(support.view(np.uint8), K3, iterations=2) > 0)
    restored = _components(extension, support, max(16, .0018*size), fraction=.52, touches=near)
    if crossing is not None:
        # A fast occluder invalidates the optical flow precisely at the
        # contour that needs repair. Re-open only pieces seen from both
        # temporal directions, in the unoccluded part of THIS frame.
        restore = (before & after & recover & (foreground >= 2) & crossing.actor &
                   ~crossing.front & ~occupied & ~lock & ~same & ~mask)
        exposed_part = _components(restore, foreground >= 2, max(12, .001*size),
                                   fraction=.8, touches=near)
        restored = (restored & ~crossing.uncertain) | exposed_part
        obscured = _components(mask & crossing.front & crossing.novel & ~lock & ~thin,
                              foreground < 2, max(12, .001*size), fraction=.44)
        removed |= obscured
        hard |= exposed_part | obscured
    # A missing limb can be absent in all neighboring primary masks. It
    # must follow the person in the secondary tracks and touch a visible
    # part. coherent() subsequently requires a second time observation.
    reach = cv2.dilate(near.view(np.uint8), K3, iterations=max(4, round(.46*size**.5))) > 0
    limbs = _components(bridge & reach, verified >= 1, max(24, .006*size),
                        fraction=.46, touches=near)
    restored |= limbs
    soft = plausible & reach & (cv2.dilate(limbs.view(np.uint8), K3, iterations=4) > 0)
    if separated.any():
        # Follow the disputed silhouette out to its real exterior to
        # avoid leaving a thin cut-out ring when one window is narrower.
        close = cv2.dilate(separated.view(np.uint8), K3, iterations=3) > 0
        extra = close & (preserved == 0) & ~lock & ((alternative < .1) | (split > 1)) & (original > 0)
        removed |= extra
        hard |= extra
        scraps = _slivers(mask, removed, lock, preserved, split > 0)
        removed |= scraps
        hard |= scraps
    # Roll back individual catastrophic decisions. Even two good segmenters
    # can agree about a different subject after a long occlusion.
    if area(removed & mask) > (.62 if (split >= 2).any() else .29)*size:
        removed[:] = False
    if area(restored) > .27*size:
        restored[:] = False
        soft[:] = False
    return Verdict(removed, restored & ~removed, hard | ((old_votes == 2) & restored),
                   soft & ~removed, mask & ~removed)


def apply(image, base, lock, decision):
    """Only recalculate opacity at the edited boundary, preserving other pixels."""
    if not (decision.remove.any() or decision.restore.any()):
        return base
    remain = subtract(base.astype(np.float32)/255, decision.remove)
    remain[decision.restore] = 1.
    changed = (remain > .5) != (base >= 128)
    border = cv2.dilate(changed.view(np.uint8), K3, iterations=2) > 0
    estimate = edge_alpha(image, remain)
    result = base.copy()
    result[decision.remove | (remain == 0)] = 0
    result[decision.restore] = 255
    adjust = border & (cv2.morphologyEx((remain > .5).view(np.uint8), cv2.MORPH_GRADIENT, K3) > 0)
    # Photometric estimation may soften a new edge but cannot reverse
    # high-confidence object membership or touch a confirmed item.
    use = adjust & ((estimate >= 128) == (remain > .5))
    result[use] = estimate[use]
    result[lock] = base[lock]
    return result if result.any() else base


def coherent(source, i, roi, proposal, peers):
    """Review both temporal sides. No proposed label can seed the next one."""
    if not peers:
        return Verdict(proposal.remove & proposal.strong, proposal.restore & proposal.strong,
                       proposal.strong)
    sl = region(roi)
    image = source[i][sl]
    delete = np.zeros_like(proposal.remove)
    grow = np.zeros_like(delete)
    seen = np.zeros(delete.shape, np.uint8)
    agree = np.zeros_like(seen)
    for j, bounds, other in peers:
        alternate = source[j][sl]
        if different_shot(image, alternate):
            continue
        motion = correspondence(image, alternate)
        if motion is None:
            continue
        x, y, r, b = roi
        u, v, e, f = bounds
        a, t, c, d = max(x, u), max(y, v), min(r, e), min(b, f)
        if c <= a or d <= t:
            continue
        occupied = other.restore if other.body is None else other.restore | other.body
        for match, predicted in ((delete, other.remove), (grow, occupied)):
            original = np.zeros(match.shape, np.uint8)
            original[t-y:d-y, a-x:c-x] = predicted[t-v:d-v, a-u:c-u]
            near = cv2.dilate(original, K3, iterations=2)
            match |= (motion.confidence > .31) & (motion.warp(near, nearest=True) > 0)
            if match is grow:
                supported = ((motion.confidence > .55) & (motion.distance < 14) &
                             (motion.coords[:, :, 0] >= a-x) & (motion.coords[:, :, 0] < c-x) &
                             (motion.coords[:, :, 1] >= t-y) & (motion.coords[:, :, 1] < d-y))
                seen += supported
                agree += supported & (motion.warp(original, nearest=True) > 0)
    # A two-view exposure or a confirmed single-frame occlusion need
    # not persist outside their own frame.
    accepted = proposal.restore & ((grow & ((seen < 2) | (agree > 0))) | proposal.strong)
    if proposal.available is not None:
        # Stabilize disagreements on the weak fringe only with actual
        # current-frame observations and valid matching pixels on both sides.
        accepted |= proposal.available & (agree >= 2)
    return Verdict(proposal.remove & (delete | proposal.strong), accepted, proposal.strong)


def review(source, data, tracks, read, progress=lambda i,n: None, crossing_at=None):
    """Stream native edits with at most three adjacent proposals in memory."""
    shape = source.h, source.w
    stats = Counter()
    rivals = list(tracks)
    authority = {id(t):independent(t, data, shape) for t in rivals}
    stats['independentSurfaces'] = int(sum(authority.values()))
    splits = [t for t in rivals if t.proposal.mode == 'split' and authority[id(t)]]
    for t in rivals:
        if t.proposal.mode != 'branch':
            continue
        # A detached branch can arbitrate an established split only when
        # two original tracks actually identify this surface at this pose.
        mask = unpack_alpha(t.proposal.code, shape) >= 128
        roi = crop_box(mask)
        shared = 0
        for split in splits:
            pair = split.at(t.proposal.frame, roi)
            if pair is not None:
                shared += np.mean(consensus(pair, 1)[0][mask[region(roi)]] > 110) > .54
        authority[id(t)] = shared >= 2
    result = {}
    pending = {}
    def propose(i):
        if i not in data:
            return
        alpha, protected = read(i)
        roi = crop_box(alpha, max(22, round(.21*data[i].span)))
        if roi is None:
            return
        sl = region(roi)
        if alpha[sl].size > 1150000:
            # The existing wide-frame background pass still runs in
            # engine.track. Never downsample a mask to force a local vote.
            stats['wideViewFallback'] += 1
            return
        observations = []
        for track in rivals:
            pair = track.at(i, roi)
            if pair is not None:
                observations.append((track.proposal, pair, authority[id(track)]))
        if not observations and data[i].risk < .12:
            return
        plate = _exposure(source, i, data, roi, alpha, read)
        if plate is not None:
            stats['plateFrames'] += 1
            stats['backgroundSamples'] += area(plate.same & (alpha[sl] >= 128))
        crossing = None
        if crossing_at and any(p.mode == 'recover' for p, _, _ in observations):
            crossing = crossing_at(i, roi, alpha)
            if crossing is not None:
                stats['occlusionViews'] += 1
        decision = decide(i, alpha[sl], protected[sl], observations, plate,
                          _nearby(source, data, i, roi, read), source.fps, crossing)
        pending[i] = roi, decision
    for step, i in enumerate(sorted(data)):
        if i-1 not in data:
            pending.clear()
            propose(i)
        propose(i+1)
        if step % 6 == 0:
            progress(step, len(data))
        if i in pending:
            roi, decision = pending[i]
            if decision.remove.any() or decision.restore.any():
                peers = [(j, *pending[j]) for j in (i-1, i+1) if j in pending]
                verified = coherent(source, i, roi, decision, peers)
                sl = region(roi)
                base, lock = read(i)
                prior = base[sl]
                new = apply(source[i][sl], prior, lock[sl], verified)
                if new is not prior and not np.array_equal(new, prior):
                    stats['removedPixels'] += area((prior >= 128) & (new < 128))
                    stats['restoredPixels'] += area((prior < 128) & (new >= 128))
                    result[i] = pack_alpha(new, roi[:2], shape)
        pending.pop(i-1, None)
    stats['changedFrames'] = len(result)
    return result, {k:int(v) for k,v in stats.items()}
