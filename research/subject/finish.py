"""One source-native pass shared by the desktop and command line.

Tracker, attachment association and matte estimation have separate inputs.
Keep compressed alpha records and a bounded rolling set of local proposals.
"""
from collections import Counter
from pathlib import Path
import time

import cv2
import numpy as np

from alpha_codec import pack_alpha, unpack_alpha
from matte_motion import crop_box, region
from matting import aligned, refine
from ownership import (Proposal, diverse_views, discover, follow, merge_series,
                       ownership_series, partition, shortlist)


def encode(mask):
    if mask is None:
        return ''
    roi = crop_box(mask)
    return pack_alpha(mask[region(roi)], roi[:2], mask.shape) if roi else ''


def details(base, automatic, items, tint):
    """Emit the same native alpha consumed by playback, with a reversible recipe."""
    original = partition(base, items) if items else [base]
    refined = partition(automatic, items) if items else [automatic]
    layers = []
    for before, after in zip(original, refined, strict=True):
        layer = {'base': encode(before)}
        if before is not after and not np.array_equal(before, after):
            layer['auto'] = encode(after)
        layers.append(layer)
    while len(layers) > 1 and not layers[-1]['base'] and not layers[-1].get('auto'):
        layers.pop()
    result = {'layers': layers}
    if tint is not None:
        result['tint'] = [encode(tint[:, :, c]) for c in range(3)]
    return result


def detail_recovery(image, alpha, time_map, inspect):
    """Only revisit a persistent, connected missing area with fresh recognition."""
    size = np.count_nonzero(alpha > 127)
    if time_map is None or size < 240:
        return alpha
    missing = (time_map.unstable & (time_map.alpha > 210) &
               (time_map.weight > .64) & (alpha < 70))
    if np.count_nonzero(missing) < max(24, size*.009):
        return alpha
    near = cv2.dilate((alpha > 127).view(np.uint8), np.ones((9, 9), np.uint8)) > 0
    _, ids, stats, _ = cv2.connectedComponentsWithStats(missing.view(np.uint8))
    additions = np.zeros_like(missing)
    for k in np.flatnonzero((stats[:, 4] > max(18, size*.005)) & (stats[:, 4] < .16*size)):
        if k and np.count_nonzero((ids == k) & near) >= 3:
            additions |= ids == k
    if not additions.any() or np.count_nonzero(additions) > .20*size:
        return alpha
    primary = alpha > 127
    mask = inspect(image, primary | additions)
    if (mask is None or mask[primary].mean() < .9 or mask[additions].mean() < .7
            or np.count_nonzero(mask) > 1.45*size):
        return alpha
    result = alpha.copy()
    selected = mask & additions
    result[selected] = np.rint(time_map.alpha[selected]).astype(np.uint8)
    return result


class Finish:
    def __init__(self, request, root, emit):
        self.req, self.root, self.emit = request, Path(root), emit
        self.start = time.perf_counter()
        self.shape = request['h'], request['w']
        self.first = request['first']
        self.pin = request['origin']-self.first
        self.records, self.proposals = {}, []
        self.checks = {}
        self.exclusions = {}
        self.resegmented = {}
        self.reader = None
        self.estimator = None
        self.cutie = None
        self.stats = Counter()
        self.total = 0

    def status(self, message, progress):
        self.emit(message=message, progress=round(progress, 5))

    def preview(self, alpha, progress, message):
        self.emit(preview=[self.req['origin'], 'anchor', 100, alpha],
                  progress=round(progress*.72, 5), message=message)

    def inspect_items(self, predictor, image, seed, masks, info):
        self.status('正在检查主体边缘与相邻物件', .043)
        self.proposals = discover(predictor, image, seed, masks, info,
                                  self.req['first'] == self.req['last'], reader=self.reader)

    def record(self, i, state, score, code, combined):
        self.total += len(code)+len(combined or '')
        if self.total > 256*1024**2:
            raise ValueError('跟踪数据量超过限制，请缩短范围')
        self.records[i] = state, score, code, combined

    def configure(self, model, source, n, seed, attachment, parts, windows, side, limits, layers, revised):
        self.model, self.source, self.n, self.seed = model, source, n, seed
        self.parts, self.windows, self.side = parts, windows, side
        self.limits, self.tracks = limits, layers
        if revised:
            self.proposals = []
        if attachment is not None:
            first = Proposal(attachment[0], 1., 2, 1., attachment[1], verified=True)
            # Keep a further independent object if both hands are occupied.
            others = [p for p in self.proposals if
                      np.count_nonzero(p.mask & first.mask) < .20*min(
                          np.count_nonzero(p.mask), np.count_nonzero(first.mask))]
            self.proposals = [first, *others[:1]]

    def additional(self):
        """Use other reliable views when a hand is occluded at the prompt."""
        from sam2.sam2_image_predictor import SAM2ImagePredictor
        from resolve import bounds
        from inference import inspect_shape
        length = self.limits[1]-self.limits[0]+1
        if (length < max(7, round(.4*self.source.fps)) or 'alpha' in self.req or
                any(p.verified for p in self.proposals)):
            return []
        limit = min(8, 1+round(length/(self.source.fps*.60)))
        poses = diverse_views(self.records, self.pin, self.shape, self.source.fps, limit)
        proposals = []
        for j,i in enumerate(poses):
            if i == self.n:
                continue
            self.status(f'在不同姿态检查物件归属 · {j+1} / {len(poses)}', .73+.02*j/len(poses))
            roi = bounds(self.tracks, i)
            frame = self.source[i]
            masks = []
            for track in self.tracks:
                data = np.zeros(self.shape, bool)
                data[region(roi)] = track.read(i, roi) > .5
                masks.append(data)
            seed = unpack_alpha(self.records[i][3] or self.records[i][2], self.shape) > 127
            # A new broad segmentation is independent of every video memory.
            candidate = inspect_shape(self.model, frame, seed)
            if candidate is not None:
                masks.append(candidate)
            meta = [dict(quality=.9) for _ in masks]
            found = discover(SAM2ImagePredictor(self.model), frame, seed, masks, meta,
                             reader=self.reader)
            proposals.extend((i,p) for p in found)
        return proposals

    def associate(self, report):
        from inference import Maps
        self.status('正在核对附属物的接触与运动', .728)
        advice = [(self.n, p) for p in self.proposals]
        advice.extend(self.additional())
        selected = shortlist(advice, self.n, self.source.fps)
        report.update(semantic=self.reader is not None, itemProbes=len(advice))
        self.proposals = []
        del advice
        avoided = {i-self.first for i in report.get('crossings', [])}
        series = []
        for index, (pin, proposal) in enumerate(selected):
            tracks = self.parts if proposal.verified else []
            length = self.limits[1]-self.limits[0]+1
            if not tracks and length > 1:
                tracks = [Maps(self.root/f'item-{index}-{k}', self.shape) for k in (0,1)]
                steps = 0
                def progress():
                    nonlocal steps
                    steps += 1
                    if steps % 10 == 0:
                        self.status(f'正在独立跟踪附属物 · {index+1} / {len(selected)}',
                                    .75+.075*(index+steps/(2*length))/len(selected))
                follow(self.cutie, self.source, pin, proposal.mask, self.limits,
                       self.windows, self.side, tracks, progress)
            sequence = ownership_series(self.source, self.records, pin, proposal, tracks, self.shape,
                                        avoided, self.exclusions)
            if sequence and not merge_series(series, sequence, self.shape):
                series.append((proposal.verified, sequence))
        return series

    def mask_at(self, i, series):
        _, _, body, full = self.records[i]
        if not body:
            return None
        items = [unpack_alpha(s[i], self.shape) if i in s else None for _, s in series]
        mask = unpack_alpha(body, self.shape)
        # The inclusive tracker can place an unrelated shoulder edge a few
        # pixels differently. Enabling a prop must never erase the shoulder,
        # or leave the prop's rim on the body when the user hides its layer.
        if full:
            for (verified, _), part in zip(series, items, strict=True):
                if not verified or part is None:
                    continue
                inclusive = unpack_alpha(full, self.shape)
                near = cv2.dilate(part, np.ones((5, 5), np.uint8)) > 0
                claim = (part > 0) | (near & (mask < 128) & (inclusive > mask))
                np.maximum(part, inclusive, out=part, where=claim)
                break
        for code in self.exclusions.get(i, ()):
            remove = unpack_alpha(code, self.shape) >= 128
            if np.count_nonzero(remove & (mask >= 128)) < .25*np.count_nonzero(mask >= 128):
                mask[remove] = 0
        for part in items:
            if part is not None:
                np.maximum(mask, part, out=mask)
        return mask, items

    def enhance(self, i, base, parts, neighbors, backup=None):
        from inference import inspect_shape
        if i == self.pin and 'alpha' in self.req:
            return base, None
        frame = self.source[i]
        roi = crop_box(base, 28)
        sl = region(roi)
        target = base[sl]
        lock = np.zeros_like(target, bool)
        for part in parts:
            if part is not None:
                lock |= part[sl] > 0
        temporal = None
        if len(neighbors) == 2:
            temporal = aligned(frame[sl], target, [(self.source[k][sl], a[sl]) for k,a in neighbors])
        restored = detail_recovery(frame[sl], target, temporal,
                                   lambda img, seed: inspect_shape(self.model, img, seed))
        if restored is not target:
            self.stats['recoveredRegions'] += 1
        local = {}
        auto, shifts, counts = refine(frame[sl], restored, protect=lock, temporal=temporal,
                                      estimator=self.estimator, backup=local)
        if backup is not None and 'continuous' in local:
            backup['continuous'] = base.copy()
            backup['continuous'][sl] = local['continuous']
        self.stats.update(counts)
        tint = None
        if shifts is not None:
            tint = np.zeros_like(frame, dtype=np.uint8)
            tint[sl] = shifts
        result = base.copy()
        result[sl] = auto
        return result, tint

    def apply(self, report):
        import torch
        with torch.inference_mode():
            if 'edgeMode' in self.req:
                from edge_modes import TrackedContours, finish_edges
                from held_review import review
                contours = TrackedContours(self)
                contours.held = review(self, contours, report)
                report['heldFrames'] = len(contours.held)
                self.model = self.reader = self.cutie = None
                return finish_edges(self, contours, report)
            return self._apply(report)

    def _apply(self, report):
        import torch
        from revisit import revisit
        series = self.associate(report)
        self.resegmented, report['sceneReview'] = revisit(self, series)
        self.reader = None
        self.cutie = None
        length = len(self.records)
        self.status('正在分析孔洞、边缘与连续帧变化', .93)
        cache = {}
        total = 0
        from matte_sequence import review_sequence
        def read(k):
            if not 0 <= k < length:
                return None
            if k not in cache:
                cache[k] = self.mask_at(k, series)
                if k in self.resegmented and cache[k] is not None:
                    cache[k] = (unpack_alpha(self.resegmented[k], self.shape), cache[k][1])
            return cache[k]
        pins = {self.pin} if 'alpha' in self.req else set()
        from foreground import review
        evidence = Counter()
        def proposals():
            for i, row in review_sequence(range(length), self.source, read, self.enhance, pins, self.stats):
                cache.pop(i-1, None)
                yield i, row
        for i,row in review(proposals(), self.source, pins, evidence):
            state, score, code, _ = self.records[i]
            detail = {'layers': [{'base': ''}]}
            if row is not None:
                base,items,auto,tint = row
                detail = details(base, auto, items, tint)
                if i in self.resegmented:
                    initial, _ = self.mask_at(i, series)
                    # Save the independent pre-edge observation. Re-polishing
                    # a project must not resurrect discarded background, and
                    # switching off refinement must reveal the initial matte.
                    prior = partition(initial, items)[0] if items else initial
                    layer = detail['layers'][0]
                    saved = encode(prior)
                    if saved != layer['base']:
                        layer['scene'] = layer['base']
                        layer.setdefault('auto', layer['scene'])
                        layer['base'] = saved
                if i in self.exclusions:
                    old = unpack_alpha(self.records[i][2], self.shape)
                    old[base > 0] = 0
                    if old.any():
                        detail['layers'][0]['excluded'] = encode(old)
                code = encode(auto)
            total += sum(len(v) for p in detail['layers'] for v in p.values())+sum(map(len,detail.get('tint', [])))
            if total > 256*1024**2:
                raise ValueError('精修结果过大，请缩短区间以保留原始质量')
            self.emit(sample=[self.first+i, state, score, code], detail=detail)
            if i%5 == 0 or i+1 == length:
                self.status(f'按原图精修局部 · {i+1} / {length}', .93+.069*(i+1)/length)
        report['foregroundReview'] = {k:int(v) for k,v in evidence.items()}
        item_frames = {k for _, s in series for k in s}
        report.update(refineVersion=2, refinement={k:int(v) for k,v in self.stats.items()},
                      movingPast=len(self.exclusions),
                      matteTiles=self.estimator.tiles if self.estimator else 0,
                      trackSeconds=report['seconds'], seconds=round(time.perf_counter()-self.start, 3),
                      firstItem=self.first+min(item_frames) if item_frames else None,
                      separated=len(item_frames), items=[len(s) for _, s in series])
        if torch.cuda.is_available():
            report.update(peakMiB=torch.cuda.max_memory_allocated()//2**20)
        self.emit(report=report, message='主体与智能精修已完成', progress=1)
        return report
