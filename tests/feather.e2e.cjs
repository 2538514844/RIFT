const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,shot}=require('./offline-check.cjs');

test('旧工程的倾斜矩形保持原有矢量边缘，和同帧扩张笔触交替绘制后不漂移',async t=>{
 const ui=await editor(t);
 const result=await ui.evaluate(()=>{
  const W=1920,H=1080,make=()=>new OffscreenCanvas(W,H).getContext('2d');
  const ref=make(),out=make(),src=make();
  src.fillRect(0,0,W,H);
  const rect={w:W,h:H,x:0,y:0,rot:0,opacity:100};
  const m={...MaskModel.create('rect'),w:39,h:146,rot:7.8,feather:0};
  const box=MaskModel.box(m,rect);
  ref.translate(W/2,H/2);positionLayer(ref,box);
  ref.fillRect(-box.w/2,-box.h/2,box.w,box.h);
  const data=ref.getImageData(0,0,W,H).data;
  out.translate(W/2,H/2);
  function draw(mask){
   out.clearRect(-W/2,-H/2,W,H);
   Composite.paint(out,src.canvas,rect,[{mask,box}],pool,doc)
  }
  function diff(){
   draw(m);
   const copy=out.getImageData(0,0,W,H).data;
   let n=0;
   for(let p=3;p<copy.length;p+=4)if(data[p]!==copy[p])n++;
   return n
  }
  const before=diff();
  draw({...m,expand:3,strokes:[{size:35,erase:true,points:[[.5,.5]]}]});
  return [before,diff()]
 });
 assert.deepEqual(result,[0,0])
});

test('完整蒙版先与素材相交再羽化，四边、反选、笔触孔洞和区域轮廓都有过渡',async t=>{
 const ui=await editor(t);
 const samples=await ui.evaluate(()=>{
  const w=1920,h=1080,ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const source=new OffscreenCanvas(960,540);
  source.getContext('2d').fillRect(0,0,960,540);
  const rect={w:960,h:540,x:0,y:0,rot:0,opacity:100};
  function render(m){
   const b=MaskModel.box(m,rect);
   ctx.resetTransform();ctx.clearRect(0,0,w,h);ctx.translate(960,540);
   Composite.paint(ctx,source,rect,[{mask:m,box:b}],pool,doc)
  }
  function ramp(x,y,dx,dy){
   return [0,1,2,3].map(i=>ctx.getImageData(x+dx*i,y+dy*i,1,1).data[3])
  }
  const m={...MaskModel.create('rect'),w:115,h:60,feather:20};
  render(m);
  const r=[ramp(480,540,14,0),ramp(1439,540,-14,0),ramp(960,378,0,14),ramp(960,701,0,-14)];
  render({...m,invert:true});
  r.push(ramp(960,377,0,-14),ramp(960,270,0,14));
  const pen={...MaskModel.create('polygon'),feather:16,points:[[.1,.1],[.9,.1],[.9,.9],[.1,.9]],
   strokes:[{erase:true,size:400,points:[[.5,.5]]}]};
  render(pen);
  r.push(ramp(1060,540,12,0),ramp(860,540,-12,0),ramp(960,440,0,-12),ramp(960,640,0,12));
  const region={w:96,h:54,runs:[]};
  for(let y=6;y<48;y++)region.runs.push(y*96+12,72);
  render({...pen,strokes:[],points:[],region});
  r.push(ramp(600,540,14,0),ramp(1319,540,-14,0),ramp(960,330,0,14),ramp(960,749,0,-14));
  return r
 });
 for(const a of samples){
  assert.ok(a[0]>100&&a[0]<157&&a[3]>230&&a.every((v,i)=>!i||v>a[i-1]),'alpha '+a)
 }
 t.diagnostic('14 条边界的起始 alpha '+samples.map(a=>a[0]).join('/'))
});
test('滑杆只画最新草稿，松手回全尺寸，黑白检查与工程、导出隔离',async t=>{
 const ui=await editor(t,1440,900);
 const {click,evaluate,el,key}=ui;
 await click('#maskRect');
 await el('#mask-feather').fill('24');await click('#maskSolo');
 assert.equal(await el('#maskSolo').getAttribute('aria-pressed'),'true');
 const alpha=await evaluate(()=>Array.from(g.getImageData(960,540,1,1).data));
 assert.deepEqual(alpha,[255,255,255,255]);
 await shot(ui,'#app','a1-mask');
 await click('#maskSolo');
 const probe=await evaluate(async()=>{
  const normal=renderSurfaces.get(g),h=$('mask-h');
  const paintFn=drawFrame,seen=[];
  drawFrame=(...args)=>{seen.push(args[7]);return paintFn(...args)};
  try{
   for(let i=0;i<32;i++){h.value=20+i;h.dispatchEvent(new Event('input'))}
   await new Promise(r=>requestAnimationFrame(r));await previewFrames.ready();
   const draft=[MaskUI.active().matte.h,gestureSurfaces.get(g).width,normal===renderSurfaces.get(g),seen.length,seen[0]];
   h.dispatchEvent(new Event('change'));
   await previewFrames.ready();
   return [draft,MaskUI.active().matte.h,normal===renderSurfaces.get(g),seen.at(-1),renderSurfaces.get(g).width]
  }finally{drawFrame=paintFn}
 });
 assert.deepEqual(probe,[[80,640,true,1,true],51,true,false,3840]);
 await key('Control+z');assert.equal(await evaluate(()=>doc.clips[3].mask.h),80);
 await el('#maskValue-expand').fill('61');await key('Escape');
 assert.equal(await evaluate(()=>doc.clips[3].mask.expand??0),0);
 await click('#maskSolo');
 await click('#leaveMask');await compare(ui,270)
});
