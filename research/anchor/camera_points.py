"""Track widely separated static scene candidates. No title, subject class or clip priors."""
import cv2
import numpy as np

from contract import require
from engines import directions, inside
from matte import background


def select(gray, visible, limit=1200):
    h, w = gray.shape
    distance = max(4, round(np.sqrt(h*w/limit)*.39))
    features = cv2.goodFeaturesToTrack(gray, 5*limit, .003, distance, mask=visible, blockSize=5)
    require(features is not None and len(features) >= 24, '背景纹理太少，无法解算相机')
    cells = {}
    for pt in features[:, 0]:
        key = tuple((pt*[14/w, 9/h]).astype(int))
        cells.setdefault(key, []).append(pt)
    ranked = sorted(((i, k, pt) for k, group in cells.items() for i, pt in enumerate(group)),
                    key=lambda item: item[:2])
    return np.float32([pt for _, _, pt in ranked[:limit]])


def rotation_seed(previous, image):
    h,w=image.shape
    # For a large rotation, polar resampling makes horizontal and vertical turns nearly translational.
    best=None
    size=(max(1,round(w/4)),max(1,round(h/4)))
    a,b=[cv2.resize(frame,size,interpolation=cv2.INTER_AREA) for frame in (previous,image)]
    yy,xx=np.indices(a.shape,np.float32)
    ux,uy=xx-size[0]*.5,yy-size[1]*.5
    for f in (h/8.,h*.18,h*.27,h*.42):
        x,y=np.tan(ux/f),np.tan(uy/f)
        maps=(x*f+size[0]*.5,y*f*np.sqrt(1+x*x)+size[1]*.5)
        pt,after=[cv2.remap(z,*maps,cv2.INTER_LINEAR) for z in (a,b)]
        tw,th=int(min(f*.88,size[0]*.53)),int(min(f*.64,size[1]*.48))
        cx,cy=size[0]//2-tw//2,size[1]//2-th//2
        score,at=cv2.minMaxLoc(cv2.matchTemplate(after,pt[cy:cy+th,cx:cx+tw],cv2.TM_CCOEFF_NORMED))[1::2]
        if best is None or score>best[0]:
            best=score,(at[0]-cx)/f,(at[1]-cy)/f,f
    s,x,y,f=best
    K=np.array([[f*4,0,w*.5],[0,f*4,h*.5],[0,0,1.]])
    R=cv2.Rodrigues(np.float64([-y,x,0]))[0]
    return K@R@np.linalg.inv(K),best


def match_images(before, after):
    # Large, sudden motion can outrun the coarsest LK pyramid. Only seed
    # a flow retry from these matches. The homography is not a camera pose.
    sift = cv2.SIFT_create(nfeatures=1800, contrastThreshold=.025)
    k1, f1 = sift.detectAndCompute(before, None)
    k2, f2 = sift.detectAndCompute(after, None)
    if min(len(k1), len(k2)) < 16:
        return None
    pairs = cv2.BFMatcher().knnMatch(f1, f2, k=2)
    good = [m for m, n in pairs if m.distance < .76*n.distance]
    if len(good) < 12:
        return None
    a = np.float32([k1[m.queryIdx].pt for m in good])
    b = np.float32([k2[m.trainIdx].pt for m in good])
    H, used = cv2.findHomography(a, b, cv2.RANSAC, 5.)
    return H if H is not None and used.sum() >= 10 else None


def measure(previous, current, p, guess, visible, levels=3, window=21):
    args = dict(winSize=(window, window), maxLevel=levels, flags=cv2.OPTFLOW_USE_INITIAL_FLOW,
                criteria=(3, 22, .015))
    q, a, error = cv2.calcOpticalFlowPyrLK(previous, current, p, guess.copy(), **args)
    back, b, _ = cv2.calcOpticalFlowPyrLK(current, previous, q, p.copy(), **args)
    ok = ((a.ravel() != 0) & (b.ravel() != 0) & (error.ravel() < 26.)
          & (np.linalg.norm(p-back, axis=1) < 1.1) & inside(visible, q))
    return q, ok


def observe(frames, alpha, source, reference, progress=None):
    def read(n):
        image = cv2.cvtColor(frames[n], cv2.COLOR_BGR2GRAY)
        visible = background(alpha[n], 12)
        margin = min(14, min(visible.shape)//20)
        visible[:margin] = visible[-margin:] = 0
        visible[:, :margin] = visible[:, -margin:] = 0
        return image, visible

    initial, mask = read(reference)
    seeds = select(initial, mask)
    start, end = source['start'], source['end']
    points = np.full((end-start, len(seeds), 2), np.nan, np.float32)
    points[reference-start] = seeds
    count = 1
    for sequence in directions(source, reference):
        prev, active, p = initial, np.arange(len(seeds)), seeds
        def chunks(seq):
            # Decode backwards in short forward blocks to avoid repeated expensive seeks.
            for i in range(0, len(seq), 20):
                block = seq[i:i+20]
                images = {n: read(n) for n in sorted(block)}
                for n in block:
                    yield n, images.pop(n)
        for n, (image, visible) in chunks(sequence[1:]):
            guess, ok = measure(prev, image, p, p, visible, 4)
            if ok.sum() < .65*len(p):
                H, (score, rx, ry, _) = rotation_seed(prev, image)
                if score < .35 or np.hypot(rx, ry) < .02:
                    H = match_images(prev, image)
                if H is not None:
                    q, keep = measure(prev, image, p, cv2.perspectiveTransform(p[:, None], H)[:, 0], visible, 2)
                    if keep.sum() > ok.sum():
                        guess, ok = q, keep
            current = points[n-start]
            current[active[ok]] = guess[ok]
            # Recheck against original texture. Avoid chaining small displacements.
            tracked = active[ok]
            if len(tracked) < 15:
                raise ValueError(f'源帧 {n} 的背景特征中断，请按镜头分段或换参考帧')
            refit, good = measure(initial, image, seeds[tracked], current[tracked], visible, 0, 15)
            good &= np.linalg.norm(refit-current[tracked], axis=1) < 2.5
            current[tracked[good]] = refit[good]
            lost = np.setdiff1d(np.arange(len(seeds)), tracked)
            if len(lost):
                # Re-entry is accepted only after an independent reference match.
                H, _ = cv2.findHomography(seeds[tracked], current[tracked], cv2.RANSAC, 5., maxIters=300)
                if H is not None:
                    pred = cv2.perspectiveTransform(seeds[lost, None], H)[:, 0]
                    possible = inside(visible, pred)
                    ids = lost[possible]
                    if len(ids):
                        retry, good = measure(initial, image, seeds[ids], pred[possible], visible, 2, 19)
                        good &= np.linalg.norm(retry-pred[possible], axis=1) < 18
                        current[ids[good]] = retry[good]
            active = np.flatnonzero(np.isfinite(current[:, 0]))
            prev, p = image, current[active]
            count += 1
            if progress:
                progress(count, end-start)
    return points.astype(np.float64)
