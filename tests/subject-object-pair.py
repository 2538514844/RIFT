"""Reproduce the local moving/nearby/passing counterfactual, never used in inference.

Pass the original, unmodified recording to generate(). write --score only
after sealing all predictions. No original media or labels ship with RIFT.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'research/subject'))
import cv2
import numpy as np

from source_frames import Source

FIRST = 35610
SOURCE = 99
POLYGON = np.int32([[950,422],[975,422],[978,427],[978,452],[952,452],[950,448]])
HAND = np.int32([[986,533],[1009,536],[1030,539],[1054,543],[1083,550],
                 [1101,551],[1106,560],[1109,561],[1110,562]])
BOX = [924,380,1168,633]
ANCHOR = len(HAND)//2


def fixture(sample, target, i, variant, placement):
    x,y,w,h = cv2.boundingRect(POLYGON)
    patch = sample[y:y+h, x:x+w].copy()
    local = POLYGON-[x,y]
    hold = HAND[i]+[5,-19]
    if placement == 'side':
        hold += [46,0]
    elif placement == 'pass':
        hold = HAND[ANCHOR]+[5,-19]
    # In the independent controls, change direction, texture or scale for
    # every member of the triplet identically. Same shared anchor pixels.
    if variant == 'textured':
        patch = 255-patch[:,:,[2,0,1]]
        row,col = np.indices(patch.shape[:2])
        patch[(row//5+col//5)%2 == 0] //= 2
    if variant == 'mirrored':
        patch = cv2.resize(patch, (w+8,h+8), interpolation=cv2.INTER_NEAREST_EXACT)
        local = np.rint(local * [(w+7)/(w-1),(h+7)/(h-1)]).astype(np.int32)
        hold += [-2,-4]
    if placement == 'pass' and variant == 'textured':
        hold += [(ANCHOR-i)*9, (i-ANCHOR)*4]
    poly = np.int32(local+hold)
    binary = np.zeros(target.shape[:2], np.uint8)
    cv2.fillPoly(binary,[poly],1)
    v,u = np.where(binary)
    image = target.copy()
    image[v,u] = patch[v-hold[1],u-hold[0]]
    if variant == 'mirrored':
        image = np.ascontiguousarray(image[:,::-1])
        poly[:,0] = target.shape[1]-1-poly[:,0]
    return image,poly


def generate(src, folder, variant):
    folder.mkdir(parents=True,exist_ok=False)
    sample = src[FIRST+SOURCE]
    if sample.shape != (1080,1920,3) or abs(src.fps-60)>.02:
        raise ValueError('需要 1920 × 1080 的 60 fps 原片')
    box = BOX if variant!='mirrored' else [src.w-BOX[2],BOX[1],src.w-BOX[0],BOX[3]]
    data = dict(synthetic=True, first=FIRST, sourceOffset=SOURCE, shape=POLYGON.tolist(),
                hand=HAND.tolist(), rate=60, origin=ANCHOR, box=box, cases={}, variant=variant)
    jobs = {}
    for name in ('side','pass','hand'):
        dest = folder/name
        dest.mkdir()
        rows = []
        for i in range(len(HAND)):
            frame, poly = fixture(sample,src[FIRST+103+i],i,variant,name)
            ok, png = cv2.imencode('.png',frame,[cv2.IMWRITE_PNG_COMPRESSION,2])
            if not ok:
                raise ValueError('未能写入测试图')
            (dest/f'{i:05d}.png').write_bytes(png)
            rows.append(dict(frame=i,sourceOffset=103+i,polygon=poly.tolist(),
                             sha256=sha256(png).hexdigest()))
        data['cases'][name] = rows
        jobs[name]=[60,0,len(HAND),ANCHOR,box]
    assert data['cases']['pass'][ANCHOR]['sha256']==data['cases']['hand'][ANCHOR]['sha256']
    (folder/'placement.json').write_text(json.dumps(data,indent=2))
    (folder/'jobs.json').write_text(json.dumps(jobs,indent=2))


def score(folder, output):
    from score_refine import sequence, summarize, save
    data = json.loads((folder/'placement.json').read_bytes())
    for name,cases in data['cases'].items():
        prefix = data.get('variant', '')+'_'
        pred = output/(prefix+name if (output/(prefix+name)).is_dir() else name)
        request = json.loads((pred/'request.json').read_bytes())
        if request['origin'] != data['origin'] or request['box'] != data['box']:
            raise ValueError('提示不一致')
        rows = []
        for i,_,masks in sequence(pred):
            row = cases[i]
            if sha256((folder/name/f'{i:05d}.png').read_bytes()).hexdigest()!=row['sha256']:
                raise ValueError('输入图像已改变')
            binary = np.zeros_like(masks['initial'])
            cv2.fillPoly(binary,[np.int32(row['polygon'])],1)
            part = binary>0
            stats = dict(frame=i)
            for key,alpha in masks.items():
                stats[key]=float((alpha[part]>=128).mean())
                stats[key+'_opacity']=float(alpha[part].mean()/255)
            stats['removedOutside']=int(np.count_nonzero((masks['tracker']>=128)&
                                      (masks['initial']<128)&~part))
            rows.append(stats)
        if len(rows)!=len(cases):
            raise ValueError('缺少预测帧')
        save(rows,pred/'item.csv')
        print(name,json.dumps(summarize(rows)))


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    files = parser.add_mutually_exclusive_group(required=True)
    files.add_argument('--source',type=Path)
    files.add_argument('--score',type=Path)
    parser.add_argument('--variant',choices=['original','mirrored','textured'], default='original')
    args = parser.parse_args()
    if args.source:
        with Source(args.source) as src:
            generate(src,args.folder,args.variant)
    else:
        score(args.folder,args.score)
