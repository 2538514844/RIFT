"""Cross-check a large, incomplete still-image selection using saliency.

A generic foreground model can see the wrong person in a crowd. It is
only asked about an unusually broad drag, and its answer is never used
to replace a sound selection just because the edges are different.
"""
import cv2
import numpy as np
from PIL import Image

from matte_motion import bgr8

area = np.count_nonzero


def suspect(seed, box):
    from dominant import occupancy
    l,t,r,b = box
    inside = seed[t:b,l:r]
    if inside.size < .14*seed.size or min(inside.shape)<80:
        return False
    core, corners = occupancy(inside)
    density = inside.mean()
    _, _, w, h = cv2.boundingRect(inside.view(np.uint8))
    return bool((core < .32 and corners > .55) or
                (density < .3 and min(w/(r-l),h/(b-t)) < .77) or
                density < .20 or core < .18 and density < .45)


def resolves(seed, proposal, box):
    """Distinguish a missing body or an inverted background from another object."""
    from dominant import occupancy
    l,t,r,b = box
    inside, fresh = seed[t:b,l:r], proposal[t:b,l:r]
    mass = area(fresh)
    if not mass or mass < .91*area(proposal) or not .07 < fresh.mean() < .9:
        return False
    core, corners = occupancy(inside)
    center, border = occupancy(fresh)
    if center < .32 or border > .65 or center < border+.12:
        return False
    _, _, stats, _ = cv2.connectedComponentsWithStats(fresh.view(np.uint8))
    if np.max(stats[1:,4]) < .79*mass:
        return False
    overlap = area(seed & proposal)
    if (core < .32 and corners > .55 and inside.mean() > .36 and
            overlap < .12*mass and area(inside|fresh) > .85*inside.size):
        return True
    if mass < 1.47*area(seed) or overlap < .54*area(seed):
        return False
    x,y,w,h = cv2.boundingRect(fresh.view(np.uint8))
    if max(w/(r-l), h/(b-t)) < .73 or min(w/(r-l),h/(b-t)) < .35:
        return False
    # The additional object must contain the selected core. A passing arm
    # and a neighboring face inside a wide box do not qualify on their own.
    from dominant import interior_points
    if core < .25 and center > .8 and corners < .16 and border < .22 and mass > 2.5*area(seed):
        _, _, parts, _ = cv2.connectedComponentsWithStats(inside.view(np.uint8))
        if len(parts) > 2 and np.max(parts[1:,4]) < .66*area(inside):
            return True
    anchors = interior_points(inside, 5)
    return bool(anchors and np.mean([fresh[v,u] for u,v in anchors]) >= .58 and
                center >= max(.4, core-.08))


def check(frame, seed, box, pack):
    if not suspect(seed, box):
        return seed
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    options.log_severity_level = 3
    try:
        # Only the local, pinned export is opened. Do not retain the model
        # while SAM or the per-pixel matting pass is running.
        session = ort.InferenceSession(str(pack/'salient.onnx'), sess_options=options,
                                       providers=['CPUExecutionProvider'])
        image = Image.fromarray(bgr8(frame)[:,:,::-1]).resize((1024,1024),Image.Resampling.BILINEAR)
        values = np.asarray(image).astype(np.float32)/255
        data = (values-np.float32([.485,.456,.406]))/np.float32([.229,.224,.225])
        logits = session.run(None, {'input_image':data.transpose(2,0,1)[None]})[0][0,0]
    except (MemoryError, ort.capi.onnxruntime_pybind11_state.Fail):
        return seed
    if not np.isfinite(logits).all():
        return seed
    proposal = cv2.resize(logits, seed.shape[::-1], interpolation=cv2.INTER_LINEAR) > 0
    return proposal if resolves(seed, proposal, box) else seed
