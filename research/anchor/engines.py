"""Two local point trackers. Only measurements on the V1 background reach RANSAC."""
import hashlib
import os
from pathlib import Path
import sys

import cv2
import numpy as np

from contract import homography, require
from matte import background

WEIGHTS_SHA256 = '2670d4562ed69326dda775a26e54883925cd11b6fc9b24cb7aa9f8078bce7834'


def inside(mask, points):
    """Check bounds before indexing. Values outside the frame are never clamped in."""
    h, w = mask.shape
    rounded = np.rint(points)
    ok = ((points[:, 0] >= 0) & (rounded[:, 0] < w)
          & (points[:, 1] >= 0) & (rounded[:, 1] < h))
    x, y = rounded[ok].astype(np.int32).T
    ok[ok] = mask[y, x] != 0
    return ok


def seeds(image, alpha, region, limit=96):
    """Even out corner density so one patch of repeating texture cannot dominate."""
    homography(region)
    poly = np.rint(region).astype(np.int32)
    allowed = np.zeros_like(alpha)
    cv2.fillConvexPoly(allowed, poly, 255)
    allowed &= background(alpha, 10)
    raw = cv2.goodFeaturesToTrack(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY), 8*limit,
                                  .004, 7, mask=allowed, blockSize=5)
    require(raw is not None and len(raw) >= 6, '参考区域的可见背景特征不足，请扩大同一墙面的选区')
    x, y, w, h = cv2.boundingRect(poly)
    bins = {}
    for point in raw[:, 0]:
        cell = int((point[0]-x)*8/w), int((point[1]-y)*6/h)
        bins.setdefault(cell, []).append(point)
    ordered = sorted(((rank, k, point) for k, cell in enumerate(bins.values())
                      for rank, point in enumerate(cell)), key=lambda row: row[:2])
    return np.array([row[2] for row in ordered[:limit]], np.float32)


def directions(source, reference):
    return (range(reference, source['end']), range(reference, source['start']-1, -1))


def coarse_shift(previous, current, previous_bg, bg, points):
    """Estimate fast pans at quarter size. Only use uncovered portions of the template."""
    if len(points) < 6:
        return None
    x, y, w, h = cv2.boundingRect(points/4)
    size = (current.shape[1]//4, current.shape[0]//4)
    if min(w, h) < 8 or w > size[0] or h > size[1]:
        return None
    native = np.s_[4*y:4*(y+h), 4*x:4*(x+w)]
    tile = cv2.resize(previous[native], (w, h), interpolation=cv2.INTER_AREA)
    mask = cv2.resize(previous_bg[native], (w, h), interpolation=cv2.INTER_NEAREST)
    dst = cv2.resize(current, size, interpolation=cv2.INTER_AREA)
    dst[cv2.resize(bg, size, interpolation=cv2.INTER_NEAREST) == 0] = 0
    if cv2.countNonZero(mask) < w*h*.35 or cv2.meanStdDev(tile, mask=mask)[1].item() < 5:
        return None
    response = cv2.matchTemplate(dst, tile, cv2.TM_CCOEFF_NORMED, mask=mask)
    response[~np.isfinite(response)] = -1
    _, score, _, pt = cv2.minMaxLoc(response)
    return (np.float32(pt)-[x, y]).astype(np.float32)*4 if .45 <= score <= 1.001 else None


def optical_flow(frames, alpha, source, reference, points, *, retry=True, auto_region=False):
    """Pyramidal Lucas-Kanade, forward/backward round-trip check, no PyTorch."""
    args = dict(winSize=(23, 23), maxLevel=4,
                criteria=(cv2.TERM_CRITERIA_COUNT | cv2.TERM_CRITERIA_EPS, 24, .01))
    results = {}
    ref = cv2.cvtColor(frames[reference], cv2.COLOR_BGR2GRAY)

    def correspond(previous, current, p, shift, bg):
        flags = cv2.OPTFLOW_USE_INITIAL_FLOW
        q, valid, error = cv2.calcOpticalFlowPyrLK(previous, current, p, p+shift, flags=flags, **args)
        rev, back, _ = cv2.calcOpticalFlowPyrLK(current, previous, q, q-shift, flags=flags, **args)
        distance = np.linalg.norm(rev-p, axis=1)
        ok = (valid.ravel().astype(bool) & back.ravel().astype(bool)
              & (distance < 1.8) & (error.ravel() < 36) & inside(bg, q))
        return q, ok

    def walk(batch):
        # Bound the backwards cache even when scanning a long clip.
        for i in range(0, len(batch), 24):
            block = batch[i:i+24]
            gray = {n: cv2.cvtColor(frames[n], cv2.COLOR_BGR2GRAY) for n in sorted(block)}
            for n in block:
                yield n, gray.pop(n)

    for indices in directions(source, reference):
        previous = ref
        previous_bg = background(alpha[reference], 10)
        active = np.arange(len(points))
        p = points.copy()
        for n, current in walk(indices[1:]):
            bg = background(alpha[n], 10)
            shift = coarse_shift(previous, current, previous_bg, bg, p)
            if shift is None or np.linalg.norm(shift) < 20:
                shift = np.zeros(2, np.float32)
            q, ok = correspond(previous, current, p, shift, bg)
            if retry and ok.sum() < max(6, .5*len(p) if auto_region else 0):
                # Repeated architecture can produce a convincing, distant
                # peak. A click also includes a wide search margin whose
                # corners can move very differently in a fast pan. Test
                # smaller templates, but require more real, bidirectional
                # matches of the entire set to replace the initial guess.
                guesses = [shift]
                if shift.any():
                    guesses.append(np.zeros_like(shift))
                if auto_region:
                    center = np.median(p, axis=0)
                    labels = (p[:, 0] >= center[0]).astype(int) + 2*(p[:, 1] >= center[1])
                    for k in range(4):
                        part = p[labels == k]
                        if len(part) < 6:
                            continue
                        hint = coarse_shift(previous, current, previous_bg, bg, part)
                        if hint is not None and min(np.linalg.norm(v-hint) for v in guesses) >= 6:
                            guesses.append(hint)
                for hint in guesses[1:]:
                    local, matched = correspond(previous, current, p, hint, bg)
                    if matched.sum() >= max(6, ok.sum()+1):
                        q, ok = local, matched
            if ok.sum() < 6:
                # Retain the last usable source image to try again after a full occlusion.
                results[n] = (points[active[ok]], q[ok])
                continue
            p, active = q[ok], active[ok]
            if len(active) >= 8 and len(active) < .9*len(points):
                # Recover uncovered reference features using a robust motion guess
                # and fresh template evidence. Never feed synthetic tracks to fit().
                m, inliers = cv2.findHomography(points[active], p, cv2.RANSAC, 4.)
                if m is not None and inliers.sum() >= 8:
                    lost = np.setdiff1d(np.arange(len(points)), active)
                    guess = cv2.perspectiveTransform(points[lost, None], m)[:, 0]
                    visible = inside(bg, guess)
                    lost, guess = lost[visible], guess[visible]
                    if len(lost):
                        new, valid, error = cv2.calcOpticalFlowPyrLK(
                            ref, current, points[lost], guess.copy(), winSize=(17, 17),
                            maxLevel=1, flags=cv2.OPTFLOW_USE_INITIAL_FLOW)
                        accept = ((valid.ravel() != 0) & (error.ravel() < 16)
                                  & (np.linalg.norm(new-guess, axis=1) < 5) & inside(bg, new))
                        p = np.concatenate((p, new[accept]))
                        active = np.concatenate((active, lost[accept]))
            results[n] = (points[active], p)
            previous, previous_bg = current, bg
    return results, {}


def load_model(repo, checkpoint, device):
    repo, checkpoint = Path(repo), Path(checkpoint)
    require(checkpoint.is_file(), f'缺少 CoTracker3 官方 scaled_offline.pth：{checkpoint}')
    with checkpoint.open('rb') as f:
        require(hashlib.file_digest(f, 'sha256').hexdigest() == WEIGHTS_SHA256,
                'CoTracker3 权重校验失败，需要官方 scaled_offline.pth')
    require((repo/'cotracker/models/build_cotracker.py').is_file(), f'缺少官方 CoTracker3 源码：{repo}')
    sys.path.insert(0, str(repo.resolve()))
    os.environ.setdefault('PYTORCH_JIT', '0')
    import torch
    from cotracker.models.build_cotracker import build_cotracker
    if device == 'cuda':
        require(torch.cuda.is_available(), 'CoTracker3 请求 CUDA，但本机 PyTorch 无法使用 CUDA')
        torch.cuda.reset_peak_memory_stats()
    torch.set_num_threads(3)
    net = build_cotracker(str(checkpoint), offline=True, v2=False, window_len=60)
    return net.eval().to(device)


def windows(indices, span=72):
    """Every batch includes the original reference. No chained window-to-window drift."""
    for first in range(1, len(indices), span):
        history = np.linspace(0, first-1, min(first, 16), dtype=int)
        batch = indices[first:first+span]
        yield [indices[i] for i in history] + list(batch), len(history)


def cotracker(frames, alpha, source, reference, points, repo, checkpoint, device='cuda', crop=None):
    """Run official CoTrackerThreeOffline with explicit masked queries and bounded fnet chunks."""
    model = load_model(repo, checkpoint, device)
    import torch
    h, w = model.model_resolution
    left, top, right, bottom = crop or (0, 0, frames.w, frames.h)
    require(0 <= left < right-1 < frames.w and 0 <= top < bottom-1 < frames.h, '推理取景超出原片')
    offset = np.array([left, top], np.float32)
    dims = np.array([right-left, bottom-top], np.float32)
    require(((points >= offset) & (points < offset+dims)).all(), '推理取景必须包含所有参考特征')
    scale = np.array([w, h], np.float32)/dims
    query = np.zeros((1, len(points), 3), np.float32)
    query[0, :, 1:] = (points-offset+.5)*scale-.5
    queries = torch.from_numpy(query).to(device)
    results = {}
    # CoTracker uses the full temporal context to recover after an occlusion.
    # Only requested background points are queried. Never include its default support grid.
    with torch.inference_mode():
        for indices in directions(source, reference):
            for batch, skip in windows(indices):
                images = np.empty((len(batch), h, w, 3), np.uint8)
                for i in sorted(range(len(batch)), key=batch.__getitem__):
                    roi = frames[batch[i]][top:bottom, left:right]
                    images[i] = cv2.resize(roi, (w, h), interpolation=cv2.INTER_AREA)[:, :, ::-1]
                video = torch.from_numpy(images).to(device, dtype=torch.float32).permute(0, 3, 1, 2)[None]
                coords, visibility, certainty, _ = model(video=video, queries=queries,
                                                         iters=6, fmaps_chunk_size=8)
                tracks = (coords[0].cpu().numpy()+.5)/scale-.5+offset
                visible = (visibility[0]*certainty[0] > .6).cpu().numpy()
                for i in range(skip, len(batch)):
                    n, q = batch[i], tracks[i]
                    ok = visible[i] & inside(background(alpha[n]), q)
                    ok &= ((q >= offset) & (q < offset+dims)).all(axis=1)
                    results[n] = (points[ok], q[ok])
                del video, coords, visibility, certainty
    stats = dict(model='CoTrackerThreeOffline', device=device, weights=WEIGHTS_SHA256)
    if device == 'cuda':
        stats.update(gpu=torch.cuda.get_device_name(),
                     peakMiB=round(torch.cuda.max_memory_allocated()/2**20),
                     reservedMiB=round(torch.cuda.max_memory_reserved()/2**20))
    return results, stats
