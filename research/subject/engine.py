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
    extra = set(req) - keys
    if len(extra) != 1 or not extra <= {'box', 'point', 'alpha'}:
        raise ValueError('请框选一个主体或指定起始轮廓')
    w, h = req['w'], req['h']
    if not (16 <= w <= 8192 and 16 <= h <= 8192 and w*h <= 4096*2160):
        raise ValueError('仅支持不超过 4K 的原片')
    if req['fps'] not in (30, 60) or not (
            0 <= req['first'] <= req['origin'] <= req['last'] < req['nativeFrames'] <= req['fps'] * 600):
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
    return req


def process(src, req, models, root, emit=dispatch):
    import cv2
    import numpy as np
    import torch

    from alpha_codec import pack_alpha, unpack_alpha
    from inference import (NativeSequence, Maps, load_sam, load_reference, start_box, start_point,
                           sam_pass, context_pass, detail_windows, backcheck, challenge_object)
    from resolve import (survey, cut_points, usable_range, reverse_intervals, observation, trim_alpha)
    req = validate_request(req)
    start = time.perf_counter()
    if (src.w, src.h, src.count) != (req['w'], req['h'], req['nativeFrames']) or abs(src.fps-req['fps']) > .02:
        raise ValueError('原片尺寸、帧率或帧数与工程不符，请重新导入')
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    gpu = device == 'cuda'
    label = torch.cuda.get_device_name(0) if gpu else 'CPU'
    torch.set_num_threads(min(4, max(1, (os.cpu_count() or 2)//2)))
    cv2.setNumThreads(2)
    cv2.ocl.setUseOpenCL(False)
    source = NativeSequence(src, req['first'], req['last'])
    n = req['origin'] - req['first']
    shape = src.h, src.w
    def status(message, progress):
        emit(message=message, progress=round(progress, 5))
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
    if manual:
        seed = unpack_alpha(manual, shape) >= 128
    elif 'box' in req:
        seed = start_box(model, raw, req['box'], models, device, large=True,
                         progress=lambda text: status(text, .04))
    else:
        status('正在从指定点寻找主体', .04)
        seed = start_point(model, raw, req['point'])
    if seed.shape != shape or not seed.any():
        raise ValueError('没有找到可见主体，请换一帧指定')
    if not manual:
        l, t, alpha = trim_alpha(raw, seed.astype(np.float32))
        manual = pack_alpha(alpha, (l, t), shape)
    emit(preview=[req['origin'], 'anchor', 100, manual], progress=.07, message='已选中主体，正在检查镜头边界')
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
    if length > 1:
        cutie = load_reference(models, device)
        context_pass(cutie, source, n, seed, bounds, reference, stage('定位主体', .08, .17, length-1))
        sam_pass(model, source, n, seed, bounds, full, stage('全画面跟踪', .17, .50, length-1))
        windows, side = detail_windows(full, reference, src.w, src.h, seed)
        if windows is not None:
            detail = maps('detail')
            sam_pass(model, source, n, seed, bounds, detail, stage('跟踪原图局部', .50, .79, length-1), windows, side)
            layers.append(detail)
        checks = survey(layers, n, stage('检查轮廓变化', .79, .80, length))
        if windows is not None:
            ranges = reverse_intervals(checks, n, src.fps)
            if ranges:
                returned = [maps('return-'+str(i)) for i in range(len(layers))]
                size = sum(abs(a-b) for a, b in ranges)*len(layers)
                backcheck((model, cutie), source, layers, ranges, returned, windows, side,
                          stage('回查遮挡与漂移', .80, .93, size))
        del cutie
        if length >= 12 and windows is None:
            from background import Background
            status('正在对齐其他帧中露出的背景', .89)
            background = Background(source, layers, *bounds)
            if 'alpha' not in req:
                # The draft can improve a model-generated anchor but must
                # preserve a user's explicit paint or erase strokes verbatim.
                result = observation(source, layers, [], checks, n, n, background=background)
                if result is not None:
                    x, y, alpha, _, _ = result
                    manual = pack_alpha(alpha, (x, y), shape)
    emit(sample=[req['origin'], 'anchor', 100, manual])
    def challenge(frame, roi, q):
        return challenge_object(model, frame, roi, q)
    stats = {'anchor': 1, 'lost': 0, 'review': 0, 'found': 0, 'auto': 0}
    total = len(manual)
    tick = stage('按原图精修边缘', .93, .999, source.count-1)
    # Stream in chronological order so lost -> found has the same meaning on
    # either side of the prompt. No interpolation over missing observations.
    lost = False
    for i in range(source.count):
        if i == n:
            lost = False
            continue
        result = None
        if bounds[0] <= i <= bounds[1]:
            result = observation(source, layers, returned, checks, i, n, challenge, background)
        if result is None:
            state, score, code = 'lost', 0, ''
        else:
            x, y, alpha, state, score = result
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
        emit(sample=[req['first']+i, state, int(score), code])
        tick()
    report = dict(seconds=round(time.perf_counter()-start, 3), device=label,
                  peakMiB=torch.cuda.max_memory_allocated()//2**20 if gpu else 0,
                  count=source.count, window=side, states=stats, corrections=0,
                  cuts=[req['first']+i for i in sorted(cuts)], backchecks=len(ranges))
    emit(report=report, message='原片跟踪完成', progress=1)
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
        with Source(source, cache_bytes=192 << 20) as src, tempfile.TemporaryDirectory() as work:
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
