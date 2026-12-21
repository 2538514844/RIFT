"""Snap a misplaced hard edge to the source, without global color keying.

The samples are ordered from background to foreground. Only the connected
interval between the old and new crossing can change. Two independent axes
and a short run of neighbouring scan lines supply evidence for corners.
The original alpha remains authoritative for unresolved colors and strands.
"""
import cv2
import numpy as np


def magnitude(v):
    return np.sqrt(np.einsum('...i,...i->...', v, v))


def _scan(image, labels, selected, axis, step, radius, force):
    """Propose a local step only when both sides support the same crossing."""
    if axis:
        image, labels, selected = image.transpose(1, 0, 2), labels.transpose(1, 0, 2), selected.T
    h, w = selected.shape
    if w < 8:
        return
    y, x = np.where(selected[:, 1:] & ~selected[:, :-1] if step == 1
                    else selected[:, :-1] & ~selected[:, 1:])
    x += int(step == 1)
    # Keep temporary arrays bounded even for fine foliage at 4K.
    probes = np.arange(-radius-4, radius+4)
    center = radius+4
    offsets = np.arange(-radius, radius+1)
    p = offsets+center
    for start in range(0, len(x), 6144):
        rows = y[start:start+6144]
        cols = x[start:start+6144, None]+step*probes
        ok = (cols >= 0) & (cols < w)
        cols = cols.clip(0, w-1)
        idx = np.arange(len(rows))
        rgb = image[rows[:, None], cols].astype(np.float32)
        lab = labels[rows[:, None], cols].astype(np.float32)
        # Compare actual neighbors in perceptual color space. Include some
        # sensor RGB to distinguish changes near black and near gamut limits.
        features = np.concatenate((lab, rgb*.43), axis=2)
        visible = selected[rows[:, None], cols]
        delta = magnitude(np.diff(features, axis=1))
        peaks = delta[:, p-1]
        span = magnitude(features[:, p+1]-features[:, p-2])
        energy = .72*peaks+.28*np.minimum(span, 1.65*peaks)
        distance = np.abs(offsets)
        # A nearby background texture can form a stronger step than the
        # silhouette. A candidate has to explain the foreground farther
        # in, particularly when adding an otherwise invisible strip.
        fg_anchor = np.median(features[:, center+radius:center+radius+3], axis=1)
        bg_anchor = np.median(features[:, :3], axis=1)
        fd = magnitude(features[:,p]-fg_anchor[:,None])
        bd = magnitude(features[:,p-1]-bg_anchor[:,None])
        width = np.maximum(20., span)
        support = np.exp(-np.minimum(4., (fd/(.42*width))**2))
        outer = np.exp(-np.minimum(4., (bd/(.42*width))**2))
        score = energy/(1+.074*distance)*(.28+.61*support+.11*outer)
        # No jumping across a hole, a second object or a narrow stroke.
        left = np.maximum.accumulate(np.where(visible & (probes < 0), probes, -100), axis=1)[:, center-1]
        right = np.min(np.where(~visible & (probes >= 0), probes, 100), axis=1)
        allowed = ((offsets > left[:, None]+2) & (offsets < right[:, None]-2) &
                   ok[:, p+2] & ok[:, p-3])
        allowed &= (offsets >= 0) | (fd < np.maximum(25., .32*width))
        # Reject the *candidate* that crosses another edge. Discarding an
        # entire ray when the strongest peak was behind an outline would
        # also discard its correct, nearer boundary.
        between_peaks = np.zeros_like(peaks)
        between_peaks[:,radius+1:] = np.maximum.accumulate(peaks[:,radius:-1], axis=1)
        between_peaks[:,:radius] = np.maximum.accumulate(peaks[:,1:radius+1][:,::-1], axis=1)[:,::-1]
        allowed &= between_peaks < .36*peaks+6.
        score[~allowed] = 0
        j = score.argmax(axis=1)
        k = p[j]
        shift = offsets[j]
        peak = peaks[idx, j]
        fg = np.median(features[idx[:, None], k[:, None]+[0, 1, 2]], axis=1)
        bg = np.median(features[idx[:, None], k[:, None]-[1, 2, 3]], axis=1)
        df = magnitude(features-fg[:, None])
        db = magnitude(features-bg[:, None])
        contrast = magnitude(fg-bg)
        noise = np.maximum(np.minimum(db[idx,k-2], db[idx,k-3]),
                           np.minimum(df[idx,k+1], df[idx,k+2]))
        limit = np.minimum(36., 8.+.135*contrast+.85*noise)
        old = peaks[:,radius]
        strong = (peak > (17. if force else 23.)) & (peak > .50*contrast) & (contrast > 20)
        strong &= (df[idx,k] < limit) & (db[idx,k-1] < limit)
        # Ask if the misplaced strip is connected to its sample along the
        # ray. A second edge, even of identical color, is not background.
        between = ((probes >= np.minimum(shift, 0)[:,None]) &
                   (probes < np.maximum(shift, 0)[:,None]))
        inward = shift > 0
        adding = shift < 0
        dist = np.where(inward[:,None], db, df)
        other = np.where(inward[:,None], df, db)
        clean = (dist < limit[:,None]) & (dist*1.7+6 < other)
        continuous = (~between | clean).all(axis=1)
        # Old foreground/background sample right across the old contour.
        witness = np.where(inward, center-1, center)
        linked = (dist[idx,witness] < limit*1.25) & (dist[idx,witness]*1.55+5 < other[idx,witness])
        separation = np.maximum(1., peak)
        certain = (continuous & linked & (old < .30*peak+4.) &
                   (noise < .23*peak+5.) & (peak > .64*contrast))
        candidate = strong & ((shift == 0) | (certain & (np.abs(shift) <= radius)))
        # Require a parallel edge in neighboring scanlines (also diagonals).
        # The same support is used for static and time-aligned shots.
        q = cols[idx,k]
        counts = np.zeros(len(rows), np.uint8)
        direction = features[idx,k]-features[idx,k-1]
        for tangent in (-2, -1, 1, 2):
            rr = (rows+tangent).clip(0, h-1)
            match = np.zeros(len(rows), bool)
            for dx in range(-abs(tangent), abs(tangent)+1):
                cc = (q+dx).clip(1, w-2)
                d = labels[rr,cc].astype(np.float32)-labels[rr,cc-step]
                # Signed dot product rejects two close opposing contours.
                match |= (np.einsum('ij,ij->i', direction[:,:3], d) >
                          .24*separation*np.maximum(12.,magnitude(d))) & (magnitude(d) > .35*peak)
            counts += match & (rr != rows)
        candidate &= (counts >= (2 if force else 3)) | ((shift == 0) & (counts >= 1))
        # A long extrapolation needs a coherent plateau on both sides.
        candidate &= (~adding | (shift >= -3) | ((counts == 4) & (noise < 10)))
        if not candidate.any():
            continue
        robust = certain & (counts >= 3) & (peak > 37) & (old < .19*peak+4) & (noise < 15)
        valid = between | (probes == shift[:,None]-1) | (probes == shift[:,None])
        v, u = np.where(candidate[:,None] & valid)
        a, b = rows[v], cols[v,u]
        target = probes[u] >= shift[v]
        # Crossing-adjacent samples themselves must be endpoints. Mixed
        # pixels continue to use continuous matting, never a hard threshold.
        exact = np.where(target, df[v,u], db[v,u]) < (.105*contrast[v]+6.)
        yield ((b,a) if axis else (a,b)), target, exact, robust[v], shift[v]


def color_snap(image, alpha, signed, lock, temporal, edit=None):
    """Produce sparse, locally accepted hard constraints and diagnostics."""
    selected = alpha >= 128
    report = {}
    keep = np.zeros_like(selected)
    remove = np.zeros_like(selected)
    certain = np.zeros_like(selected)
    if np.count_nonzero(selected) < 48 or min(selected.shape) < 8:
        return keep, remove, report
    labels = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    radius = 9 if edit is not None else 6
    for axis in (0,1):
        for step in (1,-1):
            for loc, take, endpoint, robust, shift in _scan(
                    image, labels, selected, axis, step, radius, edit is not None):
                y,x = loc
                good = endpoint & (take | ~lock[loc])
                # Do not let a crossing on the far side of the object
                # reconstruct unrelated pixels across a concave corner.
                good &= np.abs(signed[loc]) <= np.maximum(1.1, np.abs(shift)+.05)
                # At convex corners a ray can cross only background while
                # the perpendicular rays are correctly retracting it.
                u, v = (0,step) if not axis else (step,0)
                reach = radius+1+np.maximum(0,-shift)
                interior = signed[(y+reach*u).clip(0, signed.shape[0]-1),
                                  (x+reach*v).clip(0, signed.shape[1]-1)]
                good &= ~((shift < 0) & take & (interior < 2.8))
                np.logical_or.at(keep, loc, good & take)
                np.logical_or.at(remove, loc, good & ~take)
                np.logical_or.at(certain, loc, good & robust)
    thin = selected & (cv2.dilate(signed, np.ones((5,5), np.uint8)) < 2.9)
    sample, stable = sampled_background(image, labels, alpha, signed, lock, thin, temporal,
                                        edit is not None)
    report['colorSamples'] = int(np.count_nonzero(sample & selected))
    keep &= ~(sample & stable & ~certain)
    remove |= sample
    certain |= stable & sample
    conflict = keep & remove
    if edit is not None:
        conflict |= ~edit
    # A thin part that joins the main silhouette must not be erased, even
    # if its texture coincides with the color on the opposite side.
    remove &= ~(thin | lock)
    keep &= ~(lock & (alpha < 128))
    if temporal is not None:
        # Distinguish an independently observed step from disagreement
        # between two warped predictions. Do not copy raw contours forward.
        views = temporal.weight if temporal.support is None else temporal.support
        crossing = (views > .32) & (temporal.weight < .10)
        disputed = (temporal.weight > .48) & ((keep & (temporal.alpha < 58)) |
                                               (remove & (temporal.alpha > 197)))
        rollback = (disputed | crossing) & ~certain
        report['keyRollback'] = int(np.count_nonzero(rollback & (keep | remove)))
        conflict |= rollback
    keep &= ~conflict
    remove &= ~conflict
    # Close short gaps between parallel votes by geodesic reconstruction.
    # A same-colored patch behind a line has no such path. Bound the depth
    # to the observed edge band and stop at locks, cutouts and real steps.
    seeds = remove & certain & selected
    if seeds.any():
        band = (selected & ~thin & ~keep & ~lock & ~conflict & ~remove &
                (signed <= radius) & (alpha > 0))
        frontier = seeds
        x1 = labels[:,1:].astype(np.int16)-labels[:,:-1]
        y1 = labels[1:].astype(np.int16)-labels[:-1]
        across = np.max(np.abs(x1),axis=2) <= 9
        down = np.max(np.abs(y1),axis=2) <= 9
        for _ in range(2):
            step_mask = np.zeros_like(selected)
            step_mask[:,1:] |= frontier[:,:-1] & across
            step_mask[:,:-1] |= frontier[:,1:] & across
            step_mask[1:] |= frontier[:-1] & down
            step_mask[:-1] |= frontier[1:] & down
            frontier = step_mask & band
            band &= ~frontier
            remove |= frontier
    _disconnected(labels, alpha, keep, remove, lock, edit)
    report['backgroundKey'] = int(np.count_nonzero(remove & selected))
    report['foregroundSnap'] = int(np.count_nonzero(keep & ~selected))
    report['hardRebuild'] = int(np.count_nonzero((keep & (alpha != 255)) | (remove & (alpha != 0))))
    return keep, remove, report


def _barriers(labels, image, target):
    """Minimum barrier paths to local foreground and background samples.

    A short path may follow changes in a gradient. A thin high-contrast
    line blocks it even if the same material reappears beyond that line.
    All arrays here are clipped to a compact band of pixel coordinates.
    """
    y,x = np.where(target)
    h,w = target.shape
    if not len(x):
        return
    local = labels[y,x].astype(np.float32)
    rgb = image[y,x].astype(np.float32)
    for dx,dy in ((0,-1), (0,1), (1,0), (-1,0)):
        v,u = (y+dy).clip(0,h-1), (x+dx).clip(0,w-1)
        slope = magnitude(local-labels[v,u])+.16*magnitude(rgb-image[v,u])
        yield (v,u), slope


def sampled_background(image, labels, alpha, signed, lock, thin, temporal, force):
    """A local multi-sample background eraser with an independent FG veto."""
    # The outside sample need not be fully transparent: a soft SAM boundary
    # can occupy every visible sample of a narrow color band.
    radius = 8 if force else 6
    zone = (signed >= -1.5) & (signed <= radius+2) & ~lock
    # Protect fine structures from erosion separately. An isolated
    # one-pixel error must not act as a certain foreground color sample.
    fg = ((signed > radius+1) & (alpha > 222)) | (lock & (alpha > 220))
    bg = (signed < 0) & (alpha < 110) & ~lock
    if not (zone.any() and bg.any() and fg.any()):
        return np.zeros_like(lock), np.zeros_like(lock)
    y,x = np.where(zone)
    pos = y,x
    neighbors = list(_barriers(labels, image, zone))
    src = np.full(alpha.shape, 1024., np.float32)
    dst = src.copy()
    src[bg] = 0
    dst[fg] = 0
    # Each step costs a small distance penalty as well as an edge barrier.
    # Both maps read the previous iteration before committing any changes.
    for _ in range(radius+3):
        b, f = src[pos], dst[pos]
        for q, slope in neighbors:
            np.minimum(b, np.maximum(src[q], slope)+1.2, out=b)
            np.minimum(f, np.maximum(dst[q], slope)+1.2, out=f)
        src[pos], dst[pos] = b, f
    # Require actual observations on both sides. A path reaching no core
    # cannot decide ownership. Do not select along a low-contrast plateau.
    visible = (alpha > 0) & (signed <= radius) & zone & ~thin & (dst < 1000)
    free = visible & (src < (26 if force else 21)) & (dst > 2.45*src+14)
    # A barrier must correspond to a locally observable coherent edge,
    # not just to an internal foreground texture far from the border.
    steps = np.zeros_like(src)
    steps[pos] = np.maximum.reduce([d for _, d in neighbors])
    boundary = ((steps > 34) & (dst > 33) & free & (signed > 0))
    support = cv2.boxFilter(boundary.astype(np.float32), -1, (5,5), normalize=False)
    stable = free & (src < 16) & (dst > 3*src+23)
    seen = boundary & (support >= (2 if force else 4))
    if not seen.any():
        return np.zeros_like(lock), stable
    # Follow the exterior component only, never jump a disconnected gap
    # to the next same-colored patch.
    _, ids = cv2.connectedComponents(free.view(np.uint8), connectivity=4)
    links = np.zeros(int(ids.max())+1, bool)
    links[ids[seen]] = True
    eligible = free & links[ids] & (cv2.dilate(seen.view(np.uint8), np.ones((13,13),np.uint8)) > 0)
    if temporal is not None:
        reliable = temporal.weight > .52
        rejected = (reliable & (temporal.alpha > 180)) | ((temporal.support > .4) &
                   (temporal.weight < .07) if temporal.support is not None else False)
        eligible &= ~rejected | stable
    return eligible, stable



def _disconnected(labels, alpha, keep, remove, guard, edit):
    """Review only components split by this edit, with actual color evidence."""
    active = (alpha >= 80) | keep
    rest = active & ~remove
    n, ids, stats, _ = cv2.connectedComponentsWithStats(rest.view(np.uint8))
    if n < 3 or not remove.any():
        return
    small = np.flatnonzero((stats[:,4] <= 64) & (stats[:,4] > 0))
    touched = cv2.dilate(remove.view(np.uint8), np.ones((3,3),np.uint8)) > 0
    for i in np.intersect1d(small, np.unique(ids[touched])):
        if not i:
            continue
        x,y,w,h,size = map(int, stats[i])
        if max(w,h) > 13:
            continue
        sl = np.s_[max(y-3,0):y+h+3,max(x-3,0):x+w+3]
        part = ids[sl] == i
        if guard[sl][part].any() or (edit is not None and not edit[sl][part].all()):
            continue
        ring = cv2.dilate(part.view(np.uint8), np.ones((5,5),np.uint8)).view(bool) & remove[sl]
        if np.count_nonzero(ring) < max(3,size//2):
            continue
        fg = labels[sl][part].astype(np.float32)
        bg = labels[sl][ring].astype(np.float32)
        matches = magnitude(fg[:,None]-bg[None,:]).min(axis=1)
        if np.quantile(matches,.85) < 14:
            remove[sl][part] = True
            keep[sl][part] = False


def purify(image, alpha, signed, locked, edit, temporal, original):
    """Estimate foreground RGB at fractional coverage, without altering alpha.

    Compare four opposing pairs across each transition. Use a candidate only
    if it can recompose the actual source with lower error than its original
    contaminated color. A separate local correction handles chroma subsampling
    on a hard luma step. Never extrapolate an arbitrary global matte color.
    """
    mixed = (alpha > 23) & (alpha < 253)
    crisp = (((alpha >= 253) | ((original >= 253) & (alpha >= 138))) &
             (cv2.erode(alpha,np.ones((3,3),np.uint8)) < 22))
    zone = (mixed | crisp) & ~locked & ((np.abs(signed) < 3.4) | crisp)
    if edit is not None:
        zone &= edit
    y,x = np.where(zone)
    if not len(x):
        return None
    h,w = alpha.shape
    raw = image[y,x].astype(np.float32)
    a = alpha[y,x,None].astype(np.float32)/255
    best = np.zeros(len(x),np.float32)
    result = np.zeros_like(raw)
    opaque = np.zeros(len(x),bool)
    for dx,dy in ((1,0), (0,1), (1,1), (1,-1)):
        sy = (y[:,None]+dy*np.arange(-5,6)).clip(0,h-1)
        sx = (x[:,None]+dx*np.arange(-5,6)).clip(0,w-1)
        coverage = alpha[sy,sx]
        # Orient each sample toward its opaque side.
        sign = np.where(coverage[:,-2] >= coverage[:,1], 1, -1)
        path = 5+sign[:,None]*np.arange(-5,6)
        order = np.arange(len(y))[:,None],path
        c = coverage[order]
        valid = (c[:,1]<12) & (c[:,9]>243) & (c[:,2]<35) & (c[:,8]>220)
        if not valid.any():
            continue
        colors = image[sy[order],sx[order]].astype(np.float32)
        bg = np.median(colors[:,1:4],axis=1)
        fg = np.median(colors[:,7:10],axis=1)
        span = fg-bg
        length = magnitude(span)
        noise = magnitude(colors[:,7]-colors[:,9])+magnitude(colors[:,1]-colors[:,3])
        estimate = np.sum((raw-bg)*span,axis=1)/np.maximum(1.,length**2)
        mix = magnitude(raw-bg-estimate[:,None]*span)
        # Reject internal line art, alternating colors and a foreground
        # sample on another object along the same ray.
        valid &= (length > 32) & (noise < 16+.22*length) & (mix < 5+.07*length)
        error = abs(estimate-a[:,0])
        valid &= (estimate > .025) & (estimate < .98) & (error < .19)
        valid &= (np.diff(c[:,2:9].astype(np.int16),axis=1) >= -35).all(axis=1)
        conf = length/(length+noise+3*mix+90*error+4)
        weight = np.clip((conf-.42)*2.1,0.,1.)
        # Regularized inverse of C = A F + (1-A) B. At low coverage the
        # clean interior sample carries more weight than the inverse.
        inv = (raw-(1-a)*bg)/np.maximum(a,.1)
        corrected = fg+np.clip((inv-fg)*a,-12,12)
        proposed = raw+np.clip((corrected-raw)*weight[:,None],-124,124)
        gain = magnitude(raw-(a*raw+(1-a)*bg))-magnitude(raw-(a*proposed+(1-a)*bg))
        good = valid & (gain > 1.5) & (conf > best) & ~opaque
        best[good] = conf[good]
        result[good] = proposed[good]-raw[good]
        # A subsampled chroma plane can straddle a perfectly hard luma
        # edge. Recover only the spill component, preserving luminance.
        luma = np.float32([.114,.587,.299])
        dot = lambda v: np.einsum('ij,j->i',v,luma)
        ydiff = dot(raw-fg)
        chroma = span-dot(span)[:,None]
        error_color = raw-fg-ydiff[:,None]
        contamination = -np.sum(error_color*chroma,axis=1)/np.maximum(1.,magnitude(chroma)**2)
        residual = magnitude(error_color+contamination[:,None]*chroma)
        fix = (crisp[y,x] & (c[:,4] < 23) & (c[:,6] > 232) & (noise < 20) &
               (np.abs(ydiff) < 7.) & (magnitude(chroma) > 46) & (np.abs(dot(span)) > 22) &
               (residual < 7.) & (contamination > .09) & (contamination < .53))
        confidence = .95-residual/60.-noise/145.
        fix &= ~opaque | (confidence > best)
        best[fix] = confidence[fix]
        opaque |= fix
        result[fix] = np.clip(-error_color[fix]*.93,-88.,88.)
    if temporal is not None:
        # Keep a clean transient occluding edge in its original color.
        crossing = (temporal.weight[y,x] < .1)
        if temporal.support is not None:
            crossing &= temporal.support[y,x] > .4
        reject = crossing & (best < .8)
        result[reject] = 0
        opaque &= ~reject
    delta = np.int16(np.rint(result[:,::-1]))
    delta[abs(delta) < 3] = 0
    valid = np.any(delta!=0,axis=1)
    if valid.any():
        return ((y[valid],x[valid]), np.uint8(np.where(delta[valid]!=0,delta[valid]+128,0)),
                (y[opaque],x[opaque]))
    return None
