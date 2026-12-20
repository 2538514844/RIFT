"""Recognize a brief external foreground crossing, independent of track memory."""
from dataclasses import dataclass

import cv2
import numpy as np

from recheck import gray
from resolve import mix, subtract

area = np.count_nonzero


@dataclass(frozen=True)
class Support:
    matches: np.ndarray
    membership: np.ndarray
    difference: np.ndarray


def temporal_support(source, layers, i, roi):
    """Match the current image to three source frames on each side.

    A gap or cut invalidates this check. Optical flow alone cannot tell an
    occluder from a limb, so it only supplies evidence for the object test.
    """
    if any(j not in layer.info or not layer.info[j][4]
           for j in range(i-3, i+4) for layer in layers):
        return None
    x, y, r, b = roi
    if min(r-x, b-y) < 48 or max(r-x, b-y) > 1024:
        return None
    h, w = layers[0].shape
    u, v = max(0, x-60), max(0, y-60)
    bounds = u, v, min(w, r+60), min(h, b+60)
    sl = np.s_[y-v:b-v, x-u:r-u]
    def crop(n):
        return gray(source[n][v:bounds[3], u:bounds[2]])
    current, raw = crop(i)
    flow = cv2.DISOpticalFlow.create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    flow.setFinestScale(0)
    flow.setVariationalRefinementIterations(3)
    gy, gx = np.indices(current.shape, dtype=np.float32)
    grid = np.dstack((gx, gy))
    light = np.zeros((b-y, r-x), np.float32)
    votes = np.zeros_like(light)
    difference = np.full_like(light, 255.)
    for j in (i-1, i+1, i-2, i+2, i-3, i+3):
        target, color = crop(j)
        motion = flow.calc(current, target, None)[sl]
        coords = grid[sl]+motion
        def warp(a):
            return cv2.remap(a, coords, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        error = np.linalg.norm(motion+warp(flow.calc(target, current, None)), axis=2)
        diff = np.sqrt(np.mean((raw[sl]-warp(color))**2, axis=-1))
        hit = warp(mix([layer.read(j, bounds) for layer in layers]))
        light += (hit > .5) & (diff < 20) & (error < 9)
        votes += np.exp(-np.square(diff/24)-.5*np.square(error/11))*hit
        np.minimum(difference, diff, out=difference)
    return Support(cv2.boxFilter(light, -1, (5, 5)), cv2.GaussianBlur(votes/6., (7, 7), 2), difference)


def competing_region(fg, weak, support, guesses):
    """Look for a distinct, larger object mostly outside the selected subject."""
    size, dispute = area(fg), area(weak)
    votes = np.zeros_like(support.membership)
    total = 0.
    for mask, quality, mass in guesses:
        if mass < 1.35*size or quality < .42:
            continue
        overlap = mask & fg
        count = area(overlap)
        if not .18*size < count < .74*size or count > .46*mass:
            continue
        conflicted = area(weak & overlap)
        if conflicted < .58*dispute or conflicted < .38*count:
            continue
        if (area(overlap & (support.matches > 2.)) > .18*count or
                support.membership[overlap].mean() > .22 or support.difference[overlap].mean() < 17.):
            continue
        votes[overlap] += quality
        total += quality
    return votes > .5*total if total else None


def resolve_crossing(prob, support, propose):
    """Limit edits to pixels inside the same crossing in both native crops."""
    if support is None:
        return prob
    fg = prob > .5
    size = area(fg)
    weak = fg & (support.membership < .11)
    if not .24*size < area(weak) < .78*size or area(fg & (support.difference > 24)) < .15*size:
        return prob
    outside = competing_region(fg, weak, support, propose(4.))
    if outside is None:
        return prob
    detail = competing_region(fg, weak, support, propose(2.4))
    if detail is None:
        return prob
    exclude = outside & detail
    if area(exclude) < .62*area(outside | detail) or area(exclude) > .67*size:
        return prob
    # Keep a supported edge touching the visible subject. Isolated patches
    # of matching color inside the occluder cannot override both views.
    stable = (support.matches > 3.5) & (support.membership > .55)
    if (exclude & stable).any():
        _, labels = cv2.connectedComponents((fg & (~exclude | stable)).view(np.uint8))
        keep = np.unique(labels[fg & ~exclude])
        exclude &= ~np.isin(labels, keep)
    return subtract(prob, exclude)
