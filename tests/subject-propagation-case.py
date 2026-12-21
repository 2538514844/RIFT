"""Replay the one-stroke demo and test stops on explicit native-frame cuts.

This is an acceptance fixture, never imported by the predictor. It needs the
original recording and a copy of the held-block project after the first
local object brush from TESTING.md. It writes no files and loads no weights.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import sys
import zlib

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/'research/subject'))
from alpha_codec import unpack_alpha
from corrections import process_edit
from engine import validate_request
from source_frames import Source


def load_stroke(path):
    with path.open('rb') as f:
        assert f.read(7) == b'RIFT06\n'
        header = json.loads(f.read(int.from_bytes(f.read(4), 'little')))
        codes = []
        for size, checksum in header['alphaV1']:
            data = f.read(size)
            assert len(data) == size and zlib.crc32(data) == checksum
            codes.append(base64.b64encode(data).decode())
    track = header['doc']['parts'][-1]['mask']['track']
    recipe = track['refine']
    index = len(recipe['visible'])-1
    assert len(recipe['frames']) == 120 and index > 0
    pin = 36
    row = recipe['frames'][pin]
    stroke = row['layers'][index]
    assert not codes[stroke['base']] and codes[stroke['mask']] == codes[stroke['guard']]
    edit = dict(mode='propagate', mask=codes[stroke['mask']], value=codes[stroke['value']],
                source=codes[stroke['value']], subject=codes[track['samples'][pin][3]])
    expected = {}
    for i, frame in enumerate(recipe['frames']):
        if i != pin and len(frame['layers']) > index and 'mask' in frame['layers'][index]:
            part = frame['layers'][index]
            assert 'guard' not in part
            expected[i] = (codes[part['mask']], codes[part['value']])
    return pin, edit, expected


class Sequence:
    def __init__(self, src, start, count, cut=None):
        self.w, self.h, self.fps = src.w, src.h, round(src.fps)
        self.count, self.src, self.start, self.cut = count, src, start, cut

    def __getitem__(self, i):
        if not 0 <= i < self.count:
            raise IndexError(i)
        if self.cut is not None and not 30 <= i <= 42:
            return self.src[self.cut+i]
        return self.src[self.start+i]


def run(source, project):
    manifest = json.loads((HERE/'subject-refine-cases.json').read_bytes())['independent']
    _, _, rate, first, count, anchor, _, sha = next(row for row in manifest if row[0] == 'held-block')
    tool = next(row for row in manifest if row[0] == 'held-tool')
    origin, edit, expected = load_stroke(project)
    assert round(source.fps) == rate
    digest = hashlib.sha256()
    for i in range(count):
        digest.update(source[first+i])
    assert digest.hexdigest() == sha
    shape = source.h, source.w
    for name, cut in [('continuous', None), ('recording-start', 0), ('tool-scene', tool[3])]:
        src = Sequence(source, first, count, cut)
        req = validate_request(dict(w=src.w, h=src.h, fps=rate, nativeFrames=count, origin=origin,
                                    first=0, last=anchor-1, edit=edit))
        changes, stats = {}, {}

        def receive(**event):
            if 'patch' in event:
                n, mask, value = event['patch']
                assert n not in changes and n != origin
                changes[n] = (mask, value)
            if 'report' in event:
                stats.update(event['report'])

        process_edit(src, req, None, receive)
        print(name, len(changes), min(changes, default=None), max(changes, default=None),
              stats, flush=True)
        assert stats['count'] == len(changes)
        assert set(changes) == (set(expected) if cut is None else set(range(30, 43))-{origin})
        assert stats['reason']
        for n, pair in changes.items():
            for a, b in zip(pair, expected[n], strict=True):
                assert np.array_equal(unpack_alpha(a, shape), unpack_alpha(b, shape)), n


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('project', type=Path)
    args = parser.parse_args()
    with Source(args.source, cache_bytes=400 << 20) as recording:
        run(recording, args.project)
