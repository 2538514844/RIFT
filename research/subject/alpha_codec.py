"""Lossless sparse 8-bit alpha. Wire format implemented by VideoMatte v3."""

import base64

import numpy as np


def pack_alpha(alpha, origin=(0, 0), shape=None):
    """Encode a crop in the original frame's coordinates without padding it."""
    if alpha.ndim != 2 or alpha.dtype != np.uint8:
        raise ValueError('需要单通道八位透明度')
    h, w = alpha.shape
    height, width = alpha.shape if shape is None else shape
    l, t = origin
    if not (0 <= l <= l+w <= width and 0 <= t <= t+h <= height):
        raise ValueError('透明层超出原片边界')
    if not alpha.size:
        return ''
    # Keep only nonzero runs. Flattening the full-width case also merges
    # spans through the end of one row and the beginning of the next.
    if width == w:
        alpha = np.ascontiguousarray(alpha.reshape(1, -1))
    kind = (alpha > 0).astype(np.uint8) + (alpha == 255)
    rows, transitions = np.nonzero(np.diff(kind, axis=1, prepend=0, append=0))
    data = bytearray()

    def put(n):
        while n >= 128:
            data.append(128 | (n & 127))
            n >>= 7
        data.append(n)

    last = 0
    for i, (row, a) in enumerate(zip(rows.tolist(), transitions.tolist())):
        if a >= alpha.shape[1] or not kind[row, a]:
            continue
        b = int(transitions[i+1])
        start = (t + row)*width + l + a
        put(start-last)
        edge = int(kind[row, a] == 1)
        put(2*(b-a) + edge)
        if edge:
            data.extend(alpha[row, a:b].tobytes())
        last = start + b - a
    return base64.b64encode(data).decode('ascii')


def unpack_alpha(code, shape):
    """Validate and decode a frozen alpha supplied by the editor for corrections."""
    h, w = shape
    if not (0 < w <= 8192 and 0 < h <= 8192 and w*h <= 16777216) or len(code) > 4*w*h+16:
        raise ValueError('透明层尺寸无效')
    data = base64.b64decode(code, validate=True)
    mask = np.zeros(h*w, np.uint8)
    pos = end = 0
    last = -1

    def get():
        nonlocal pos
        value = 0
        for bit in (0, 7, 14, 21):
            if pos == len(data):
                break
            b = data[pos]
            pos += 1
            value |= (b & 127) << bit
            if b < 128:
                if bit and not b:
                    break
                return value
        raise ValueError('透明度长度无效')

    while pos < len(data):
        gap, block = get(), get()
        n, literal = divmod(block, 2)
        start = end + gap
        end = start + n
        if n == 0 or end > mask.size or (not gap and literal == last):
            raise ValueError('透明度索引无效')
        if literal:
            if pos+n > len(data):
                raise ValueError('透明度数据截断')
            a = np.frombuffer(data, np.uint8, n, pos)
            if np.any((a == 0) | (a == 255)):
                raise ValueError('透明度边缘数据无效')
            mask[start:end] = a
            pos += n
        else:
            mask[start:end] = 255
        last = literal
    return mask.reshape(shape)
