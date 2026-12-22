"""Package a file:// preview and clean H.264 exports from the same resolved frame samples."""
from contextlib import contextmanager
import json
from pathlib import Path
import subprocess
import tempfile

import cv2
import numpy as np

from contract import require, resolve
from sign import artwork, composite, grid
from source_frames import with_alpha, write_png


@contextmanager
def encoder(ffmpeg, src, source, dest, speed):
    """Pipe native RGB frames. Trim only the original audio input, never time-seek the RGB."""
    fps = source['fps']
    duration = (source['end']-source['start'])/fps
    args = [str(ffmpeg), '-hide_banner', '-v', 'error', '-nostdin', '-y',
            '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{src.w}x{src.h}',
            '-framerate', str(int(fps*speed)), '-i', 'pipe:0',
            '-ss', str(source['start']/fps), '-t', str(duration), '-i', str(src.path),
            '-map', '0:v', '-map', '1:a:0?', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
            '-crf', '13', '-preset', 'fast', '-threads', '3', '-g', '30',
            '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-movflags', '+faststart']
    if speed == .5:
        args.extend(['-af', 'aresample=48000,asetrate=24000,aresample=48000'])
    args.append(str(dest))
    with subprocess.Popen(args, stdin=subprocess.PIPE) as proc:
        try:
            yield proc.stdin
        finally:
            proc.stdin.close()
            if proc.wait() != 0:
                raise RuntimeError(f'FFmpeg 编码失败：{dest.name}')


def foreground(im, alpha, root, n):
    x, y, w, h = cv2.boundingRect(alpha)
    if not w:
        return None
    sl = np.s_[y:y+h, x:x+w]
    write_png(root/'fg'/f'{n}.png', with_alpha(im[sl], alpha[sl]))
    return [x, y, w, h]


def export(src, alpha, job, out, ffmpeg):
    source = job['source']
    names = ('source.mp4', 'RIFT-wall-60.mp4', 'RIFT-wall.mp4')
    require(all((out/name).resolve() != src.path.resolve() for name in names),
            '成片目录与原始素材重名，请另选输出目录')
    data = {}
    for engine in ('cotracker3', 'lk'):
        doc = json.loads((out/(engine+'.json')).read_text(encoding='utf-8'))
        require(doc['engine'] == engine and doc['source'] == source
                and doc['reference'] == job['reference'] and doc['mode'] == 'plane',
                '验收需要同一原片区间和参考帧的两条贴面轨迹')
        data[engine] = resolve(doc)
    tex = artwork()
    with tempfile.TemporaryDirectory(dir=out) as td:
        folder = Path(td)
        (folder/'fg').mkdir()
        write_png(folder/'rift.png', tex)
        write_png(folder/'grid.png', grid())
        crops = []
        variants = [('source.mp4', None, 1), ('RIFT-wall-60.mp4', 'cotracker3', 1),
                    ('RIFT-wall.mp4', 'cotracker3', .5)]
        for name, engine, speed in variants:
            print(f'正在写入 {name}', flush=True)
            with encoder(ffmpeg, src, source, folder/name, speed) as stream:
                for i, n in enumerate(range(source['start'], source['end'])):
                    im, mask = src[n], alpha[n]
                    if engine is None:
                        crops.append(foreground(im, mask, folder, n))
                    else:
                        im = composite(im, mask, tex, data[engine][i])
                    stream.write(memoryview(im))
        script = json.dumps(dict(source=source, tracks=data, crops=crops), separators=(',', ':'),
                            ensure_ascii=True, allow_nan=False)
        template = Path(__file__).with_name('preview.html').read_text(encoding='utf-8')
        (folder/'index.html').write_text(template.replace('/*RIFT_DATA*/null', script), encoding='utf-8')
        (out/'fg').mkdir(exist_ok=True)
        for file in (folder/'fg').iterdir():
            file.replace(out/'fg'/file.name)
        for name in ('grid.png', 'rift.png', *(item[0] for item in variants), 'index.html'):
            (folder/name).replace(out/name)
    print(f'验收包已写入 {out.resolve()}', flush=True)
