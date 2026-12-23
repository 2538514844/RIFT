"""Standalone offline CLI. No editor imports, host messages or project writes."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys
import time

# desktop/runtime's embeddable Python ignores the script directory and PYTHONPATH.
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent/'subject')]

import cv2
from source_frames import Source
from engines import cotracker, optical_flow, seeds
from surface import estimate, tracking_points
from matte import Matte, extract
from motion import check_config, solve


def save(path, data):
    tmp = path.with_suffix('.json.part')
    tmp.write_text(json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(path)


def analyze(src, job, alpha, engine, args):
    start = time.perf_counter()
    ref = job['reference']
    points = (seeds(src[ref], alpha[ref], job['region']) if args.legacy else
              tracking_points(src[ref], alpha[ref], job['region'], job.get('crop'), 'position' in job))
    params = (src, alpha, job['source'], ref, points)
    if engine == 'lk':
        measurements, stats = optical_flow(*params, retry=not args.legacy)
    else:
        if not args.repo or not args.weights:
            raise ValueError('CoTracker3 需要 --repo 和 --weights，未切换引擎')
        measurements, stats = cotracker(*params, args.repo, args.weights, args.device, job.get('crop'))
    estimates = None if args.legacy else estimate(src, alpha, job, measurements)
    track, diag = solve(engine, job, alpha, measurements, estimates)
    stats.update(engine=engine, seeds=len(points), seconds=round(time.perf_counter()-start, 3),
                 methods=dict(Counter(d['method'] for d in diag.values())),
                 occluded=sum(row['occluded'] for row in track['frames']), source=job['source'],
                 reference=ref, manual=len(track['manual']), foregroundEdits=len(alpha.additions))
    print(json.dumps(stats, ensure_ascii=False), flush=True)
    save(args.out/(engine+'.json'), track)
    save(args.out/(engine+'.report.json'), dict(summary=stats, diagnostics=diag))


def main():
    parser = argparse.ArgumentParser(description='RIFT 本机 2.5D 锚点 V1')
    parser.add_argument('command', choices=['matte', 'track', 'preview'])
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--matte', type=Path, required=True, help='V1 B 独立缓存 .jsonl')
    parser.add_argument('--job', type=Path, help='参考区域、贴面四角或钉点及原片区间')
    parser.add_argument('--out', type=Path, help='轨迹和验收包目录')
    parser.add_argument('--range', nargs=2, type=int, dest='interval', metavar=('START', 'END'))
    parser.add_argument('--box', type=int, nargs=4)
    parser.add_argument('--origin', type=int)
    parser.add_argument('--engine', choices=['cotracker3', 'lk', 'both'], default='both')
    parser.add_argument('--repo', type=Path, help='本地官方 co-tracker 仓库')
    parser.add_argument('--weights', type=Path, help='官方 scaled_offline.pth')
    parser.add_argument('--device', choices=['cuda', 'cpu'], default='cuda')
    parser.add_argument('--legacy', action='store_true', help='仅用于复测 edit.27 的原始稀疏拟合')
    parser.add_argument('--ffmpeg', default='ffmpeg')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    cv2.ocl.setUseOpenCL(False)
    with Source(args.source) as src:
        if args.command == 'matte':
            if not args.box or args.origin is None or not args.interval:
                parser.error('matte 需要 --box、--origin、--range')
            args.matte.parent.mkdir(parents=True, exist_ok=True)
            report = extract(src, *args.interval, args.origin, args.box,
                             ROOT/'desktop/runtime/models', args.matte)
            print(json.dumps(report, ensure_ascii=False))
            return
        if not args.job or not args.out:
            parser.error('track 和 preview 需要 --job 和 --out')
        job = json.loads(args.job.read_text(encoding='utf-8-sig'))
        check_config(job, src)
        alpha = Matte(args.matte, job['source'], job.get('foreground', []))
        args.out.mkdir(parents=True, exist_ok=True)
        if args.command == 'track':
            for engine in (('cotracker3', 'lk') if args.engine == 'both' else (args.engine,)):
                analyze(src, job, alpha, engine, args)
        else:
            from export import export
            export(src, alpha, job, args.out, args.ffmpeg)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, ImportError, RuntimeError, KeyError, TypeError, cv2.error) as exc:
        print('锚点任务失败：', exc, file=sys.stderr)
        sys.exit(1)
