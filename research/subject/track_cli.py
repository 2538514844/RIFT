"""Reproduce the desktop engine on a source video or original dataset frames.

An output directory is always new. Labels cannot be supplied to prediction.
Times are measured from the beginning of prediction, not editor startup.
"""
import argparse
import json
from pathlib import Path
import tempfile
import time

from engine import process
from source_frames import Source


def run(args):
    with Source(args.source, rate=args.rate, image_ext=args.images, cache_bytes=192 << 20) as src:
        first = args.first
        last = first + args.count - 1 if args.count is not None else src.count - 1
        config = dict(w=src.w, h=src.h, fps=round(src.fps), nativeFrames=src.count,
                      first=first, last=last, origin=first+args.origin)
        if args.box:
            config['box'] = args.box
        else:
            config['point'] = args.point
        root = args.output
        root.mkdir(parents=True, exist_ok=False)
        (root/'request.json').write_text(json.dumps(config), encoding='utf-8')
        start = time.perf_counter()
        first_preview = None
        with (tempfile.TemporaryDirectory() as work, (root/'samples.ndjson').open('w', encoding='utf-8') as fp,
              (root/'layers.ndjson').open('w', encoding='utf-8') as layers):
            def receive(**event):
                nonlocal first_preview
                if 'preview' in event and first_preview is None:
                    first_preview = round(time.perf_counter() - start, 3)
                if 'message' in event and ' / ' not in event['message']:
                    print(event['message'], flush=True)
                if 'sample' in event:
                    fp.write(json.dumps(event['sample'], separators=(',', ':'))+'\n')
                    if 'detail' in event:
                        layers.write(json.dumps([event['sample'][0], event['detail']], separators=(',', ':'))+'\n')
            # Keep the exact pre-association subject and optional inclusive
            # alternative separate from the common refinement input.
            with (root/'tracker.ndjson').open('x', encoding='utf-8') as raw:
                def observe(*row):
                    raw.write(json.dumps(row, separators=(',', ':'))+'\n')
                report = process(src, config, args.models, work, receive, observe=observe)
        report['previewSeconds'] = first_preview
        (root/'report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
        print(json.dumps(report), flush=True)


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--models', type=Path, default=Path(__file__).resolve().parents[2]/'desktop/runtime/models')
    p.add_argument('--first', type=int, default=0, help='first absolute source frame')
    p.add_argument('--count', type=int, help='number of source frames')
    p.add_argument('--origin', type=int, default=0, help='prompt offset relative to first')
    p.add_argument('--images', choices=['.png', '.jpg'], default='.png', help='original sequence extension')
    p.add_argument('--rate', type=int, default=30, choices=[30, 60], help='image sequences only')
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument('--box', type=int, nargs=4, metavar=('X0', 'Y0', 'X1', 'Y1'))
    g.add_argument('--point', type=int, nargs=2, metavar=('X', 'Y'))
    return p


if __name__ == '__main__':
    run(parser().parse_args())
