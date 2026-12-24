"""One local, cancellable tracking job. Input and output are UTF-8 JSON lines."""
import json
import os
from pathlib import Path
import sys
import tempfile
import time

# The isolated Windows interpreter ships bytecode for the standard library.
os.environ['PYTORCH_JIT'] = '0'
os.environ['HF_HUB_OFFLINE'] = '1'


def dispatch(**data):
    print(json.dumps(data, ensure_ascii=True, separators=(',', ':'), allow_nan=False), flush=True)


def validate_request(req):
    from box_prompt import check_box
    keys = {'w', 'h', 'fps', 'nativeFrames', 'origin', 'first', 'last'}
    if not isinstance(req, dict) or any(type(req.get(k)) is not int for k in keys):
        raise ValueError('分析参数不完整')
    extra = set(req) - keys - {'still', 'edgeMode'}
    if 'still' in req and (req['still'] is not True or req['nativeFrames'] != 1 or req['fps'] != 30):
        raise ValueError('静图参数无效')
    if len(extra) != 1 or not extra <= {'box', 'point', 'alpha', 'edit', 'polish'}:
        raise ValueError('请框选一个主体或指定起始轮廓')
    if 'edgeMode' in req and (req['edgeMode'] not in ('A', 'B', 'AB')
                              or not extra <= {'box', 'point'} or req['first'] == req['last']):
        raise ValueError('边缘对比只支持新框选或点选的视频区间')
    w, h = req['w'], req['h']
    if not (16 <= w <= 8192 and 16 <= h <= 8192 and w*h <= 4096*2160):
        raise ValueError('仅支持不超过 4K 的原片')
    # A CLI range can start well into a long recording. Limit the amount
    # processed in a job, not the position or total duration of that file.
    if req['fps'] not in (30, 60) or not (
            0 <= req['first'] <= req['origin'] <= req['last'] < req['nativeFrames']
            and req['last'] - req['first'] < req['fps'] * 600):
        raise ValueError('请选择有效的 30 或 60 fps 原片区间')
    if 'box' in req:
        if not isinstance(req['box'], list):
            raise ValueError('请在画面内拖框')
        check_box((h, w), req['box'])
    if 'point' in req:
        point = req['point']
        if not (isinstance(point, list) and len(point) == 2 and
                all(type(p) is int and 0 <= p < dim for p, dim in zip(point, (w, h)))):
            raise ValueError('请在主体内部指定一点')
    if 'alpha' in req and (not isinstance(req['alpha'], str) or not req['alpha']):
        raise ValueError('起始轮廓为空')
    if 'edit' in req:
        from corrections import validate_edit
        validate_edit(req)
    if 'polish' in req:
        from corrections import validate_polish
        validate_polish(req)
    return req


def process(src, req, models, root, emit=dispatch, *, observe=None):
    """Run the unchanged tracking pass, then resolve ownership and matte."""
    from finish import Finish
    req = validate_request(req)
    if 'edit' in req or 'polish' in req:
        raise ValueError('局部修正请使用独立入口')
    if req.get('edgeMode') in ('B', 'AB'):
        from object_appearance import local_pack
        pack = local_pack(models)
        if not pack or not (pack/'matte/model.safetensors').is_file():
            raise ValueError('边缘 B 需要本机 ViTMatte 增强包，可改用 A')
    job = Finish(req, root, emit)
    report = track(src, req, models, root, job)
    if observe:
        for i in sorted(job.records):
            observe(job.first+i, *job.records[i])
    return job.apply(report)


def track(src, req, models, root, job):
    import cv2
    import numpy as np
    import torch

    from alpha_codec import pack_alpha, unpack_alpha
    from inference import (NativeSequence, Maps, load_sam, load_reference, start_box, point_subject,
                           sam_pass, context_pass, detail_windows, backcheck, challenge_object, track_attachment,
                           inspect_shape)
    from attachments import filter_prediction
    from resolve import (survey, cut_points, usable_range, reverse_intervals, observation, trim_alpha)
    req = validate_request(req)
    start = time.perf_counter()
    if (src.w, src.h, src.count) != (req['w'], req['h'], req['nativeFrames']) or abs(src.fps-req['fps']) > .02:
        raise ValueError('原片尺寸、帧率或帧数与工程不符，请重新导入')
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    from object_appearance import local_pack, ObjectReader
    pack = local_pack(models)
    if pack:
        from matte_prior import MattePrior
        job.reader = ObjectReader(pack, device)
        job.estimator = MattePrior(pack, device)
    gpu = device == 'cuda'
    label = torch.cuda.get_device_name(0) if gpu else 'CPU'
    torch.set_num_threads(min(4, max(1, (os.cpu_count() or 2)//2)))
    cv2.setNumThreads(2)
    cv2.ocl.setUseOpenCL(False)
    source = NativeSequence(src, req['first'], req['last'])
    # pin is the user's edit. n is the model's best view of that edit.
    pin = n = req['origin'] - req['first']
    shape = src.h, src.w
    def status(message, progress):
        job.status(message, progress*.72)
    def stage(title, begin, end, size):
        status(title, begin)
        count = 0
        def step(i=None):
            nonlocal count
            count += 1
            if count == size or count % max(1, min(5, size//100)) == 0:
                status(f'{title} · {count} / {size}', begin+(end-begin)*count/max(1, size))
        return step
    status('正在加载本机模型 · '+label+('' if gpu else '，耗时较长'), .02)
    model = load_sam(models, device)
    raw = source[n]
    manual = req.get('alpha')
    attachment = None
    if manual:
        seed = unpack_alpha(manual, shape) >= 128
    elif 'box' in req:
        seed, attachment = start_box(model, raw, req['box'], models, device, large=True, split=True,
                                     progress=lambda text: status(text, .04), inspect_items=job.inspect_items)
    else:
        status('正在从指定点寻找主体', .04)
        seed, attachment = point_subject(model, raw, req['point'], models, device,
                                         lambda text: status(text, .04))
        if attachment is None and seed is not None and seed.any():
            from sam2.sam2_image_predictor import SAM2ImagePredictor
            with torch.inference_mode():
                job.inspect_items(SAM2ImagePredictor(model), raw, seed, [seed], [{'quality': 1.}])
    revised_still = False
    if source.count == 1 and pack and 'box' in req and attachment is None:
        from whole_object import check, suspect
        if suspect(seed, req['box']):
            status('正在复查宽框选中的主体是否完整', .07)
            correction = check(raw, seed, req['box'], pack)
            if correction is not seed:
                seed = correction
                revised_still = True
                from sam2.sam2_image_predictor import SAM2ImagePredictor
                with torch.inference_mode():
                    job.inspect_items(SAM2ImagePredictor(model), raw, seed, [seed], [{'quality':1.}])
    if seed.shape != shape or not seed.any():
        raise ValueError('没有找到可见主体，请换一帧指定')
    def encode(image, q, left=0, top=0):
        l, t, alpha = trim_alpha(image, q)
        return pack_alpha(alpha, (left+l, top+t), shape)
    inclusive = None
    if not manual:
        manual = encode(raw, seed.astype(np.float32))
        if attachment is not None:
            inclusive = manual
            manual = encode(raw, (seed & ~attachment[0]).astype(np.float32))
    job.preview(inclusive or manual, .07, '已选中主体，正在检查镜头边界')
    cuts = cut_points(source)
    bounds = usable_range(cuts, n, source.count)
    length = bounds[1]-bounds[0]+1
    def maps(name):
        return Maps(Path(root)/name, shape)
    reference, full = maps('reference'), maps('global')
    layers = [full, reference]
    returned = []
    windows, side = None, 0
    checks = {}
    ranges = []
    background = None
    review = None
    parts = []
    rivals = {}
    revised = False
    memory = None
    if length > 1:
        cutie = load_reference(models, device)
        context_pass(cutie, source, n, seed, bounds, reference, stage('定位主体', .08, .14, length-1))
        # A painted anchor, a user click and a verified held item take
        # precedence over any automatic interpretation of the drag.
        if 'box' in req and attachment is None:
            from anchor import review as review_anchor
            corrected = review_anchor(cutie, source, n, seed, req['box'], reference,
                                      lambda j, k: status(f'用邻帧复查框内物体 · {j} / {k}', .14))
            if corrected is None:
                from separation import separate as find_memory
                memory = find_memory(cutie, source, n, seed, req['box'], reference,
                                     lambda j, k: status(f'核对分开后的物体 · {j} / {k}', .14),
                                     lambda i, mask: inspect_shape(model, source[i], mask))
            if corrected is not None or memory is not None:
                if memory is not None:
                    n, seed = memory.frame, memory.seed
                    corrected = memory.support
                else:
                    seed = corrected
                revised = True
                manual = encode(raw, corrected.astype(np.float32))
                job.preview(manual, .145, '已根据前后帧分离相邻物体')
                # Replace every locator result, including empty frames.
                context_pass(cutie, source, n, seed, bounds, reference,
                             stage('重新定位主体', .145, .17, length-1))
        sam_pass(model, source, n, seed, bounds, full, stage('全画面跟踪', .17, .50, length-1))
        windows, side = detail_windows(full, reference, src.w, src.h, seed)
        if windows is not None:
            detail = maps('detail')
            sam_pass(model, source, n, seed, bounds, detail, stage('跟踪原图局部', .50, .79, length-1), windows, side)
            layers.append(detail)
        elif length >= 5:
            from recheck import ShapeReview
            review = ShapeReview(source, layers, lambda image, mask: inspect_shape(model, image, mask))
        checks = survey(layers, n, stage('检查轮廓变化', .79, .80, length), review)
        if windows is not None:
            ranges = reverse_intervals(checks, n, src.fps)
            if ranges:
                returned = [maps('return-'+str(i)) for i in range(len(layers))]
                size = sum(abs(a-b) for a, b in ranges)*len(layers)
                backcheck((model, cutie), source, layers, ranges, returned, windows, side,
                          stage('回查遮挡与漂移', .80, .88, size))
                from exclusion import inspect
                rivals = inspect(cutie, source, layers, returned, checks, n, side, root,
                                 lambda j: status(f'核对相邻物体 · 第 {j} 处', .88))
            if attachment is not None:
                # Only split if both windows include the complete attachment.
                x, y, w, h = cv2.boundingRect(attachment[0].view(np.uint8))
                small = max(192, round(.68*side/16)*16)
                from source_frames import native_crop
                tile, (l, t) = native_crop(raw, windows[n][:2], small)
                if l <= x and t <= y and x+w <= l+tile.shape[1] and y+h <= t+tile.shape[0]:
                    parts = [maps('part-wide'), maps('part-close')]
                    track_attachment(cutie, source, n, attachment[0], bounds, parts, windows, side,
                                     stage('核对手持物与主体', .88, .93, 2*(length-1)))
        job.cutie = cutie
        del cutie
        if length >= 12 and windows is None:
            from background import Background
            status('正在对齐其他帧中露出的背景', .89)
            background = Background(source, layers, *bounds)
            if 'alpha' not in req and memory is None:
                # The draft can improve a model-generated anchor but must
                # preserve a user's explicit paint or erase strokes verbatim.
                result = observation(source, layers, [], checks, n, n, background=background, review=review)
                if result is not None:
                    x, y, alpha, _, _ = result
                    manual = pack_alpha(alpha, (x, y), shape)
    if inclusive and length > 1 and not parts:
        manual, inclusive = inclusive, None
    split_count = int(bool(inclusive))
    def separate(image, i, roi, q):
        nonlocal inclusive
        a, b = [v.read(i, roi) for v in parts]
        filtered = filter_prediction(image, attachment[1], q, a, b)
        if filtered is not q:
            inclusive = encode(image, q, roi[0], roi[1])
        return filtered
    def challenge(frame, roi, q):
        return challenge_object(model, frame, roi, q)
    crossings = []
    recovered = []
    def check_detail(i, roi, q, forward, back):
        from occlusion import temporal_support
        from recheck import detail_parts, recover_detail
        parts_to_check = detail_parts(q, forward, back)
        if not parts_to_check:
            return q
        x, y, r, b = roi
        def inspect(region):
            candidate = np.zeros(shape, bool)
            candidate[y:b, x:r] = region
            guess = inspect_shape(model, source[i], candidate)
            return None if guess is None else guess[y:b, x:r]
        result = recover_detail(q, parts_to_check, temporal_support(source, layers, i, roi), inspect)
        if result is not q:
            recovered.append(req['first']+i)
        return result
    def crossing(i, roi, q):
        from inference import crossing_objects, probe_crossing, rect
        from occlusion import temporal_support, resolve_crossing
        # A capped window must not be counted twice as independent support.
        if round(2.4*max(rect(q > .5)[2:])) >= min(1280, max(shape)):
            return q
        support = temporal_support(source, layers, i, roi)
        result = resolve_crossing(q, support, lambda scale: crossing_objects(model, source[i], roi, q, scale),
                                  lambda scale, pos, neg: probe_crossing(model, source[i], roi, q, scale, pos, neg))
        if result is not q:
            crossings.append(req['first']+i)
        return result
    def resolve_frame(i):
        return observation(source, layers, returned, checks, i, n, challenge, background,
                           separate if parts else None, review, rivals,
                           crossing if windows is not None else None,
                           check_detail if windows is not None else None)
    if memory is not None:
        # A nearby memory is only an aid to segmentation. Verify that its
        # prediction still contains the original object before accepting it.
        result = resolve_frame(pin)
        if result is not None:
            x, y, alpha, _, _ = result
            mask = alpha >= 128
            support = memory.support[y:y+len(mask), x:x+mask.shape[1]]
            common = np.count_nonzero(mask & support)
            if (common >= .48*np.count_nonzero(memory.support)
                    and common >= .36*np.count_nonzero(mask)):
                manual = pack_alpha(alpha, (x, y), shape)
    job.record(pin, 'anchor', 100, manual, inclusive)
    stats = {'anchor': 1, 'lost': 0, 'review': 0, 'found': 0, 'auto': 0}
    total = len(manual)
    tick = stage('复查分歧部位并精修边缘' if review else '按原图精修边缘', .93, .999, source.count-1)
    # Stream in chronological order so lost -> found has the same meaning on
    # either side of the prompt. No interpolation over missing observations.
    lost = False
    for i in range(source.count):
        if i == pin:
            lost = False
            continue
        result = None
        inclusive = None
        if bounds[0] <= i <= bounds[1]:
            result = resolve_frame(i)
        if result is None:
            state, score, code = 'lost', 0, ''
        else:
            x, y, alpha, state, score = result
            if i == n:
                state, score = 'auto', min(95, score)
            code = pack_alpha(alpha, (x, y), shape)
            if not code:
                state, score = 'lost', 0
            elif lost:
                state = 'found'
        lost = state == 'lost'
        total += len(code)
        if total > 128*1024**2:
            raise ValueError('轮廓数据量过大，请缩短范围后重试')
        stats[state] += 1
        if code and inclusive and code != inclusive:
            split_count += 1
        job.record(i, state, int(score), code, inclusive if code else None)
        tick()
    report = dict(seconds=round(time.perf_counter()-start, 3), device=label,
                  peakMiB=torch.cuda.max_memory_allocated()//2**20 if gpu else 0,
                  count=source.count, window=side, states=stats, corrections=0, separated=split_count,
                  rivalChecks=len(rivals), crossings=crossings, recovered=recovered, anchorRevised=revised,
                  cuts=[req['first']+i for i in sorted(cuts)], backchecks=len(ranges),
                  wholeRecovered=revised_still)
    if review:
        report.update(shapeProbes=review.probes, shapeChanges=review.changes)
    if memory is not None:
        report['memoryFrame'] = req['first']+n
    job.checks = checks
    job.configure(model, source, n, seed, attachment, parts, windows, side, bounds, layers, revised)
    return report


def main():
    try:
        # Consume the request before importing any large libraries, so the
        # editor won't wait on a full pipe while the model is loading.
        envelope = json.loads(sys.stdin.buffer.readline(64*1024**2))
        req = validate_request(json.loads(envelope['request']))
        source = Path(envelope['source'])
        if not source.is_absolute() or not source.is_file():
            raise ValueError('原片已移动或不可用')
        from source_frames import Source
        models = Path(__file__).resolve().parents[2]/'desktop/runtime/models'
        with Source(source, cache_bytes=192 << 20, still=req.get('still', False)) as src, tempfile.TemporaryDirectory() as work:
            if 'polish' in req:
                from corrections import polish
                polish(src, req, dispatch, models=models)
            elif 'edit' in req:
                from corrections import process_edit
                process_edit(src, req, models, dispatch)
            else:
                process(src, req, models, work)
    except Exception as exc:
        import traceback
        traceback.print_exc(file=sys.stderr)
        if isinstance(exc, ValueError) and any('\u4e00' <= c <= '\u9fff' for c in str(exc)):
            message = str(exc)[:180]
        elif 'out of memory' in str(exc).lower():
            message = '可用显存或内存不足，请关闭其他大型程序后重试'
        elif isinstance(exc, OSError):
            message = '本机文件不可用，请检查原片、模型和临时空间'
        else:
            message = '本机分析未完成，请检查运行库、模型与原片'
        dispatch(error=message)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
