"""Read the actual source, never a poster, proxy, JPEG dump or resized preview."""
from collections import OrderedDict
from pathlib import Path
import math

import cv2
import numpy as np


class Source:
    """Zero-based native frame indices. Only decoded BGR8 images are cached.

    OpenCV/FFmpeg performs the source codec's YUV to BGR conversion once per
    decode. Frame files are for lossless sequences or datasets released as
    individual images. Precision-sensitive transforms take a Source, not a
    screenshot from the interactive viewer.
    """

    def __init__(self, path, *, rate=None, cache_bytes=96 << 20, image_ext='.png', still=False):
        self.path = Path(path).resolve()
        self.cap = None
        self.cache = OrderedDict()
        self._position = 0
        self.files = None
        if still:
            if not self.path.is_file():
                raise ValueError('原图不存在')
            self.files, self.count, self.fps = [self.path], 1, 30.
        elif self.path.is_dir():
            # Some benchmarks ship original JPEGs alongside PNG labels. Only
            # read the extension explicitly requested for that dataset.
            if image_ext not in ('.png', '.jpg'):
                raise ValueError('序列只支持 PNG 或数据集原始 JPG')
            self.files = sorted(f for f in self.path.iterdir() if f.suffix.lower() == image_ext)
            self.fps = float(rate or 30)
            self.count = len(self.files)
        else:
            if not self.path.is_file():
                raise FileNotFoundError(self.path)
            self.cap = cv2.VideoCapture(str(self.path), cv2.CAP_FFMPEG)
            if not self.cap.isOpened():
                self.close()
                raise ValueError('无法打开原视频')
            self.fps = self.cap.get(cv2.CAP_PROP_FPS)
            self.count = int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT))
        try:
            if not math.isfinite(self.fps) or self.fps <= 0 or self.count < 1:
                raise ValueError('缺少可解码的原始帧')
            first = self._decode(0)
            self.h, self.w = first.shape[:2]
            self.cache_limit = max(1, cache_bytes // first.nbytes)
            self.cache[0] = first
        except Exception:
            self.close()
            raise

    def _decode(self, n):
        if self.files is not None:
            data = self.files[n].read_bytes()
            image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
            if image is not None and image.ndim == 2:
                # Preserve native 8/16-bit samples without re-encoding the source.
                image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
            elif image is not None and image.ndim == 3 and image.shape[2] == 4:
                # Never pass a source alpha into the segmenter.
                image = image[:, :, :3].copy()
        else:
            cap = self.cap
            if cap is None:
                raise ValueError('视频读取器已关闭')
            if n < self._position or n - self._position > 16:
                if not cap.set(cv2.CAP_PROP_POS_FRAMES, n):
                    raise ValueError(f'原视频无法定位到第 {n} 帧')
                self._position = n
            while self._position < n:
                if not cap.grab():
                    raise ValueError(f'无法跳至第 {n} 帧')
                self._position += 1
            ok, image = cap.read()
            self._position += 1
            if not ok or round(cap.get(cv2.CAP_PROP_POS_FRAMES)) != n + 1:
                raise ValueError(f'原视频第 {n} 帧解码失败或帧号不匹配')
        if image is None or image.dtype not in (np.uint8, np.uint16) or image.ndim != 3 or image.shape[-1] != 3:
            raise ValueError(f'第 {n} 帧需要三通道图像')
        image.flags.writeable = False
        return image

    def __getitem__(self, n):
        if not isinstance(n, (int, np.integer)) or not 0 <= n < self.count:
            raise IndexError(n)
        if n not in self.cache:
            image = self._decode(int(n))
            if image.shape[:2] != (self.h, self.w):
                raise ValueError(f'第 {n} 帧的尺寸与原视频不符')
            while len(self.cache) >= self.cache_limit:
                self.cache.popitem(last=False)
            self.cache[n] = image
        self.cache.move_to_end(n)
        return self.cache[n]

    def close(self):
        if self.cap is not None:
            self.cap.release()
            self.cap = None
        self.cache.clear()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def model_rgb8(frame):
    """SAM expects RGB8. Leave the raw source unchanged, even for 16-bit PNGs."""
    if frame.dtype == np.uint16:
        frame = np.rint(frame / 257.).astype(np.uint8)
    return cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)


def native_crop(frame, point, side):
    """Integer window, one native pixel per pixel. No interpolation or padding."""
    h, w = frame.shape[:2]
    x, y = point
    if not 0 <= x < w or not 0 <= y < h or side <= 0:
        raise ValueError('裁切中心或尺寸超出范围')
    left = min(max(0, round(x - side / 2)), max(0, w - side))
    top = min(max(0, round(y - side / 2)), max(0, h - side))
    return frame[top:top + side, left:left + side], (left, top)


def with_alpha(image, alpha):
    """Match PNG channel depths without changing any source color samples."""
    if (image.dtype not in (np.uint8, np.uint16) or image.ndim != 3 or image.shape[2] != 3
            or alpha.dtype != np.uint8 or alpha.shape != image.shape[:2]):
        raise ValueError('原图尺寸或透明度格式不匹配')
    channel = alpha.astype(np.uint16)*257 if image.dtype == np.uint16 else alpha
    return np.dstack((image, channel))


def write_png(path, image):
    """Lossless bytes, including when a local path contains non-ASCII text."""
    if image.dtype not in (np.uint8, np.uint16) or Path(path).suffix.lower() != '.png':
        raise ValueError('只接受无损整数 PNG')
    ok, encoded = cv2.imencode('.png', image, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    if not ok:
        raise OSError('无法编码 PNG')
    Path(path).write_bytes(encoded.tobytes())
