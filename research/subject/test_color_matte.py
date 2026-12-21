"""Source-native coverage and foreground color tests, independent of model weights."""
import unittest

import cv2
import numpy as np

from matting import refine


def target(seed=10, mirror=False):
    rng = np.random.default_rng(seed)
    y, x = np.indices((104, 151))
    inside = (x > 34) & (x < 119) & (y >= 19+x//34) & (y < 79)
    alpha = inside.astype(np.uint8)*255
    # Deliberately use multiple hues, a mild ramp and compression noise.
    hues = np.int16([[43, 74, 190], [206, 154, 80], [98, 201, 60]])[:, rng.permutation(3)]
    background = hues[(x//27+y//42)%2]+(x//8+y//4)[..., None]
    image = np.where(inside[:, :, None], hues[2], background)
    image = np.uint8(np.clip(image + rng.integers(-2, 3, image.shape), 0, 255))
    if mirror:
        return image[:, ::-1].copy(), alpha[:, ::-1].copy()
    return image, alpha


class ColorRefinement(unittest.TestCase):
    def test_solid_multiple_color_fringe_and_staircase(self):
        for seed in range(3):
            for mirror in (False, True):
                im, truth = target(seed, mirror)
                dilated = cv2.dilate(truth, np.ones((9, 9), np.uint8))
                dilated[:, :12] = truth[:, :12]
                before = dilated.copy()
                result, _, report = refine(im, dilated)
                self.assertLess(np.count_nonzero((truth == 0) & (result > 127)),
                                .15*np.count_nonzero(dilated != truth))
                self.assertLess(np.count_nonzero((truth > 127) & (result < 128)), 5)
                self.assertGreater(report['backgroundKey'], 200)
                np.testing.assert_array_equal(dilated, before)

    def test_snap_safe_expansion_and_thin_parts(self):
        im, truth = target()
        thin = np.zeros_like(truth, bool)
        thin[44, 4:35] = True
        thin[67:69, 119:137] = True
        im[thin] = im[51, 61]
        truth[thin] = 255
        initial = truth.copy()
        initial[20:24, 53:98] = 0
        result, _, _ = refine(im, initial)
        self.assertLess(np.count_nonzero((truth > 127) & (result < 128)), 25)
        self.assertTrue(np.all(result[thin] == 255))
        self.assertFalse(result[52:72, 140:].any())

    def test_color_does_not_cross_a_contour_or_a_lock(self):
        im, truth = target()
        # A foreground patch with an exact background color, separated by an outline.
        im[31:71, 51:107] = im[8, 29]
        im[30:71, 112:117] = im[31, 120]
        mask = truth.copy()
        mask[35:60, 119:124] = 255
        protect = np.zeros_like(truth, bool)
        protect[43:47, 119:124] = True
        edit = np.zeros_like(protect)
        edit[33:63, 117:129] = True
        result, tint, _ = refine(im, mask, protect=protect, edit=edit)
        np.testing.assert_array_equal(result[protect | ~edit], mask[protect | ~edit])
        if tint is not None:
            self.assertFalse(tint[~edit].any())
        self.assertLess(result[48:56, 119:124].mean(), 35)
        self.assertTrue(np.all(result[35:60, 112:117] == 255))
        self.assertTrue(np.all(result[36:60, 51:107] == 255))

    def test_ambiguous_same_color_is_not_a_license_to_erase(self):
        im, truth = target()
        im[:] = im[0, 0]
        out, tint, _ = refine(im, truth)
        np.testing.assert_array_equal(out, truth)
        self.assertIsNone(tint)

    def test_video_identical_background_bias_and_missing_row(self):
        im, truth = target()
        # A shifted boundary on every frame is not temporal confirmation.
        masks = [cv2.dilate(truth, np.ones((k, k), np.uint8)) for k in (7, 9, 9, 9, 7)]
        frames = [np.roll(im, i, 1) for i in range(len(masks))]
        inputs = [np.roll(a, i, 1) for i, a in enumerate(masks)]
        out = []
        for i in range(1, 4):
            near = [(frames[j], inputs[j]) for j in (i-1, i+1)]
            a, _, _ = refine(frames[i], inputs[i], neighbors=near)
            out.append(np.roll(a, -i, 1))
        self.assertLess(max(np.count_nonzero(a >= 128)-np.count_nonzero(truth) for a in out), 220)
        self.assertLess(max(np.abs(a.astype(float)-b).sum()/255
                            for a,b in zip(out, out[1:])), 55)


    def test_local_reconstruction_keeps_color_and_transport_checks_origin(self):
        from corrections import process_edit
        from alpha_codec import pack_alpha, unpack_alpha
        from engine import validate_request
        class Frames(list):
            w, h, count, fps = 124, 92, 5, 30
        im = np.empty((92,124,3), np.uint8)
        im[:] = [40,170,210]
        im[8:80,18:71] = [190,73,55]
        im[8:80,71] = [115,121,132]
        mask = np.zeros((92,124),np.uint8)
        mask[8:80,18:71] = 255
        mask[8:80,71] = 128
        brush = mask*0
        brush[20:53,68:75] = 255
        end = im.copy()
        end[20:53,71,0] += 35
        frames = Frames([im,im,im,im,end])
        req = dict(w=124,h=92,fps=30,first=2,last=2,origin=2,nativeFrames=5,
                   edit=dict(mode='recompute',source=pack_alpha(mask),subject=pack_alpha(mask),
                             mask=pack_alpha(brush),value=''))
        events = []
        process_edit(frames,req,'',lambda **e: events.append(e))
        n,code,value,tint = next(e['patch'] for e in events if 'patch' in e)
        self.assertEqual(n,2)
        rgb = np.stack([unpack_alpha(c,mask.shape) for c in tint],axis=2)
        self.assertTrue(rgb[30,71].any())
        self.assertFalse(rgb[brush==0].any())
        req.update(first=0,last=4,edit=dict(req['edit'],mode='propagate',mask=code,value=value,tint=tint))
        validate_request(req)
        results = []
        process_edit(frames,req,'',lambda **e:results.append(e))
        rows = [e['patch'] for e in results if 'patch' in e]
        self.assertEqual([p[0] for p in rows],[1,0,3])
        self.assertTrue(all(p[3]==tint for p in rows))
        self.assertTrue(results[-1]['report']['reason'])
        with self.assertRaises(ValueError):
            validate_request(dict(req, edit=dict(req['edit'],tint=[None]*3)))

    def test_purified_edge_composites_on_light_and_dark_backgrounds(self):
        im = np.zeros((80,98,3),np.uint8)
        fg, bg = np.float32([233,116,76]),np.float32([48,199,164])
        alpha = np.zeros(im.shape[:2], np.uint8)
        alpha[:,18:61] = 255
        alpha[:,61] = 128
        a = alpha[...,None].astype(float)/255
        im[:] = np.rint(a*fg+(1-a)*bg)
        out,tint,stats = refine(im,alpha)
        self.assertGreater(stats['purified'],30)
        self.assertLessEqual(abs(int(out[43,61])-128),5)
        rgb = tint[43,61].astype(int)[::-1]
        clean = im[43,61]+np.where(rgb>0,rgb-128,0)
        for floor in (0,255):
            target = fg*.5+floor*.5
            new = clean*out[43,61]/255+floor*(1.-out[43,61]/255)
            self.assertLess(np.linalg.norm(new-target),6)
        np.testing.assert_array_equal(out[:,30:57],alpha[:,30:57])


    def test_chroma_bleed_on_an_opaque_edge_preserves_luminance(self):
        fg,bg = np.float32([38,82,197]),np.float32([221,174,42])
        image = np.zeros((64,87,3),np.uint8)
        image[:,:44] = fg
        image[:,44:] = bg
        luma = np.float32([.114,.587,.299])
        image[:,43] = np.rint(fg+.25*((bg-fg)-(bg-fg)@luma))
        alpha = np.zeros((64,87),np.uint8)
        alpha[:,:44] = 255
        out,tint,_ = refine(image,alpha)
        self.assertTrue(np.all(out[:,43]==255))
        self.assertIsNotNone(tint)
        codes = tint[20,43].astype(int)[::-1]
        clean = image[20,43]+np.where(codes>0,codes-128,0)
        self.assertLess(abs(float((clean-fg)@luma)),2.)
        self.assertLess(np.linalg.norm(clean-fg),7)
        self.assertFalse(tint[:,:42].any())


    def test_final_pass_discards_single_frame_snap_and_preserves_cut(self):
        from matte_sequence import inspect, review_sequence
        im, truth = target()
        bad = truth.copy()
        bad[47:55, 116:119] = 0
        view = (im,truth,truth,None)
        fixed,_,stats = inspect(im,truth,bad,None,truth==0,[view,view])
        np.testing.assert_array_equal(fixed,truth)
        self.assertGreater(stats['timeRollback'], 0)
        fixed,_,_ = inspect(im,truth,bad,None,truth==0,[(255-im,truth,truth,None)])
        np.testing.assert_array_equal(fixed,bad)
        frames = [im]*5
        raw = {0:(truth,[]),1:(truth,[]),3:(truth,[]),4:(truth,[])}
        def estimate(n, base, parts, near, backup):
            backup['continuous']=truth
            return bad if n in (1,3) else truth, None
        values = dict(review_sequence(range(5),frames,raw.get,estimate,{1}))
        self.assertIsNone(values[2])
        np.testing.assert_array_equal(values[1][2],bad)
        np.testing.assert_array_equal(values[3][2],truth)
