const test=require('node:test');
const assert=require('node:assert/strict');
const tr=require('../ui/src/mask-track.js'),Mask=require('../ui/src/mask.js');
const {image,w,h,transform}=require('./tracking-card.cjs');
test('从主体特征双向跟踪位移缩放旋转，空画面和切镜停止',t=>{
 const ref=image(36);
 let worst=[0,0,0];
 for(const dir of [1,-1]){
  const m=tr.tracker(ref.data,ref.alpha,w,h);
  for(let i=36+2*dir;i>=0&&i<72;i+=2*dir){
   const fit=m.step(image(i).data);
   assert.ok(fit,'失去源帧 '+i);
   const p=transform(i),q=tr.encode(i,fit.matrix,w,h);
   const e=[Math.hypot(p.x-q[1]*w,p.y-q[2]*h),Math.abs(p.scale-q[3]),Math.abs(p.rot-q[4])];
   worst=e.map((v,j)=>Math.max(v,worst[j]))
  }
  assert.equal(m.step(new Uint8Array(w*h*4)),null)
 }
 t.diagnostic('最大中心、缩放、旋转误差 '+worst.map(v=>v.toFixed(4)).join(' / '));
 assert.ok(worst[0]<2&&worst[1]<.03&&worst[2]<1.5);
 assert.throws(()=>tr.tracker(ref.data,new Uint8Array(w*h),w,h),/细节/)
});
test('跟踪数据在源帧插值、翻转和已有变换下保持一致，非法轨迹拒收',()=>{
 const track={v:1,samples:[[3,.2,-.1,1,170],[7,.4,.1,1.5,-170]]};
 assert.ok(tr.valid(track));assert.equal(tr.at(track,5)[4],180);
 const box=tr.apply({x:0,y:0,w:800,h:450,rot:90,flipX:true},track.samples[1]);
 assert.ok(Math.abs(box.x+45)<1e-6&&Math.abs(box.y+320)<1e-6);
 assert.equal(box.w,1200);assert.equal(box.rot,260);
 assert.deepEqual(tr.encode(7,[1,0,0,0],800,450,track.samples[1]),track.samples[1]);
 const mask={...Mask.create('ellipse'),track};
 assert.ok(Mask.valid(mask,{},new Set()));
 for(const t of [{...track,v:2},{...track,exec:true},{v:1,samples:[]},{v:1,samples:track.samples.slice().reverse()},
  {v:1,samples:[[2,1,1,0,0]]},{v:1,samples:[[5,1,1,2,NaN]]}]){
  assert.equal(Mask.valid({...mask,track:t},{},new Set()),false)
 }
 assert.deepEqual(Mask.withoutTrack(mask),Mask.create('ellipse'))
});
