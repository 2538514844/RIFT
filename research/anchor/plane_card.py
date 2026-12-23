"""One reference-frame placement. Wall points must have known relative X/Y scale."""
import cv2
import numpy as np

from contract import UNIT, homography, project, require


def calibrate(wall, image, *, max_error):
    """Fit wall -> native pixels. Both coordinate systems run right and down."""
    world, pixels = (np.asarray(p, np.float64) for p in (wall, image))
    require(world.ndim == 2 and world.shape[1] == 2 and len(world) >= 4
            and world.shape == pixels.shape, '需要至少四对同面坐标')
    require(np.isfinite(max_error) and max_error > 0, '需要像素误差上限')
    for p in (world, pixels):
        require(np.isfinite(p).all() and len(np.unique(p, axis=0)) == len(p), '标定点重复或无效')
        spread = np.linalg.svd(p-p.mean(axis=0), compute_uv=False)
        require(spread[1] > spread[0]*1e-4, '标定点近似共线')
    # All correspondences are supplied deliberately. Never trim inconvenient points.
    H, _ = cv2.findHomography(world, pixels, 0)
    require(H is not None and np.isfinite(H).all(), '缺少可解的墙面约束')
    depth = H[2, :2] @ world.mean(axis=0) + H[2, 2]
    require(abs(depth) > 1e-8, '标定点跨过投影极点')
    H = H/depth
    require(np.linalg.det(H) > 0, '墙面翻转或退化')
    errors = np.linalg.norm(project(H, world)-pixels, axis=1)
    require(errors.max() <= max_error, '标定点与同一平面不符')
    return H


def rectangle(center, height, aspect, degrees=0.):
    """A rigid card in wall units. Rotation is clockwise in the image convention."""
    center = np.asarray(center, np.float64)
    require(center.shape == (2,) and np.isfinite(center).all()
            and np.isfinite([height, aspect, degrees]).all()
            and min(height, aspect) > 0, '字面位置或尺寸无效')
    c, s = np.cos(np.deg2rad(degrees)), np.sin(np.deg2rad(degrees))
    return center + ((UNIT-.5)*[aspect*height, height]) @ np.array([[c, s], [-s, c]])


def upright(H, previous, aspect):
    """Preserve the wall-space average of the four corners and their mean vertical span."""
    homography(previous)
    q = project(np.linalg.inv(H), previous)
    height = q[2:, 1].mean() - q[:2, 1].mean()
    card = rectangle(q.mean(axis=0), height, aspect)
    corners = project(H, card)
    homography(corners)
    return corners
