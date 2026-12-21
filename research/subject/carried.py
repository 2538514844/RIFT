"""Cross-validate compact attachments with two or more independent seeds.

A large single-instance mask sometimes joins clothing and an identically
colored prop. Use the components on which independent dual tracks agree.
Keep the original alpha where the object overlaps the person.
"""
from collections import defaultdict
from dataclasses import dataclass

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from matte_motion import crop_box, region
from object_motion import independent_motion
from ownership import describe, related
from paired_motion import consensus
from resolve import edge_alpha, iou

area = np.count_nonzero


@dataclass
class Candidate:
    evidence: object
    code: str
    named: bool
    rank: float


def _vote(tracks, i, roi):
    observations = []
    for track in tracks:
        joint = track.at(i, roi)
        if joint is None:
            continue
        actor, a, actor_agreement = consensus(joint, 0)
        estimate, supported, _ = consensus(joint, 1)
        if actor_agreement < .55 or area(supported > 125) < 20:
            continue
        observations.append((estimate, supported, actor))
    if len(observations) < 2:
        return None
    # More than one seed must claim the part. Repeated voting by the two
    # fields of view from the same observation never satisfies this test.
    estimates, lower, actor = (np.stack(group) for group in zip(*observations))
    support = np.sum(lower >= 107, axis=0)
    foreground = np.partition(estimates, -2, axis=0)[-2]
    selected = (support >= 2) & (foreground >= 129)
    if not selected.any():
        return None
    visible = np.sum(actor > 182, axis=0) >= 2
    return selected, estimates, lower, foreground, visible


def _hypotheses(i, tracks, frame, alpha, roi, reader):
    data = _vote(tracks, i, roi)
    if data is None:
        return []
    chosen, estimates, lower, foreground, visible = data
    original = alpha[region(roi)]
    keep = original >= 128
    total = area(keep)
    n, ids, stats, _ = cv2.connectedComponentsWithStats(chosen.view(np.uint8))
    parts = []
    for j in range(1, n):
        _, _, w, h, count = stats[j]
        if (count < max(22, total*.006) or count > .31*total or
                min(w, h) < max(5, .42*max(w, h)) or count < .44*w*h):
            continue
        part = ids == j
        # A sleeve and a box may have the same colors. Limit each seed's
        # vote to a component adjoining this exact physical observation.
        common = []
        for raw, confirmed in zip(estimates, lower, strict=True):
            votes = (raw > 127) & (confirmed > 107)
            if votes[part].mean() < .61:
                continue
            _, labels = cv2.connectedComponents(votes.view(np.uint8))
            best = 1+np.bincount(labels[part], minlength=2)[1:].argmax()
            common.append(iou(labels == best, part))
        if len(common) < 2 or sorted(common)[-2] < .40:
            continue
        agreement = float(np.mean(sorted(common)[-2:]))
        # A credible contact can lie in the wrist the primary mask missed.
        # Only use extra contact pixels in immediate reach of the actual
        # actor. This cannot attach a remote object to a false blob.
        near = cv2.dilate(keep.view(np.uint8), np.ones((11, 11), np.uint8)) > 0
        body = (keep | (visible & near)) & ~part
        e = describe(body, part, roi[:2], agreement, 1., float(keep[part].mean()))
        if e is None or e.gap > max(3., .031*e.scale) or e.size > .36*total:
            continue
        if not e.visible:
            # One uncertain row in both independently predicted layers is
            # quite common around a thin grip. The temporal test is still
            # required and the gap itself is never filled here.
            if agreement < .78 or e.gap > .13*count**.5 or e.extent > .62:
                continue
            e.visible = True
        parts.append((part, e, agreement))
    if not parts:
        return []
    hints = reader(frame, [p[0] for p in parts])
    result = []
    for (part, evidence, confidence), hint in zip(parts, hints, strict=True):
        named = hint.kind == tracks[0].proposal.kind and hint.supported
        if hint.rejected or (not named and confidence < .62):
            continue
        prob = np.where(part, foreground/255., 0.).astype(np.float32)
        matte = edge_alpha(frame, prob)
        matte[part & keep] = original[part & keep]
        matte[~part & keep] = 0
        score = confidence+.23*named+.05*evidence.near
        result.append(Candidate(evidence, pack_alpha(matte, roi[:2], alpha.shape),
                                bool(named), score))
    return result


def confirmed(rows, fps, seeds):
    """Check identity, grip continuity, relative slip and loss of visibility."""
    evidence = {i: p.evidence for i, p in rows.items()}
    veto = independent_motion(evidence, fps)
    if len(rows) < max(4, round(.10*fps)) or sum(p.named for p in rows.values()) < .25*len(rows):
        return {}
    # Two distinct seeds must have tracked back to the same part in each
    # other's original observation. A prop lying on the ground will not
    # validate a different item the actor encounters later in the clip.
    if sum(i in rows and i not in veto for i in seeds) < 2:
        return {}
    result = {}
    radius = max(3, round(.12*fps))
    for i, candidate in rows.items():
        if i in veto:
            continue
        peers = [i]
        for direction in (1, -1):
            prev = candidate.evidence
            for d in range(1, radius+1):
                j = i+d*direction
                if j not in rows or j in veto or not related(prev, evidence[j], 1.65):
                    break
                peers.append(j)
                prev = evidence[j]
        support = sum(rows[j].named for j in peers)
        if (len(peers) < 3 or support < min(2, len(peers)//2)
                or not candidate.named and candidate.evidence.agreement < .66):
            continue
        result[i] = candidate.code
    return result


def separate(tracks, data, source, reader, read):
    groups = defaultdict(list)
    for t in tracks:
        if t.proposal.mode == 'object':
            groups[t.proposal.kind].append(t)
    for group in groups.values():
        if len(group) < 2 or reader is None:
            continue
        rows = {}
        for i in sorted(data):
            if sum(all(i in m for m in t.labels) for t in group) < 2:
                continue
            alpha, _ = read(i)
            roi = crop_box(alpha, max(12, round(.36*data[i].span)))
            candidates = _hypotheses(i, group, source[i][region(roi)], alpha, roi, reader)
            if candidates:
                rows[i] = max(candidates, key=lambda p:p.rank)
        result = confirmed(rows, source.fps, {t.proposal.frame for t in group})
        if result:
            yield result
