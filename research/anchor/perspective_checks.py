"""Geometry checks. Supply independent ground truth, never the fitted card itself."""
import numpy as np

from contract import homography, project, require


GRID = np.array([(x/4, y/4) for y in range(5) for x in range(5)], np.float64)


def shape(front, aspect):
    """Measure opposite-edge and right-angle errors, independently of card rotation."""
    homography(front)
    require(np.isfinite(aspect) and aspect > 0, '无效字面比例')
    edges = np.roll(front, -1, axis=0) - front
    lengths = np.linalg.norm(edges, axis=1)
    angles = np.degrees(np.arctan2(edges[:, 1], edges[:, 0]))
    delta = angles - 90*np.arange(4)
    angle = abs((delta[:, None]-delta+180) % 360-180).max()
    width, height = lengths[::2].mean(), lengths[1::2].mean()
    return dict(angle_deg=float(angle), aspect_pct=float(abs(width/height/aspect-1)*100),
                right_minus_left_pct=float((lengths[1]/lengths[3]-1)*100))


def check_truth(corners, expected, reference, returns, front_view, aspect):
    """Compare every predicted grid against an independently projected 5x5 grid."""
    truth = np.asarray(expected, np.float64)
    require(len(corners) > 0 and truth.shape == (len(corners), len(GRID), 2)
            and np.isfinite(truth).all(), '需要完整逐帧网格真值')
    checkpoints = [reference, *returns]
    require(all(isinstance(i, int) and 0 <= i < len(corners) for i in checkpoints), '检查帧越界')
    grids = np.array([project(homography(q), GRID) for q in corners])
    maximum = np.linalg.norm(grids-truth, axis=2).max(axis=1)
    ref = shape(project(front_view, corners[reference]), aspect)
    p95, peak = np.percentile(maximum, [95, 100])
    passed = (ref['angle_deg'] <= 1 and ref['aspect_pct'] <= 2 and p95 <= 2
              and peak <= 4 and maximum[checkpoints].max() <= 2)
    return dict(passed=bool(passed), reference=ref, p95_px=float(p95),
                peak_px=float(peak), worst_frame=int(maximum.argmax()), frames=maximum.tolist())
