"""Original geometric RIFT neon artwork. Straight-alpha BGRA for CSS and OpenCV."""
import cv2
import numpy as np


def artwork():
    # Local coordinates leave a transparent margin for the broad bloom.
    scale = 4
    h, w = 160*scale, 384*scale
    mask = np.zeros((h, w), np.uint8)

    def shape(points, value=255):
        cv2.fillPoly(mask, [np.int32(np.array(points)*scale)], value, lineType=cv2.LINE_AA)

    # R with a square counter, slab I, stepped F and T. All strokes share a cap height.
    shape([(51,119),(51,41),(108,41),(119,52),(119,80),(107,92),(123,119),
           (99,119),(84,93),(72,93),(72,119)])
    shape([(72,59),(95,59),(98,62),(98,72),(95,75),(72,75)], 0)
    shape([(133,41),(181,41),(181,58),(168,58),(168,102),(181,102),
           (181,119),(133,119),(133,102),(146,102),(146,58),(133,58)])
    shape([(195,41),(257,41),(257,60),(217,60),(217,73),(248,73),
           (248,91),(217,91),(217,119),(195,119)])
    shape([(267,41),(335,41),(335,60),(312,60),(312,119),(290,119),(290,60),(267,60)])
    fg = mask.astype(np.float32)/255
    y = np.clip((np.arange(h, dtype=np.float32)[:, None, None]/scale-41)/78, 0., 1.)

    def blur(a, radius):
        # Downsample only the wide photometric falloff, never the glyph edge.
        size = max(1, int(radius*scale/5))
        small = cv2.resize(a, (w//size, h//size), interpolation=cv2.INTER_AREA)
        soft = cv2.GaussianBlur(small, (0, 0), radius*scale/size)
        return cv2.resize(soft, (w, h), interpolation=cv2.INTER_LINEAR)

    def spread(radius):
        k = 2*round(radius*scale)+1
        return cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))

    rgb = np.zeros((h, w, 3), np.float32)
    opacity = np.zeros((h, w, 1), np.float32)

    def paint(a, color):
        a = np.clip(a, 0., 1.)[:, :, None]
        rgb[:] = rgb*(1-a) + a*np.asarray(color, np.float32)
        opacity[:] = opacity*(1-a) + a

    ink = np.roll(spread(3), 5*scale, axis=0)
    paint(blur(ink, 5)*.91, [6, 10, 37])
    paint(blur(spread(7), 17)*.87, [0, 184, 255]*(1-y) + [62, 72, 255]*y)
    paint(ink*.94, [5, 29, 67])
    paint(np.roll(spread(1), 4*scale, axis=0), [14, 81, 151])
    paint(blur(fg, 6)*.98, [0, 229, 255]*(1-y) + [15, 128, 255]*y)
    paint(spread(1.8)*.94, [34, 251, 255]*(1-y) + [32, 148, 255]*y)
    paint(fg, [255, 255, 255]*(1-y) + [52, 211, 255]*y)
    inner = cv2.erode(fg, np.ones((13, 13), np.uint8))
    paint(inner*.76, [246, 255, 255])
    # Fade through the very last transparent texels so the texture border never shows.
    edge = np.minimum(np.arange(h), np.arange(h)[::-1])[:, None]
    side = np.minimum(np.arange(w), np.arange(w)[::-1])[None, :]
    straight = rgb/np.maximum(opacity, 1e-6)
    opacity[:, :, 0] *= np.minimum(1., np.minimum(edge, side)/(12*scale))
    return np.rint(np.dstack((straight[:, :, ::-1], opacity*255))).clip(0, 255).astype(np.uint8)


def grid():
    h, w = 400, 960
    im = np.zeros((h, w, 4), np.uint8)
    for x in range(0, w+1, 80):
        cv2.line(im, (min(x, w-2), 0), (min(x, w-2), h-1), (215, 249, 61, 225), 2)
    for y in range(0, h+1, 80):
        cv2.line(im, (0, min(y, h-2)), (w-1, min(y, h-2)), (215, 249, 61, 225), 2)
    cv2.rectangle(im, (2, 2), (w-3, h-3), (250, 250, 255, 245), 4)
    for x in (0, w-1):
        for y in (0, h-1):
            cv2.circle(im, (x, y), 14, (60, 180, 255, 255), -1)
    return im


def composite(frame, alpha, texture, sample):
    """Source → perspective artwork → original foreground with V1 soft opacity."""
    pts = np.asarray(sample['corners'])
    x, y, width, height = cv2.boundingRect(np.float32(pts))
    l, t = max(0, x), max(0, y)
    r, b = min(frame.shape[1], x+width+1), min(frame.shape[0], y+height+1)
    if l >= r or t >= b:
        return frame
    # Align texture and canvas pixel centers, as in the CSS unit-square transform.
    h, w = texture.shape[:2]
    uv = np.array([[1/w, 0, .5/w], [0, 1/h, .5/h], [0, 0, 1.]])
    offset = np.array([[1., 0, -l-.5], [0, 1., -t-.5], [0, 0, 1.]])
    transform = offset @ np.asarray(sample['matrix']).reshape(3, 3) @ uv
    layer = cv2.warpPerspective(texture, transform, (r-l, b-t), flags=cv2.INTER_LINEAR)
    a = (layer[:, :, 3:4].astype(np.float32)/255)*(1-alpha[t:b, l:r, None]/255.)
    out = frame.copy()
    base = out[t:b, l:r]
    base[:] = np.rint(base*(1-a)+layer[:, :, :3]*a).astype(np.uint8)
    return out
