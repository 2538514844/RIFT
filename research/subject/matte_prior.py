"""Local ViTMatte estimates for uncertain source pixels.

Native crops share a context margin. Overlapping estimates are blended
before the color and temporal checks. Empty or fully definite tiles have
no neural work. No source scaling, patch stretching, or matte resampling.
"""
import numpy as np
import cv2


class MattePrior:
    def __init__(self, pack, device):
        self.pack, self.device = pack, device
        self.net = None
        self.tiles = 0

    def predict(self, image, tri):
        import torch
        if self.net is None:
            from transformers import VitMatteForImageMatting
            self.net = VitMatteForImageMatting.from_pretrained(self.pack/'matte', local_files_only=True,
                                                                use_safetensors=True).eval().to(self.device)
        h,w = image.shape[:2]
        # The model uses ImageNet-style channel order but its own
        # normalization. Pad after normalization to a multiple of 32.
        values = np.zeros(((h+31)//32*32,(w+31)//32*32,4),np.float32)
        values[:h,:w,:3] = image[:,:,::-1].astype(np.float32)/127.5-1
        values[:h,:w,3] = tri.astype(np.float32)/255
        tensor = torch.from_numpy(values.transpose(2,0,1)).unsqueeze(0).to(self.device)
        self.tiles += 1
        with torch.inference_mode():
            result = self.net(pixel_values=tensor).alphas[0,0,:h,:w].cpu().numpy()
        return result

    def __call__(self, image, alpha, signed, protect, edit=None):
        h,w = alpha.shape
        # Use a wider search on detailed, large contours, not the
        # resolution of the surrounding canvas.
        radius = min(20, max(5, round(.01*max(h,w))))
        tri = np.full_like(alpha, 128)
        tri[(signed > radius) & (alpha > 240)] = 255
        tri[(signed < -radius) & (alpha < 15)] = 0
        tri[protect & (alpha >= 240)] = 255
        # Keep delicate filaments as anchors in neighborhoods with no
        # thick foreground, including the tip of a one-pixel tool.
        narrow = (signed > 0) & (cv2.dilate(signed,np.ones((5,5),np.uint8)) < 2.9)
        tri[narrow & (alpha > 232)] = 255
        return self.estimate(image, tri, alpha.astype(np.float32)/255, edit)

    def estimate(self, image, tri, fallback, edit=None):
        """Share native tiles and blending between the two trimap policies."""
        h,w = tri.shape
        zone = tri == 128
        if edit is not None:
            zone &= edit
        if not zone.any() or not (tri==255).any() or not (tri==0).any():
            return None
        accum = np.zeros_like(tri,dtype=np.float32)
        weight = np.zeros_like(accum)
        def axis(length):
            if length <= 640:
                yield 0,length,np.ones(length,np.float32)
                return
            # 64 pixels of support on either side, fading across the
            # interior 32. The first and last tile extend to the image.
            count = (length+447)//448
            for j in range(count):
                l,r = round(length*j/count),round(length*(j+1)/count)
                start, stop = max(0,l-64),min(length,r+64)
                x = np.arange(start,stop,dtype=np.float32)+.5
                fade = np.minimum(x-l if l else 64,r-x if r<length else 64)
                yield start,stop,np.clip((fade+32.)/64.,0.,1.)
        for t,b,wy in axis(h):
            for l,r,wx in axis(w):
                sl = np.s_[t:b,l:r]
                valid = zone[sl]
                if np.count_nonzero(valid) < 24:
                    continue
                tile = tri[sl]
                if not (tile == 255).any() or not (tile == 0).any():
                    continue
                pred = self.predict(image[sl],tile)
                if not np.isfinite(pred).all():
                    continue
                wgt = wy[:,None]*wx[None,:]*valid
                accum[sl] += wgt*pred
                weight[sl] += wgt
        if not weight.any():
            return None
        return np.divide(accum,weight,out=fallback,where=weight>0)
