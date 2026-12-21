"""Apply the final visible-material review to frozen edit.22 observations.

Offline ablation only. This never repeats segmentation or changes prior
scene decisions. References are only accepted by the separate scorer.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import shutil
import time

import cv2
import numpy as np

from alpha_codec import unpack_alpha
from finish import encode
from foreground import review
from score_refine import sequence
from source_frames import Source


def replay(folder, source, output, *, radius=3, steady=True, colors=True, crossing=True):
    started = time.perf_counter()
    request = json.loads((folder/'request.json').read_bytes())
    original = json.loads((folder/'report.json').read_bytes())
    shape = request['h'], request['w']
    if (source.h, source.w) != shape or request['last'] >= source.count:
        raise ValueError('原始帧范围或尺寸不符')
    if 'foregroundReview' in original or 'foreground' in original:
        raise ValueError('请使用尚未做前景恢复的原始结果')
    output.mkdir(parents=True, exist_ok=False)
    for name in ('tracker.ndjson', 'request.json'):
        shutil.copyfile(folder/name, output/name)
    stats = Counter()
    saved = {}

    def inputs():
        with (folder/'samples.ndjson').open() as samples, (folder/'layers.ndjson').open() as layers:
            for (_, n, values), a, b in zip(sequence(folder), samples, layers, strict=True):
                sample = json.loads(a)
                frame, detail = json.loads(b)
                if n != frame or n != sample[0]:
                    raise ValueError('原始帧序号不一致')
                saved[n] = sample, detail
                alpha = values['final']
                if not alpha.any():
                    yield n, None
                    continue
                guard = values['item']
                for layer in detail['layers'][1:]:
                    np.maximum(guard, unpack_alpha(layer['base'], shape), out=guard)
                tint = None
                if detail.get('tint'):
                    tint = np.stack([unpack_alpha(code, shape) for code in detail['tint']], axis=2)
                yield n, (alpha, [guard], alpha, tint)

    pinned = {request['origin']} if 'alpha' in request else set()
    rows = review(inputs(), source, pinned, stats, radius=radius, steady=steady, colors=colors,
                  crossing=crossing)
    with (output/'samples.ndjson').open('x') as samples, (output/'layers.ndjson').open('x') as layers:
        for n, result in rows:
            sample, detail = saved.pop(n)
            if result is not None:
                old, _, new, tint = result
                if old is not new:
                    main = detail['layers'][0]
                    body = unpack_alpha(main.get('auto', main['base']), shape)
                    changed = new != old
                    body[changed] = new[changed]
                    main['auto'] = encode(body)
                    sample[3] = encode(new)
                    if tint is None:
                        detail.pop('tint', None)
                    else:
                        detail['tint'] = [encode(tint[:, :, k]) for k in range(3)]
            samples.write(json.dumps(sample, separators=(',', ':'))+'\n')
            layers.write(json.dumps([n, detail], separators=(',', ':'))+'\n')
    original.update(foregroundReview=dict(stats), replaySeconds=round(time.perf_counter()-started, 3),
                    replayOptions=dict(radius=radius, steady=steady, colors=colors, crossing=crossing))
    (output/'report.json').write_text(json.dumps(original, indent=2), encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('folder', 'source', 'output'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--images', choices=['.jpg', '.png'], default='.png')
    parser.add_argument('--radius', type=int, choices=[1, 3], default=3)
    parser.add_argument('--no-steady', action='store_true')
    parser.add_argument('--no-colors', action='store_true')
    parser.add_argument('--no-crossing', action='store_true')
    args = parser.parse_args()
    cv2.setNumThreads(1)
    with Source(args.source, image_ext=args.images) as frames:
        replay(args.folder, frames, args.output, radius=args.radius, steady=not args.no_steady,
               colors=not args.no_colors, crossing=not args.no_crossing)
