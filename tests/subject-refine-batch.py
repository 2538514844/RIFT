"""Local, label-free replay of the edit.19 paired evaluation.

Each case lists id, source, fps, first, count, relative prompt, box and
SHA256. Video digests use sequentially decoded native BGR. A single photo
uses file bytes, a sequence hashes the ordered file digests (hex, joined).
Reference masks are deliberately absent from these inputs.
"""
import argparse
import gc
import hashlib
import json
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent/'research/subject'
MANIFEST = HERE/'subject-refine-cases.json'
sys.path.insert(0, str(ENGINE))
from source_frames import Source


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def check_snapshot(manifest):
    if manifest['version'] != 1:
        raise ValueError('清单格式不受支持')
    for name, expected in manifest['predictor'].items():
        if digest(ENGINE/name) != expected:
            raise ValueError(f'与冻结版本不一致，请在对应的 Git 标签下复测 · {name}')
    for name, expected in manifest['enhancements'].items():
        if digest(HERE.parent/'desktop/runtime/precision'/name) != expected:
            raise ValueError(f'增强包校验失败 · {name}')


def input_case(case, args, cache):
    name, rel, rate, start, count, at, box, sha = case
    root, _, suffix = rel.partition('/')
    path = args.sources[root]/suffix
    if root == 'recording':
        key = (path, start, count)
        if key not in cache:
            hash_ = hashlib.sha256()
            with Source(path, cache_bytes=24 << 20) as source:
                if abs(source.fps-rate) > .02:
                    raise ValueError('源帧率不一致')
                for n in range(start, start+count):
                    hash_.update(source[n])
            cache[key] = hash_.hexdigest()
        actual = cache[key]
    elif count == 1:
        actual = digest(path)
    else:
        pattern = '*.jpg' if root == 'davis' else '*.png'
        files = sorted(path.glob(pattern))[start:start+count]
        actual = hashlib.sha256(''.join(digest(p) for p in files).encode()).hexdigest()
    if actual != sha:
        raise ValueError(f'输入不匹配 · {name}')
    return path


def predict(case, path, output):
    from track_cli import run
    name, rel, rate, start, count, at, box, _ = case
    with tempfile.TemporaryDirectory() as tmp:
        if count == 1:
            # Isolate the original file. No thumbnail, re-encoding or label.
            (Path(tmp)/path.name).write_bytes(path.read_bytes())
            path = Path(tmp)
        ext = '.jpg' if count == 1 or rel.startswith('davis/') else '.png'
        run(argparse.Namespace(source=path, images=ext, rate=rate, first=start, count=count,
                               origin=at, box=box, output=output/name,
                               models=HERE.parent/'desktop/runtime/models'))
    gc.collect()


def verify_predictions(cases, folder):
    from score_refine import sequence
    hashes = {}
    for name, _, rate, start, count, at, box, _ in cases:
        p = folder/name
        req = json.loads((p/'request.json').read_bytes())
        prompt = [req[k] for k in ('fps', 'first', 'last', 'origin', 'box')]
        if prompt != [rate, start, start+count-1, start+at, box]:
            raise ValueError(f'提示或范围改变 · {name}')
        if sum(1 for _ in sequence(p)) != count:
            raise ValueError(f'帧数不一致 · {name}')
        hashes[name] = {key: digest(p/key) for key in ('request.json', 'report.json',
                        'tracker.ndjson', 'samples.ndjson', 'layers.ndjson')}
    record = {'manifest': digest(MANIFEST), 'prediction': hashes}
    seal = folder/'predictions.sha256.json'
    if not seal.exists():
        with seal.open('x', encoding='utf-8') as stream:
            json.dump(record, stream, indent=2, sort_keys=True)
    if json.loads(seal.read_bytes()) != record:
        raise ValueError('与已封存的预测不一致')
    print(seal, digest(seal))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('group', choices=['development', 'independent'])
    p.add_argument('--data', type=Path, default=Path('.'), help='原图片目录的共同上级')
    roots = ['recording', 'davis', 'AnimeRun', 'PPM-100', 'anime-segmentation', 'controls']
    for root in roots:
        p.add_argument('--'+root, dest=root, type=Path)
    job = p.add_mutually_exclusive_group()
    job.add_argument('--run', type=Path, help='运行整组，必须指定新目录')
    job.add_argument('--seal', type=Path, help='重组所有帧并封存或复核已有预测')
    args = p.parse_args()
    data = json.loads(MANIFEST.read_bytes())
    check_snapshot(data)
    cases = data[args.group]
    if not args.seal:
        args.sources = {r: vars(args)[r] or args.data/r for r in roots}
        cache = {}
        paths = [input_case(c, args, cache) for c in cases]
        print('输入核验完成', len(paths), sum(c[4] for c in cases), flush=True)
        if args.run:
            args.run.mkdir(parents=True, exist_ok=False)
            for case, path in zip(cases, paths, strict=True):
                print(case[0], flush=True)
                predict(case, path, args.run)
            check_snapshot(data)
    if args.run or args.seal:
        verify_predictions(cases, args.run or args.seal)


if __name__ == '__main__':
    main()
