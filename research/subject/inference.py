"""Local-only SAM 2.1 + Cutie adapters. No editor state, labels or network I/O."""

from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
import torch

from box_prompt import box_views, choose_box
from propagate import load_cutie, propagate, smooth_path
from reframe import (accepts, central_proposal, confirms_center, frame_box as inner_box,
                     locate, measure, probe, reframe)
from source_frames import model_rgb8, native_crop


class NativeSequence:
    """Map a contiguous slice to a decoder without allocating the whole film."""
    def __init__(self, source, first, last):
        self.src, self.first, self.last = source, first, last
        self.w, self.h, self.count = source.w, source.h, last - first + 1
        self.fps = source.fps
        if not (0 <= first <= last < source.count):
            raise ValueError('分析区间超出素材范围')

    def __getitem__(self, n):
        if not 0 <= n < self.count:
            raise IndexError(n)
        pos = self.first + n
        # A reverse pass must not seek to a preceding keyframe for every read.
        cache = getattr(self.src, 'cache', None)
        if cache and pos not in cache and pos == min(cache) - 1:
            for i in range(max(self.first, pos - self.src.cache_limit + 1), pos):
                self.src[i]
        return self.src[pos]


def rect(mask):
    return cv2.boundingRect(mask.view(np.uint8))


def footprint(prob, threshold=.5):
    m = prob > threshold
    x, y, w, h = rect(m)
    return x, y, w, h, int(m.sum())


def trim(prob, left=0, top=0, threshold=.002):
    x, y, w, h = rect(prob > threshold)
    return (left + x, top + y, prob[y:y+h, x:x+w].copy())


class Maps:
    """Per-job, lossless float crops. Full frames are never kept on the GPU."""
    def __init__(self, root, shape):
        self.root, self.shape = Path(root), shape
        self.root.mkdir(parents=True, exist_ok=True)
        self.info = {}

    def add(self, i, left, top, prob, score=None):
        if not np.isfinite(prob).all():
            raise ValueError('模型返回无效轮廓')
        x, y, p = trim(prob, left, top)
        l, t, w, h, mass = footprint(p)
        self.info[i] = (x+l, y+t, w, h, mass, score)
        # No pickle, predictions are never read from a project or a URL.
        with (self.root / (str(i)+'.npy')).open('wb') as f:
            np.save(f, np.asarray([x, y], np.int32), allow_pickle=False)
            np.save(f, p, allow_pickle=False)

    def crop(self, i):
        with (self.root / (str(i)+'.npy')).open('rb') as f:
            x, y = np.load(f, allow_pickle=False)
            return int(x), int(y), np.load(f, allow_pickle=False)

    def read(self, i, bounds=None):
        if bounds is None:
            h, w = self.shape
            bounds = 0, 0, w, h
        l, t, r, b = bounds
        out = np.zeros((b-t, r-l), np.float32)
        if i not in self.info:
            return out
        x, y, p = self.crop(i)
        x0, y0 = max(l, x), max(t, y)
        x1, y1 = min(r, x+p.shape[1]), min(b, y+p.shape[0])
        if x1 > x0 and y1 > y0:
            out[y0-t:y1-t, x0-l:x1-l] = p[y0-y:y1-y, x0-x:x1-x]
        return out


class Frames:
    def __init__(self, source, ids, resolution, windows=None, side=0):
        self.source, self.ids = source, ids
        self.resolution, self.windows, self.side = resolution, windows, side
        self.mean = torch.tensor([.485, .456, .406])[:, None, None]
        self.std = torch.tensor([.229, .224, .225])[:, None, None]

    def __len__(self):
        return len(self.ids)

    def tile(self, i):
        im = self.source[i]
        if self.windows is None:
            return im, (0, 0)
        return native_crop(im, self.windows[i][:2], self.side)

    def __getitem__(self, index):
        im, _ = self.tile(self.ids[index])
        if im.shape[:2] != (self.resolution, self.resolution):
            im = cv2.resize(im, (self.resolution, self.resolution), interpolation=cv2.INTER_LINEAR)
        rgb = torch.from_numpy(model_rgb8(im)).permute(2, 0, 1)
        return (rgb.float()/255 - self.mean) / self.std


@contextmanager
def quiet_sam():
    # The upstream loader otherwise reads all frames into RAM and accepts
    # only a file / JPEG sequence. Each worker handles one local job at a time.
    import sam2.sam2_video_predictor as sp
    with patch.object(sp, 'tqdm', lambda iterable, **kw: iterable):
        yield sp


def load_sam(models, device, large=False):
    from sam2.build_sam import build_sam2_video_predictor
    cfg, file = ('l', 'large') if large else ('b+', 'base_plus')
    ckpt = Path(models) / ('sam2.1_hiera_' + file + '.pt')
    if not ckpt.is_file():
        raise ValueError('本机缺少 SAM 2.1 模型')
    net = build_sam2_video_predictor('configs/sam2.1/sam2.1_hiera_' + cfg + '.yaml',
                                     str(ckpt), device=device)
    net.fill_hole_area = 0
    return net.eval()


def load_reference(models, device):
    import cutie
    cfg = Path(next(iter(cutie.__path__))) / 'config'
    return load_cutie(Path(models) / 'cutie-base-mega.pth', cfg, device=device, size='base')


@torch.inference_mode()
def start_box(model, frame, box, models, device, large=True, progress=lambda s: None, split=False,
              review_drag=True, inspect_items=None):
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    other = None
    drag = box
    def collect(prompt):
        nonlocal other
        masks, info = box_views(SAM2ImagePredictor(model), frame, prompt)
        if large:
            if other is None:
                progress('正在核对原图与局部轮廓')
                other = load_sam(models, device, large=True)
            additional, scores = box_views(SAM2ImagePredictor(other), frame, prompt)
            masks.extend(additional)
            info.extend(scores)
        try:
            seed = choose_box(masks, info, prompt)
        except ValueError:
            seed = None
        return seed, masks, info

    progress('正在分离选框内的主体')
    seed, masks, info = collect(box)
    evidence = measure(seed, masks, info, box)
    def search():
        progress('正在检查框内不同位置，寻找完整主体')
        return locate(frame.shape[:2], box, probe(SAM2ImagePredictor(model), frame, box))
    def click(point):
        try:
            return start_point(model, frame, point)
        except ValueError:
            return None
    proposal = reframe(frame, box, seed, evidence, search, click)
    verified = False
    if proposal is not None:
        reference, prompt = proposal
        progress('正在确认框内主体的完整范围')
        candidate, trials, metadata = collect(prompt)
        proof = measure(candidate, trials, metadata, prompt)
        if accepts(seed, evidence, reference, candidate, proof):
            seed, masks, info, box = candidate, trials, metadata, prompt
            verified = True
        del trials, metadata, reference, candidate, proposal
    if seed is None:
        raise ValueError('未能在框内分离出主体，请换一帧或收紧选框')

    def finish(chosen):
        nonlocal masks, info
        guess = central_proposal(chosen, drag, click)
        if guess is not None:
            progress('正在区分框中心的主体和旁边的物体')
            prompt = inner_box(guess)
            candidate, trials, metadata = collect(prompt)
            proof = measure(candidate, trials, metadata, prompt)
            if confirms_center(guess, candidate, proof, drag):
                chosen, masks, info = candidate, trials, metadata
        attachment = None
        if split:
            from attachments import find
            attachment = find(SAM2ImagePredictor(model), frame, chosen, masks, info)
        if review_drag and other is not None and attachment is None:
            from dominant import needs_review, review
            if needs_review(chosen, drag):
                progress('正在区分主体与选框内的背景')
                predictors = [SAM2ImagePredictor(net) for net in (model, other)]
                chosen = review(predictors, frame, chosen, drag)
        if inspect_items is not None:
            inspect_items(SAM2ImagePredictor(model), frame, chosen, masks, info)
        return (chosen, attachment) if split else chosen
    h, w = seed.shape
    refined = inner_box(seed)
    x, y, r, b = refined
    if (min(r-x, b-y) < 8 or max(r-x, b-y) >= min(w, h)*.52 or
            max(abs(a-c) for a, c in zip(box, refined)) < max(3, max(r-x, b-y)*(.02 if verified else .06))):
        return finish(seed)
    progress('正在按主体大小校准宽松选框')
    candidate, trials, metadata = collect(refined)
    # Never switch identity or throw away a large body part because a second
    # view preferred a nested object.
    if candidate is not None:
        overlap = np.count_nonzero(seed & candidate)
        if overlap >= .88*np.count_nonzero(seed) and overlap >= .86*np.count_nonzero(candidate):
            masks, info = trials, metadata
            return finish(candidate)
    return finish(seed)


@torch.inference_mode()
def inspect_shape(model, frame, seed):
    """Re-estimate an uncertain silhouette from the current image alone."""
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    box = inner_box(seed, .05)
    if min(box[2]-box[0], box[3]-box[1]) < 8:
        return None
    masks, info = box_views(SAM2ImagePredictor(model), frame, box)
    try:
        return choose_box(masks, info, box)
    except ValueError:
        return None


@torch.inference_mode()
def start_point(model, frame, point):
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    from proposals import generate
    masks, info = generate(SAM2ImagePredictor(model), frame, point)
    return masks[info['index']]


@torch.inference_mode()
def point_subject(model, frame, point, models, device, progress):
    """Recover a missing limb around a clicked core without switching objects."""
    seed = start_point(model, frame, point)
    x, y, w, h = rect(seed)
    if min(w, h) < 8 or max(w, h) >= .43*min(frame.shape[:2]):
        return seed, None
    prompt = inner_box(seed, .055, .72)
    if min(prompt[2]-prompt[0], prompt[3]-prompt[1]) < 8:
        return seed, None
    try:
        candidate, attachment = start_box(model, frame, prompt, models, device, progress=progress,
                                          split=True, review_drag=False)
    except ValueError:
        return seed, None
    overlap = np.count_nonzero(seed & candidate)
    if (candidate[point[1], point[0]] and overlap >= .85*np.count_nonzero(seed)
            and overlap >= .65*np.count_nonzero(candidate)):
        if attachment is not None and attachment[0][point[1], point[0]]:
            attachment = None
        return candidate, attachment
    return seed, None


def directions(n, first, last):
    if n < last:
        yield range(n, last+1)
    if n > first:
        yield range(n, first-1, -1)


@torch.inference_mode()
def sam_pass(model, source, n, seed, bounds, dest, tick, windows=None, side=0):
    dest.add(n, 0, 0, seed.astype(np.float32), 10.)
    for ids in directions(n, *bounds):
        feed = Frames(source, ids, model.image_size, windows, side)
        img, (l, t) = feed.tile(n)
        h, w = img.shape[:2]
        first_mask = seed[t:t+h, l:l+w]
        if not first_mask.any():
            raise ValueError('局部分析窗口中没有起始主体')
        with quiet_sam() as sp:
            with patch.object(sp, 'load_video_frames', return_value=(feed, h, w)):
                state = model.init_state('native', offload_video_to_cpu=True, offload_state_to_cpu=True)
            model.add_new_mask(state, 0, 1, first_mask)
            for k, _, logits in model.propagate_in_video(state):
                if not k:
                    continue
                i = ids[k]
                store = state['output_dict_per_obj'][0]['non_cond_frame_outputs']
                confidence = store[k]['object_score_logits'].item()
                x, y = feed.tile(i)[1] if windows is not None else (0, 0)
                dest.add(i, x, y, torch.sigmoid(logits[0, 0]).cpu().numpy(), confidence)
                # Retain more than the maximum 16 object pointers used by SAM 2.1.
                if k > 36:
                    store.pop(k-36, None)
                tick(i)
            del state


def context_pass(model, source, n, seed, bounds, dest, tick):
    dest.add(n, 0, 0, seed.astype(np.float32))
    for ids in directions(n, *bounds):
        for i, x, y, p in propagate(model, source, ids, seed):
            if i != n:
                dest.add(i, x, y, p)
                tick(i)


def track_attachment(model, source, n, item, limits, dest, windows, side, tick):
    """Keep the original whole-object memories separate from both part passes."""
    for maps, edge in zip(dest, (side, max(192, round(.68*side/16)*16)), strict=True):
        for ids in directions(n, *limits):
            for i, x, y, p in propagate(model, source, ids, item, windows=windows, side=edge):
                if i != n:
                    maps.add(i, x, y, p)
                    tick(i)


def detail_windows(full, reference, w, h, seed):
    """Select an additional source-pixel view for small objects."""
    x, y, sw, sh, area = footprint(seed)
    if max(sw, sh) >= min(w, h)*.43 or area >= .115*w*h:
        return None, 0
    path = {}
    for i in full.info:
        a, b = full.info[i], reference.info[i]
        x0, y0 = min(a[0], b[0]), min(a[1], b[1])
        x1, y1 = max(a[0]+a[2], b[0]+b[2]), max(a[1]+a[3], b[1]+b[3])
        if not a[4] and not b[4]:
            path[i] = None
            continue
        if not b[4] or not a[4] or (x1-x0)*(y1-y0) > max(a[2]*a[3], b[2]*b[3])*3:
            chosen = a if a[4] and (not b[4] or a[5] > 4) else b
            path[i] = chosen[0]+chosen[2]/2, chosen[1]+chosen[3]/2, max(chosen[2:4])
        else:
            box = (x0, y0, x1, y1)
            p = (full.read(i, box)+reference.read(i, box))*.5
            v, u = np.where(p >= .5)
            path[i] = (float(np.median(u))+x0, float(np.median(v))+y0,
                       float(max(np.ptp(u), np.ptp(v))+1)) if len(u) else None
    local = smooth_path(path, w, h)
    span = max(sw, sh, np.percentile([q[2] for q in local.values()], 90))
    side = min(w, h, max(288, int(round(span*2.35/32))*32))
    return (local, side) if side < min(w,h)*.96 else (None, 0)


def backcheck(models, source, layers, ranges, output, windows, side, tick):
    """Track *towards* the prompt only inside suspect spans, never past it."""
    from resolve import reanchor
    sam, cutie = models
    for seed, stop in ranges:
        mask = reanchor(layers, seed)
        limits = min(seed, stop), max(seed, stop)
        context_pass(cutie, source, seed, mask, limits, output[1], tick)
        sam_pass(sam, source, seed, mask, limits, output[0], tick)
        if windows is not None:
            sam_pass(sam, source, seed, mask, limits, output[2], tick, windows, side)


@torch.inference_mode()
def competition_view(model, image, roi, prob, scale, threshold):
    """Query the area around a possible occluder, preserving exterior mass."""
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    x, y, w, h = rect(prob > .5)
    span = max(w, h)
    if span < 20 or min(w, h) < 8:
        return None
    left, top, right, bottom = roi
    tile, (l, t) = native_crop(image, (x+left+w//2, y+top+h//2), min(1280, round(span*scale)))
    if tile.shape[0] < h or tile.shape[1] < w:
        return None
    predictor = SAM2ImagePredictor(model)
    predictor.set_image(model_rgb8(tile))
    ys, xs = np.mgrid[-.03:1.04:8j, -.03:1.04:8j]
    grid = np.column_stack([x+left-l+w*xs.ravel(), y+top-t+h*ys.ravel()])
    grid = np.clip(grid, [0, 0], [tile.shape[1]-1, tile.shape[0]-1])
    sy, sx = max(0, top-t), max(0, left-l)
    dy, dx = max(0, t-top), max(0, l-left)
    height, width = min(tile.shape[0]-sy, prob.shape[0]-dy), min(tile.shape[1]-sx, prob.shape[1]-dx)
    @torch.inference_mode()
    def proposals():
        for i in range(0, len(grid), 8):
            points = grid[i:i+8, None, :].astype(np.float32)
            masks, conf, _ = predictor.predict(point_coords=points, point_labels=np.ones((len(points), 1), np.int32),
                                                multimask_output=True)
            for m, score in zip(masks.reshape(-1, *tile.shape[:2]), conf.ravel()):
                if score > threshold:
                    yield m > 0, float(score)
    a = np.s_[sy:sy+height, sx:sx+width]
    b = np.s_[dy:dy+height, dx:dx+width]
    return proposals(), a, b, tile.shape[:2]


def challenge_object(model, image, roi, prob):
    """Ask SAM about competing foreground objects around an occlusion."""
    from resolve import competitor_votes
    view = competition_view(model, image, roi, prob, 4., .54)
    if view is None:
        return None
    proposals, a, b, shape = view
    expanded = np.zeros(shape, np.float32)
    expanded[a] = prob[b]
    other = competitor_votes(proposals, expanded)
    if other is None:
        return None
    exclude = np.zeros(prob.shape, bool)
    exclude[b] = other[a]
    return exclude


def crossing_objects(model, image, roi, prob, scale):
    view = competition_view(model, image, roi, prob, scale, .42)
    if view is None:
        return
    proposals, a, b, _ = view
    minimum = 1.35*np.count_nonzero(prob > .5)
    for candidate, quality in proposals:
        size = np.count_nonzero(candidate)
        if size >= minimum:
            mask = np.zeros(prob.shape, bool)
            mask[b] = candidate[a]
            yield mask, quality, size


@torch.inference_mode()
def probe_crossing(model, image, roi, prob, scale, positive, negative):
    """Use unexplained pixels as prompts for the occluder, not the person."""
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    l, t, r, b = roi
    x, y, w, h = rect(prob > .5)
    tile, (u, v) = native_crop(image, (l+x+w//2, t+y+h//2), round(max(w, h)*scale))
    predictor = SAM2ImagePredictor(model)
    predictor.set_image(model_rgb8(tile))
    dx, dy = l-u, t-v
    a, c = max(l, u), max(t, v)
    e, f = min(r, u+tile.shape[1]), min(b, v+tile.shape[0])
    minimum = 1.2*np.count_nonzero(prob > .5)
    # Negative prompts can divide an occluder at the boundary of an
    # overlapping limb. Try the unconstrained object too. Both crops and
    # the temporal exclusion test still have to agree on the removed area.
    prompts = ((k, neg) for k in range(1, len(positive)+1) for neg in ([], negative))
    for count, excluded in prompts:
        points = np.float32(positive[:count]+excluded) + np.float32([dx, dy])
        if (points < 0).any() or (points >= np.float32(tile.shape[1::-1])).any():
            continue
        masks, scores, _ = predictor.predict(point_coords=points, multimask_output=True,
            point_labels=np.int32([1]*count+[0]*len(excluded)))
        for raw, quality in zip(masks, scores, strict=True):
            candidate = raw > 0
            mass = np.count_nonzero(candidate)
            if mass < minimum or not np.isfinite(quality) or quality < .45:
                continue
            mask = np.zeros(prob.shape, bool)
            mask[c-t:f-t, a-l:e-l] = candidate[c-v:f-v, a-u:e-u]
            yield mask, float(quality), mass
