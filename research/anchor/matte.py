"""Adapter for the sealed V1 B path. Cache only the source-indexed soft alpha."""
import json
from pathlib import Path
import tempfile

import cv2
import numpy as np
from alpha_codec import unpack_alpha


def extract(src, start, end, origin, box, models, dest):
    import engine
    req = dict(w=src.w, h=src.h, nativeFrames=src.count, fps=round(src.fps),
               first=start, last=end-1, origin=origin, box=box, edgeMode='B')
    dest = Path(dest)
    if dest.exists():
        raise FileExistsError(f'已存在前景缓存，请直接复用或指定新文件：{dest}')
    header = dict(width=src.w, height=src.h, fps=req['fps'], start=start, end=end)
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        tmp = Path(temp) / 'v1.jsonl'
        with tmp.open('w', encoding='utf-8') as out:
            print(json.dumps(dict(source=header, edgeMode='B')), file=out)

            def emit(**event):
                if 'sample' in event:
                    print(json.dumps(event['sample']), file=out)
                if 'message' in event:
                    print(event['message'], flush=True)
            report = engine.process(src, req, models, temp, emit)
        Matte(tmp, header)
        tmp.replace(dest)
    return report


class Matte:
    def __init__(self, path, source, additions=()):
        self.rows = {}
        self.additions = {}
        self.shape = source['height'], source['width']
        with Path(path).open(encoding='utf-8') as f:
            meta = json.loads(f.readline())
            fields = ('width', 'height', 'fps')
            cache = meta['source']
            if (meta.get('edgeMode') != 'B' or any(cache[k] != source[k] for k in fields)
                    or not cache['start'] <= source['start'] < source['end'] <= cache['end']):
                raise ValueError('前景 B 与所选原片尺寸、帧率或区间不符')
            for expected in range(cache['start'], cache['end']):
                line = f.readline()
                if not line:
                    raise ValueError(f'缺少第 {expected} 帧前景')
                n, state, score, code = json.loads(line)
                if type(n) is not int or n != expected or not isinstance(code, str):
                    raise ValueError(f'第 {expected} 帧前景记录无效')
                if source['start'] <= n < source['end']:
                    self.rows[n] = code
            if f.read().strip():
                raise ValueError('前景缓存存在多余帧')
        # Optional, explicit keep strokes from the shot. No automatic edge repair.
        for item in additions:
            n = item['frame']
            vertices = np.asarray(item['polygon'], dtype=np.float64)
            if (type(n) is not int or n not in self.rows or vertices.ndim != 2
                    or vertices.shape[1] != 2 or len(vertices) < 3
                    or not ((vertices >= 0) & (vertices < self.shape[::-1])).all()):
                raise ValueError('手动前景补画超出所选原片')
            self.additions.setdefault(n, []).append(np.rint(vertices).astype(np.int32))

    def __getitem__(self, frame):
        alpha = unpack_alpha(self.rows[frame], self.shape)
        if frame in self.additions:
            keep = np.zeros_like(alpha)
            for polygon in self.additions[frame]:
                cv2.fillPoly(keep, [polygon], 255, lineType=cv2.LINE_AA)
            cv2.GaussianBlur(keep, (7, 7), 1.35, dst=keep)
            np.maximum(alpha, keep, out=alpha)
        return alpha


def background(alpha, margin=7):
    """Exclude anti-aliased foreground and a guard band from point measurements."""
    bg = cv2.compare(alpha, 0, cv2.CMP_EQ)
    if margin:
        bg = cv2.erode(bg, np.ones((2*margin+1,)*2, np.uint8))
    return bg
