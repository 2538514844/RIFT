"""Coordinate an optional second segmentation without altering video memory."""
from collections import Counter
from functools import lru_cache

import numpy as np

from carried import separate
from crossing_view import inspect
from ownership import merge_series
from paired_motion import paths, track
from resegment import review
from revisit_views import poses, probe, recoveries, schedule, select


def protect_selection(changes, pin, box, read, stats, observed):
    """Veto a persistent split that discards a substantial part of the prompt.

    The trackers can agree on a split but disagree with the user about
    which of two touching objects to keep. An appendage extending outside
    the initial box is different from a core contained in its center.
    Only roll back destructive splits in this uninterrupted observation.
    """
    if not box or pin not in changes:
        return
    from alpha_codec import pack_alpha, unpack_alpha
    from matte_motion import crop_box, region

    def conflict(i):
        before, lock = read(i)
        after = unpack_alpha(changes[i], before.shape)
        foreground = before >= 128
        cut = foreground & (after < 128) & ~lock
        return before, after, cut, cut.sum()/max(1, foreground.sum())

    _, _, cut, ratio = conflict(pin)
    if ratio < .18:
        return
    x, y, r, b = box
    pad_x, pad_y = (r-x)//4, (b-y)//4
    center = np.s_[y+pad_y:b-pad_y, x+pad_x:r-pad_x]
    if cut[y:b, x:r].sum() < .94*cut.sum() or cut[center].sum() < .15*cut.sum():
        return
    # Do not discard a real isolated crossing on the strength of a box.
    neighbors = [j for j in (pin-1, pin+1) if j in changes]
    if not any(conflict(j)[-1] >= .12 for j in neighbors):
        return
    pending = [pin]
    for direction in (-1, 1):
        i = pin+direction
        while i in observed:
            if i in changes:
                pending.append(i)
            i += direction
    for i in pending:
        before, after, lost, fraction = conflict(i)
        if fraction < .08:
            continue
        # Keep additions, undo the destructive side of this split before
        # native edge refinement. Do not invent a mask on a lost frame.
        np.maximum(before, after, out=after, where=~read(i)[1])
        if np.array_equal(before, after):
            del changes[i]
        else:
            roi = crop_box(after)
            changes[i] = pack_alpha(after[region(roi)], roi[:2], before.shape)
        stats['promptRollbacks'] += 1
        stats['promptPixels'] += int(lost.sum())


def revisit(job, series):
    """Painted anchors are out of scope for automatic reinterpretation."""
    if (job.cutie is None or 'alpha' in job.req or
            job.limits[1]-job.limits[0]+1 < max(10, round(.28*job.source.fps))):
        return {}, {}
    data = poses(job.records, job.shape)
    if len(data) < 10:
        return {}, {}
    source = job.source
    stats = Counter()
    # Retain only a limited set of immutable, original observations. The
    # same job can span a long video on a small workstation.
    count = max(3, min(37, (144 << 20)//(2*source.w*source.h)))
    @lru_cache(maxsize=count)
    def read(i):
        base, parts = job.mask_at(i, series)
        lock = np.zeros(base.shape, bool)
        for item in parts:
            if item is not None:
                lock |= item > 0
        return base, lock

    candidates = []
    times = schedule(data, job.pin, source.fps)
    for j, i in enumerate(times):
        job.status(f'复查主体与相邻物体 · {j+1} / {len(times)}', .826+.023*j/len(times))
        alpha, protected = read(i)
        candidates.extend(probe(job.model, job.reader, i, source[i], alpha, protected))
    stats['viewProbes'] = len(times)
    points = select(candidates, source.fps)
    del candidates
    # A single compact shape does not prove an object is carried.
    counts = Counter(p.kind for p in points if p.mode == 'object')
    points = [p for p in points if p.mode != 'object' or counts[p.kind] > 1]
    points.extend(recoveries(data, source.fps))
    path = paths(data, job.shape)
    tracks = []
    for j, p in enumerate(points):
        def progress():
            job.status(f'核对前后帧归属 · {j+1} / {len(points)}', .85+.032*j/len(points))
        result = track(job.cutie, source, data, path, p, read(p.frame)[0], progress)
        if result is not None:
            stats[p.mode+'Tracks'] += 1
            tracks.append(result)
    job.cutie = None
    job.status('确认持有物和接触位置', .883)
    objects = list(separate(tracks, data, source, job.reader, read))
    accepted = set()
    for candidate in objects:
        if not merge_series(series, candidate, job.shape):
            if len(series) >= 8:
                continue
            series.append((False, candidate))
        accepted.update(candidate)
    stats['confirmedObjectFrames'] = len(accepted)
    # A rejected or occluded object must not grant its alternate body
    # prediction permission to grow the foreground in those frames.
    for t in tracks:
        if t.proposal.mode == 'object':
            t.labels = [{i: pair for i, pair in rows.items() if i in accepted}
                        for rows in t.labels]
    read.cache_clear()
    def status(n, total):
        job.status(f'比对原片中露出的背景 · {n+1} / {total}', .885+.044*n/total)
    def crossing_at(i, roi, alpha):
        return inspect(job.model, source, data, i, roi, alpha, read)
    changes, report = review(source, data, tracks, read, status, crossing_at)
    protect_selection(changes, job.pin, job.req.get('box'), read, stats, data)
    read.cache_clear()
    stats.update(report)
    stats['changedFrames'] = len(changes)
    return changes, {k:int(v) for k,v in stats.items()}
