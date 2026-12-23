"""Short-shot structure from motion. Image observations are centered native pixels.

The reference camera is identity. Each structure point is a reference ray
divided by an inverse depth. Only relative scale is observable from one video.
"""
import cv2
import numpy as np

from contract import require


def length(v):
    return np.linalg.norm(v, axis=-1)


def ray(x, f):
    return np.column_stack((x/f, np.ones(len(x))))


def focal_pair(F, scale, fixed=None):
    """Two-view self-calibration with known center, zero skew and square pixels."""
    if fixed:
        return fixed, fixed
    # Essential matrices have two equal nonzero singular values. A small
    # prior favors similar focal lengths in a nearly singular configuration.
    center = np.log([scale*.75, scale*.75])
    for radius in (1.2, .18, .03):
        u, v = np.meshgrid(*[np.linspace(z-radius, z+radius, 17) for z in center])
        grid = np.column_stack((u.ravel(), v.ravel()))
        grid = np.clip(grid, np.log(.17*scale), np.log(3.*scale))
        f, g = np.exp(grid).T
        E = np.tile(F, (len(f), 1, 1))
        E[:, :, :2] *= f[:, None, None]
        E[:, :2] *= g[:, None, None]
        values = np.linalg.svd(E, compute_uv=False)
        err = 1.-values[:, 1]/values[:, 0]
        center = grid[np.argmin(err**2 + .001*np.log(f/g)**2 + 1e-6*np.log(f/scale)**2)]
    return tuple(np.exp(center))


def pairs(images, ref, scale, fixed, tolerance):
    base = images[ref]
    count = len(images)
    options = []
    for i in np.unique(np.linspace(0, count-1, min(count, 24)).round().astype(int)):
        if i == ref:
            continue
        keep = np.flatnonzero(np.isfinite(images[i, :, 0]))
        if len(keep) < 24:
            continue
        a, b = base[keep], images[i, keep]
        _, planar = cv2.findHomography(a, b, cv2.USAC_MAGSAC, tolerance*1.5)
        if planar is None or planar.mean() > .86:
            continue
        F, valid = cv2.findFundamentalMat(a, b, cv2.USAC_MAGSAC, tolerance, .999, 2500)
        if F is None or valid.sum() < max(24, .45*len(a)):
            continue
        f, g = focal_pair(F, scale, fixed)
        E = np.diag([g, g, 1.]) @ F @ np.diag([f, f, 1.])
        use = valid.ravel().astype(bool)
        first, last = a[use]/f, b[use]/g
        positive, R, t, ok = cv2.recoverPose(E, first, last)
        if positive < max(20, .48*len(first)):
            continue
        t = t.ravel()
        use_ids = keep[use][ok.ravel() > 0]
        r = ray(base[use_ids], f) @ R.T
        after = ray(images[i, use_ids], g)
        angle = np.arccos(np.clip((r*after).sum(axis=1)/length(r)/length(after), -1, 1))
        parallax = np.median(angle)
        if parallax < np.deg2rad(.85):
            continue
        spread = np.sqrt(np.prod(np.std(base[use_ids], axis=0)))/scale
        score = min(.15, parallax)*np.sqrt(positive)*min(.23, spread)*(1.-planar.mean())
        options.append((score, int(i), f, g, R, t, use_ids))
    return sorted(options, key=lambda v: -v[0])


def triangulate(views, rays, images):
    """A depth from each two-view pair, then an inlier consensus over other views."""
    values, weights = [], []
    for i, (R, t, f) in views.items():
        a = rays @ R.T
        b = images[i]/f
        c = t[:2] - b*t[2]
        den = (c*c).sum(axis=1)
        d = ((b*a[:, 2:] - a[:, :2])*c).sum(axis=1)/np.maximum(den, 1e-12)
        depth = a[:, 2]+t[2]*d
        ok = (d > 0) & (depth > .03)
        pixel = (a[:, :2]+t[:2]*d[:, None])*f/np.maximum(depth[:, None], .03)
        err = length(pixel-images[i])
        strength = np.sqrt(den)*d/np.maximum(depth, .03)
        good = ok & (err < 5.) & (strength > .006)
        values.append(np.where(good, d, np.inf))
        weights.append(np.where(good, np.minimum(strength, .25)/(1+(err/1.8)**2), 0.))
    rows = np.argsort(values, axis=0)
    sorted_weights = np.take_along_axis(np.array(weights), rows, axis=0)
    half = sorted_weights.sum(axis=0)*.5
    idx = np.argmax(sorted_weights.cumsum(axis=0) >= half, axis=0)
    col = np.arange(len(rays))
    depth = np.array(values)[rows[idx, col], col]
    depth[~np.isfinite(depth)] = 0.
    return depth


def predict(view, rays, depth):
    R, t, f = view
    xyz = rays @ R.T + depth[:, None]*t
    return xyz[:, :2]*f/np.maximum(xyz[:, 2:], .03), xyz[:, 2]


def pose_initial(x, rays, depth, f, fixed, tolerance):
    known = (depth > 0) & np.isfinite(x[:, 0])
    if known.sum() < 10:
        return None
    a, b = rays[known]/depth[known, None], x[known]
    best, score = None, 0.
    for k in ((1.,) if fixed else (1., .93, 1.075, .84, 1.19, .7, 1.43)):
        K = np.diag([f*k, f*k, 1.])
        ok, rot, t, good = cv2.solvePnPRansac(a, b, K, None, iterationsCount=160,
                                            reprojectionError=4.*tolerance, confidence=.999,
                                            flags=cv2.SOLVEPNP_EPNP)
        if not ok or good is None or len(good) < 7:
            continue
        R = cv2.Rodrigues(rot)[0]
        v = R, t.ravel(), f*k
        pred, z = predict(v, rays[known], depth[known])
        weight = ((z>.03)/(1+(length(pred-b)/(2*tolerance))**2)).sum()
        if weight > score:
            best, score = v, weight
        if weight > .83*len(a):
            break
    return best

def jacobian(view, rays, depth, fixed):
    """Derivatives w.r.t. rotation, translation, log focal, log inverse depth and log reference focal."""
    R, t, f = view
    a = rays @ R.T
    pred, z = predict(view, rays, depth)
    x, y = (pred/f).T
    du = np.column_stack((np.ones(len(x)), np.zeros(len(x)), -x))
    dv = np.column_stack((np.zeros(len(x)), np.ones(len(x)), -y))
    dp = np.stack((du, dv), axis=1)*(f/np.maximum(.03, z))[:, None, None]
    J = np.concatenate((np.cross(a[:, None, :], dp), dp*depth[:, None, None]), axis=2)
    if not fixed:
        J = np.concatenate((J, pred[:, :, None]), axis=2)
    return pred, z, J, J[:, :, 3:6]@t, (dp*(R[:, 2]-a)[:, None]).sum(axis=2)


def step(view, inc, fixed):
    R, t, f = view
    return (cv2.Rodrigues(inc[:3])[0] @ R, t+inc[3:6],
            f if fixed else f*np.exp(np.clip(inc[-1], -.16, .16)))


def polish(view, rays, depth, x, fixed, tol, iterations=12):
    ok = (depth > 0) & np.isfinite(x[:, 0])
    if ok.sum() < 7:
        return None
    p, d, target = rays[ok], depth[ok], x[ok]
    for it in range(iterations):
        uv, z, J, _, _ = jacobian(view, p, d, fixed)
        residual = target-uv
        width = tol*max(1., 6.-it)
        w = np.repeat((z>.03)/(1+(length(residual)/width)**2), 2)
        M = J.reshape(len(w), -1)
        A = (M.T*w)@M
        if w.sum() < 8:
            return None
        try:
            inc = np.linalg.solve(A+np.diag(1.e-6*np.diag(A)+1.e-6), (M.T*w)@residual.ravel())
        except np.linalg.LinAlgError:
            return None
        if not np.isfinite(inc).all() or length(inc[:3]) > .65:
            return None
        view = step(view, inc, fixed)
        if length(inc)<1e-6 and it>=6:
            break
    return view


def bundle(views, images, ref, f0, depth, fixed, tol, steps=12):
    """Robust block Gauss-Newton with scalar Schur elimination of all inverse depths."""
    fields = 6 if fixed else 7
    ids = list(views)
    size = fields*len(ids)+int(not fixed)
    origin = f0
    observations = {i: np.flatnonzero((depth>0) & np.isfinite(images[i, :, 0])) for i in ids}
    # The absolute distance is arbitrary. Normalize the gauge after every step.
    for iteration in range(steps):
        rays = ray(images[ref], f0)
        width = tol*max(1., 4.-iteration*.6)
        A, b = np.zeros((size, size)), np.zeros(size)
        V, u = np.zeros(len(depth)), np.zeros(len(depth))
        W = np.zeros((size, len(depth)))
        for j, i in enumerate(ids):
            index = observations[i]
            cam = np.arange(j*fields, (j+1)*fields)
            pred, z, J, jd, jf = jacobian(views[i], rays[index], depth[index], fixed)
            if not fixed:
                J = np.concatenate((J, jf[:, :, None]), axis=2)
                cam = np.append(cam, size-1)
            residual = images[i, index]-pred
            w = (z>.03)/(1+(length(residual)/width)**2)
            m = J.reshape(-1, len(cam))
            mtw = m.T*np.repeat(w, 2)
            A[np.ix_(cam,cam)] += mtw@m
            b[cam] += mtw@residual.ravel()
            W[np.ix_(cam,index)] += (mtw*jd.ravel()).reshape(len(cam), -1, 2).sum(axis=2)
            V[index] += w*(jd**2).sum(axis=1)
            u[index] += w*(jd*residual).sum(axis=1)
        if not fixed:
            # Very weak prior only resolves near-null directions in auto lens mode.
            prior = (tol/.32)**2
            A[-1, -1] += prior
            b[-1] += prior*np.log(origin/f0)
        damping = .0002 if iteration < 3 else 1.e-7
        inv = 1./(V*(1+damping)+1.e-5)
        S = A+np.diag(damping*np.diag(A)+1.e-5)-(W*inv)@W.T
        delta = np.linalg.solve(S, b-W@(inv*u))
        require(np.isfinite(delta).all(), '相机参数退化')
        update = (u-W.T@delta)*inv
        depth = depth*np.exp(np.clip(update, -.35, .35))
        scale = np.median(depth[depth>0])
        depth /= scale
        for j,i in enumerate(ids):
            R,t,f = step(views[i], delta[j*fields:(j+1)*fields], fixed)
            views[i] = R, t*scale, f
        if not fixed:
            f0 *= np.exp(np.clip(delta[-1], -.1, .1))
    return f0, depth


def support(view, rays, d, x, tol):
    uv, z = predict(view, rays, d)
    use = np.isfinite(x[:, 0]) & (d>0)
    err = length(uv-x)
    valid = use & (z>.03) & (err<tol*2.5)
    return valid, err, int(use.sum())


def fit_view(rays, depth, x, f0, fixed, tol, hints=()):
    best = None
    def assess(v):
        nonlocal best
        if v is None:
            return
        v = polish(v, rays, depth, x, fixed, tol)
        if v is None or not .4*f0 < v[2] < 2.5*f0:
            return
        ok, e, total = support(v,rays,depth,x,tol)
        quality = (1./(1.+(e[ok]/tol)**2)).sum()
        if ok.sum() >= 9 and (best is None or quality>best[0]):
            best = quality, v, total
    for v in hints:
        assess(v)
        if best and best[0] > .52*best[2]:
            break
    if not best or best[0] < .4*best[2]:
        assess(pose_initial(x,rays,depth,f0,fixed,tol))
    return best[1] if best else None

def reconstruct(images, ref, size, fixed=None, progress=None):
    """Input in native coordinates. Fixed focal length, if provided, is in pixels."""
    w,h = size
    scale = max(size)
    tol = max(.85, scale/1300)
    movement = np.nanpercentile(length(images-images[ref]), 90, axis=0)
    keep = movement > max(1.5, .001*scale)
    x = images[:,keep] - np.array([w,h])*.5
    choices = pairs(x,ref,scale,fixed,tol)
    require(choices, '缺少可靠视差，无法确定悬空深度。请换有侧移的片段，或使用平面跟踪')
    for _, anchor, f0, g, R, t, ix in choices:
        views = {anchor: (R,t,g)}
        d = triangulate(views, ray(x[ref],f0), x)
        d[np.setdiff1d(np.arange(len(d)),ix)] = 0.
        if (d>0).sum() >= max(20, .6*len(ix)):
            break
    else:
        raise ValueError('有效三维点不足，请换参考帧')
    f0,d = bundle(views, x, ref, f0, d, fixed, tol, 8)
    keys = sorted(set(np.linspace(0,len(images)-1,min(16,len(images))).round().astype(int))-{ref,anchor},
                  key=lambda i: abs(i-anchor))
    for cycle in range(2):
        rays = ray(x[ref], f0)
        for i in keys:
            candidate = fit_view(rays,d,x[i],f0,fixed,tol, [views[i]] if i in views else [])
            if candidate:
                views[i] = candidate
        require(len(views)>=min(3,len(x)-1), '不足以复核相机位姿，请更换参考帧或缩短镜头')
        d = triangulate(views, rays, x)
        f0,d = bundle(views,x,ref,f0,d,fixed,tol,20)
        if progress:
            progress(len(views),len(images))
    rays = ray(x[ref], f0)
    counts = np.array([support(v,rays,d,x[i],tol)[0] for i,v in views.items()]).sum(axis=0)
    d[counts<max(2, len(views)//5)] = 0.
    require(np.count_nonzero(d)>=20,'缺少可重复观测的三维点')
    views[ref] = (np.eye(3),np.zeros(3),f0)
    for i in sorted(range(len(images)),key=lambda i:abs(i-ref)):
        if i==ref:
            continue
        hints=[views[j] for j in sorted(views,key=lambda j:abs(j-i))[:2]]
        candidate = fit_view(rays,d,x[i],f0,fixed,tol,hints)
        require(candidate is not None, f'相机第 {i+1} 帧失去参照，请分段处理')
        views[i]=candidate
        if progress:
            progress(len(views),len(images))
    return views, rays, d, x

def rotation_views(images, ref, size, focal, tol):
    """Explicit orientation-only path. Reject translation or zoom that it cannot explain."""
    require(focal is not None, '仅转动模式需要已知水平视场角')
    x = images-np.asarray(size)*.5
    rays = ray(x[ref], focal)
    views = {}
    for i, target in enumerate(x):
        if i == ref:
            views[i] = np.eye(3), np.zeros(3), focal
            continue
        idx = np.isfinite(target[:, 0])
        require(idx.sum() >= 16, '转镜可见背景太少')
        H, ok = cv2.findHomography(x[ref,idx], target[idx], cv2.USAC_MAGSAC, tol*2.5)
        require(H is not None and ok.sum() >= max(14,.5*idx.sum()), '无法用单一转动解释镜头')
        keep = ok.ravel()>0
        a = rays[idx][keep]
        b = ray(target[idx][keep],focal)
        v = b/length(b)[:,None]
        u = a/length(a)[:,None]
        # Do not project a motion that also contains translation into a fake depth.
        weights = np.ones(len(v))
        for _ in range(5):
            left, _, right = np.linalg.svd((v.T*weights)@u)
            R = left@np.diag([1.,1.,np.linalg.det(left@right)])@right
            weights = 1./(1+(length(u@R.T-v)*focal/tol)**2)
        views[i] = R,np.zeros(3),focal
    return views, rays, np.ones(len(rays)), x


def solve_camera(images, source, reference, fov=None, rotation_only=False, progress=None):
    """Create a portable camera without embedding image data or masks."""
    size = source['width'], source['height']
    count = source['end']-source['start']
    ref = reference-source['start']
    require(images.ndim == 3 and images.shape[0] == count and images.shape[2] == 2
            and 0<=ref<count and np.isfinite(images[ref]).all()
            and images.shape[1]>=24, '缺少有效的相机跟踪点')
    require(count >= (2 if rotation_only else 4), '片段过短，无法复核相机')
    require(fov is None or type(fov) in (float,int) and 12.<=fov<=155., '水平视场角需在 12° 到 155° 之间')
    require(type(rotation_only) is bool, '请指定相机运动类型')
    focal = None if fov is None else size[0]/(2*np.tan(np.deg2rad(fov)*.5))
    tol = max(.85,max(size)/1300)
    if rotation_only:
        views, rays, d, x = rotation_views(images,ref,size,focal,tol)
    else:
        views, rays, d, x = reconstruct(images,ref,size,focal,progress)
    # Median accepted scene depth = 1. No physical unit is inferred.
    factor = float(np.median(d[d>0]))
    d = d/factor
    result, repeat = [], np.zeros(len(d),int)
    for i in range(count):
        R,t,f = views[i]
        t = t*factor
        ok, err, total = support((R,t,f),rays,d,x[i],tol)
        valid = int(ok.sum())
        n = source['start']+i
        require(valid>=max(12,(.62 if rotation_only else .39)*total)
                and .045*size[0]<=f<=10*size[0], f'源帧 {n} 无法可靠解算相机，请分段或换参考帧')
        spread = np.linalg.svd(x[i,ok]-np.mean(x[i,ok],axis=0), compute_uv=False)
        require(spread[-1] > min(size)*.022*np.sqrt(valid), f'源帧 {n} 的参照过于集中')
        median = float(np.median(err[ok]))
        confidence = min(1., valid/36., (valid/total)/.75, tol*1.15/max(.001,median))
        result.append(dict(frame=n, r=R.ravel().tolist(), t=t.tolist(), f=float(f),
                           points=valid, error=round(median,4), confidence=round(confidence,4)))
        repeat += ok
    samples = []
    if not rotation_only:
        # Keep reliable reference depths for the eyedropper. No color or image semantics.
        keep = np.flatnonzero((d>.02)&(d<20)&(repeat >= max(3,count*.35)))
        require(len(keep)>=12, '没有足够的稳定背景深度参照')
        samples = np.column_stack((x[ref, keep]+np.array(size)*.5, 1/d[keep])).round(7).tolist()
    return dict(version='rift.camera/1', source=source, reference=reference, lens='fixed' if focal else 'auto',
                model='rotation' if rotation_only else 'perspective', frames=result, samples=samples)
