"""Verify a possible background object by following it until it separates.

A local view and a context view may both mistake an adjacent object for a
part of the subject. Neither a low vote nor a detached shape proves this.
Only edit a region after two separate tracks recover it *outside* the subject.
"""
from pathlib import Path

import cv2
import numpy as np

from resolve import bounds, consensus, iou

area = np.count_nonzero


def suspect(q, forward, backward):
    """Propose a substantial addition, avoiding narrow or interior details."""
    if len(forward) != 3 or len(backward) != 3:
        return None
    mask = q > .5
    total = area(mask)
    if total < 1600:
        return None
    # Forward reference and returning detail have distinct memories,
    # viewpoints and architectures. Both must oppose the main prediction.
    split = mask & (backward[2] < .48) & (forward[1] < .50)
    if area(split) < .075*total:
        return None
    diameter = 2*max(3, round(.06*np.sqrt(total)))+1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (diameter, diameter))
    # Opening is used only to localize a possible intruder. In particular
    # the subject mask itself is never eroded to separate touching shapes.
    strong = cv2.morphologyEx(split.view(np.uint8), cv2.MORPH_OPEN, kernel)
    _, ids, stats, _ = cv2.connectedComponentsWithStats(strong, 8)
    if len(stats) < 2:
        return None
    j = np.argmax(stats[1:, 4])+1
    if not .065*total < stats[j, 4] < .34*total:
        return None
    core = ids == j
    if min(forward[0][core].mean(), forward[2][core].mean()) < .70:
        return None
    neighborhood = cv2.dilate(core.view(np.uint8), kernel) > 0
    patch = split & neighborhood
    if area(patch) > .35*total or area(~mask & neighborhood) < .015*area(patch):
        return None
    support = (forward[0][patch].mean()+forward[2][patch].mean()
               -forward[1][patch].mean()-backward[2][patch].mean())*.5
    if support < .67:
        return None
    return patch, float(area(patch)/total * support**2)


def views(layers, returned, i):
    roi = bounds(layers+returned, i)
    forward = [layer.read(i, roi) for layer in layers]
    back = [layer.read(i, roi) for layer in returned]
    return roi, forward, back


def rejected(prob, forward, back):
    """Localize a rival in a clearer frame where the final mask rejects it.

    Both global passes must see it, but at least three other predictions
    must disagree. This patch is a prompt for the rival, never a deletion.
    """
    if len(forward) != 3 or len(back) != 3:
        return None
    total = area(prob > .5)
    if total < 1600:
        return None
    shared = np.minimum(forward[0], back[0])
    alternatives = np.stack([forward[1], back[1], forward[2], back[2]])
    conflict = (shared > .77) & ((alternatives < .42).sum(0) >= 3)
    if area(conflict) < .08*total:
        return None
    diameter = 2*max(3, round(.06*np.sqrt(total)))+1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (diameter, diameter))
    opened = cv2.morphologyEx(conflict.view(np.uint8), cv2.MORPH_OPEN, kernel)
    _, ids, stats, _ = cv2.connectedComponentsWithStats(opened)
    if len(stats) < 2:
        return None
    core = 1+np.argmax(stats[1:, 4])
    region = conflict & (cv2.dilate((ids == core).view(np.uint8), kernel) > 0)
    size = area(region)
    if not .08*total < size < .48*total or (prob[region] > .5).mean() > .20:
        return None
    support = shared[region].mean()-alternatives[:, region].mean()
    if support < .62:
        return None
    return region, float(support**2*size/total)


def nearby_conflicts(layers, returned, checks, n, radius, verified):
    """Use a separate view when no clear boundary exists during contact."""
    seeds = []
    for i in sorted(returned[0].info):
        if (i == n or checks[i].agree > .80 or not checks[i].area
                or any(abs(i-k) <= radius for k in verified)
                or any(i not in v.info or not v.info[i][4] for v in layers+returned)):
            continue
        _, front, back = views(layers, returned, i)
        candidate = rejected(consensus(front, back), front, back)
        if candidate is not None:
            seeds.append((candidate[1], i))
    used = []
    for strength, seed in sorted(seeds, reverse=True):
        if strength < .23 or any(abs(seed-i) <= radius for i in used):
            continue
        limits = []
        for step in (-1, 1):
            end = seed
            while abs(end-seed) < radius:
                nxt = end+step
                if nxt == n or nxt not in checks or not checks[nxt].area:
                    break
                end = nxt
            limits.append(end)
        if sum(limits[0] <= i <= limits[1] for _, i in seeds) < 2:
            continue
        used.append(seed)
        frames = [i for i in range(limits[0], limits[1]+1)
                  if abs(i-seed) <= .65*radius and checks[i].risk and all(i in v.info for v in returned)]
        if frames:
            yield seed, frames, limits


def events(layers, returned, checks, n, radius):
    """Cluster repeated disputes without ever crossing a prompt or a gap."""
    groups = []
    for i in sorted(returned[0].info):
        if i == n or not checks[i].area or any(i not in v.info or not v.info[i][4] for v in layers+returned):
            continue
        roi, forward, back = views(layers, returned, i)
        proposal = suspect(consensus(forward, back), forward, back)
        if proposal is None:
            continue
        if not groups or i-groups[-1][-1][0] > 4 or i-groups[-1][0][0] > radius:
            groups.append([])
        groups[-1].append((i, proposal[1]))
    for group in groups:
        if len(group) < 2:
            continue
        seed, strength = max(group, key=lambda x: x[1])
        if strength < .11:
            continue
        limits = []
        for step in (-1, 1):
            end = seed
            while abs(end-seed) < radius:
                nxt = end+step
                if nxt == n or nxt not in checks or not checks[nxt].area:
                    break
                end = nxt
            limits.append(end)
        frames = [i for i, _ in group if limits[0] <= i <= limits[1]]
        if len(frames) >= 2:
            yield seed, frames, limits


def separated(evidence, seed, limits, seed_area):
    """Require consecutive views of both objects present and apart."""
    for step, end in [(-1, limits[0]), (1, limits[1])]:
        previous = seed_area
        count = 0
        for i in range(seed+step, end+step, step):
            agree, mass, overlap = evidence[i]
            if (agree < .67 or not .36*seed_area < mass < 2.8*seed_area or
                    min(mass, previous) < .47*max(mass, previous)):
                break
            previous = mass
            count = count+1 if overlap < .12 and agree > .78 else 0
            if count >= 2:
                return True
    return False


def verify(layers, returned, objects, seed, limits, seed_area):
    evidence = {}
    for i in range(limits[0], limits[1]+1):
        if i == seed:
            continue
        views_back = returned if all(i in v.info for v in returned) else []
        # Compare the complete masks. Cropping at the suspect would bias the
        # agreement calculation that chooses between outward and return trips.
        roi = bounds(objects+layers+views_back, i)
        left, right = [o.read(i, roi) > .5 for o in objects]
        seen = left & right
        forward = [v.read(i, roi) for v in layers]
        back = [v.read(i, roi) for v in views_back]
        subject = consensus(forward, back)
        mass = area(seen)
        evidence[i] = iou(left, right), mass, area(seen & (subject > .48))/max(1, mass)
    return separated(evidence, seed, limits, seed_area)


def refine(q, forward, back, left, right):
    """Bound the deletion to the original dispute and two independent views."""
    seen = (left > .5) & (right > .5)
    inside = q > .5
    total = area(inside)
    if not total or area(seen & inside) < .55*area(seen):
        return q
    conflict = .5*(forward[1]+back[2])
    if area(inside & seen & (conflict < .55)) < .65*area(seen & inside):
        return q
    joint = np.sqrt(left*right)
    remove = ((joint > .58) & (conflict < .79)) | ((joint > .30) & (conflict < .42))
    # Keep any part that both independent views identify as body.
    remove &= ~((forward[1] > .62) & (back[2] > .62))
    if not .065*total < area(remove & inside) < .36*total:
        return q
    from resolve import subtract
    return subtract(q, remove)


def refine_contact(q, forward, back, left, right):
    """Limit a transported exclusion to a substantial exposed boundary."""
    from resolve import subtract
    inside = q > .5
    total = area(inside)
    seen = (left > .5) & (right > .5)
    clash = seen & inside
    overlap = area(clash)
    if (not .07*total < overlap < .36*total or overlap < .80*area(seen)
            or iou(left > .5, right > .5) < .88):
        return q
    low, high = np.minimum(forward[1], back[1]), np.maximum(forward[1], back[1])
    if low[clash].mean() > .38 or (low[clash] < .37).mean() < .60:
        return q
    edge = inside & ~cv2.erode(inside.view(np.uint8), np.ones((7, 7), np.uint8)).view(bool)
    def exterior(patch):
        _, ids, stats, _ = cv2.connectedComponentsWithStats(patch.view(np.uint8))
        hit = np.bincount(ids[edge], minlength=len(stats))
        keep = (stats[:, 4] > .04*total) & (hit > .025*stats[:, 4])
        keep[0] = False
        return keep[ids]
    joint = np.sqrt(left*right)
    remove = exterior((low < .63) & (joint > .56) & inside)
    # Cutting through a limb would leave an extra large detached island.
    # Tighten the local test, keeping the best independent context view.
    _, _, stats, _ = cv2.connectedComponentsWithStats((inside & ~remove).view(np.uint8))
    if area(stats[1:, 4] > .013*total) > 1:
        remove = exterior(remove & ((high < .70) | (joint > .87)))
    return subtract(q, remove)


def inspect(net, source, layers, returned, checks, n, side, root, progress):
    """Two fixed crops track the rival independently of the moving subject."""
    from inference import Maps, directions
    from propagate import propagate
    from source_frames import native_crop
    radius = max(6, round(.2*source.fps))
    confirmed = {}
    def requests():
        for group in events(layers, returned, checks, n, radius):
            yield group, suspect, refine
        for group in nearby_conflicts(layers, returned, checks, n, radius, confirmed):
            yield group, rejected, refine_contact
    for event, ((seed, frames, limits), detect, apply) in enumerate(requests()):
        roi, forward, back = views(layers, returned, seed)
        patch, _ = detect(consensus(forward, back), forward, back)
        x, y, r, b = roi
        xy = ((x+r)//2, (y+b)//2)
        small = max(192, round(.74*side/16)*16)
        tile, (l, t) = native_crop(source[seed], xy, small)
        u, v, w, h = cv2.boundingRect(patch.view(np.uint8))
        if not (l <= x+u and t <= y+v and x+u+w <= l+tile.shape[1] and y+v+h <= t+tile.shape[0]):
            continue
        mask = np.zeros(layers[0].shape, bool)
        mask[y:b, x:r] = patch
        windows = {i: xy for i in range(limits[0], limits[1]+1)}
        output = []
        progress(event+1)
        for size in (side, small):
            out = Maps(Path(root)/f'rival-{event}-{size}', mask.shape)
            out.add(seed, x, y, patch.astype(np.float32))
            for order in directions(seed, *limits):
                for i, dx, dy, p in propagate(net, source, order, mask, windows=windows, side=size):
                    if i != seed:
                        out.add(i, dx, dy, p)
            output.append(out)
        if verify(layers, returned, output, seed, limits, area(patch)):
            for i in frames:
                if i == seed or iou(*[o.read(i, bounds(output, i)) > .5 for o in output]) >= .75:
                    confirmed[i] = apply, output
    return confirmed
