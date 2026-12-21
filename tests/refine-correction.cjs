// Apply a prescribed local correction to an existing desktop project.
// Keep the unmodified file, the automatic score and the corrected copy separate.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {editor}=require('./browser.cjs');
const {compare}=require('./offline-check.cjs');

const project=process.env.RIFT_REFINED_PROJECT;
const config=process.env.RIFT_REFINED_STROKES;
const folder=process.env.RIFT_REFINED_RESULTS;
test('真实工程 · 手工纠正仅影响笔刷范围，逐笔撤回、重做、应用、另存、重开和导出',{skip:!project||!config},async t=>{
 const {offset,strokes}=JSON.parse(config);
 assert.ok(Number.isInteger(offset)&&strokes.length>0);
 const ui=await editor(t,1540,940);
 const {page,load,click,key,el,jump,evaluate,save}=ui;
 await load(project);
 const meta=await evaluate(offset=>{
  const p=doc.parts.at(-1),a=pool[p.asset],t=p.mask.track,n=t.samples[0][0]+offset;
  window.startTrack=t;
  if(!t.refine||!VideoMatte.at(t,n))throw Error('该帧没有精修记录');
  return {n,lane:p.lane,timeline:Math.floor(n*30/a.fps)-p.sourceIn,w:t.w,h:t.h}
 },offset);
 await jump(meta.timeline);await click('[data-part="'+meta.lane+'"]');await jump(meta.timeline);
 await click('#editMask');await click('#precisionEdit');
 await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,meta.n);
 await el('#precisionMode').selectOption('alpha');
 const signature=()=>evaluate(()=>$('precisionCanvas').toDataURL());
 const automatic=await signature();
 for(const {layer,tool,diameter,points,tolerance} of strokes){
  await el('#rfLayer').selectOption(String(layer));
  await click('[data-brush="'+tool+'"]');
  if(diameter!==undefined)await el('#rfSize').fill(String(diameter));
  if(tolerance!==undefined)await el('#rfTolerance').fill(String(tolerance));
  const b=await el('#precisionCanvas').boundingBox();
  meta.padding=1+Math.ceil(meta.w/b.width);
  for(const [i,[x,y]] of points.entries()){
   await page.mouse.move(b.x+b.width*x/meta.w,b.y+b.height*y/meta.h,{steps:i?4:1});
   if(!i)await page.mouse.down()
  }
  await page.mouse.up();
  await page.waitForFunction(()=>!$('precisionGo').disabled);
  assert.equal(await el('#precisionStatus').evaluate(e=>e.classList.contains('warn')),false,
   await el('#precisionStatus').innerText());
 }
 const edited=await signature();
 assert.notEqual(automatic,edited);
 for(const _ of strokes)await key('Control+z');
 assert.equal(await signature(),automatic);
 for(const _ of strokes)await key('Control+y');
 assert.equal(await signature(),edited);
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached',timeout:90000});
 const stats=await evaluate(({meta,strokes})=>{
  const next=doc.parts.at(-1).mask.track,old=window.startTrack;
  const rows=track=>[track.samples.filter(x=>x[0]!==meta.n),track.refine.frames.filter(x=>x.n!==meta.n)];
  if(JSON.stringify(rows(next))!==JSON.stringify(rows(old)))throw Error('没有开启传播却改变了其他帧');
  const f=MatteRecipe.frame(next.refine,meta.n),original=MatteRecipe.frame(old.refine,meta.n);
  if(JSON.stringify(MatteRecipe.clear(f))!==JSON.stringify(MatteRecipe.clear(original)))throw Error('初始或自动蒙版被改写');
  if(MatteRecipe.output(next,next.refine,f)[3]!==VideoMatte.at(next,meta.n)[3])throw Error('合成值与分层不一致');
  const read=t=>VideoMatte.alphaInto(VideoMatte.region(t,meta.n),new Uint8Array(t.w*t.h));
  const a=read(old),b=read(next);
  let added=0,removed=0,outside=0;
  const padding=meta.padding;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i]){
   if(b[i]>a[i])added++;else removed++;
   const x=i%meta.w,y=Math.floor(i/meta.w);
   if(!strokes.some(({diameter,points,tool})=>!['sample','sampleFg'].includes(tool)&&points.some(([u,v],j)=>{
    const [s,t]=points[j+1]||[u,v],dx=s-u,dy=t-v;
    const p=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(x-u-p*dx,y-v-p*dy)<=diameter/2+padding
   })))outside++
  }
  window.savedTrack=JSON.stringify(next);
  return {frame:meta.n,added,removed,outside,count:next.samples.length}
 },{meta,strokes});
 assert.ok(stats.added+stats.removed>0);
 assert.equal(stats.outside,0);
 await key('Control+z');assert.ok(await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track)===JSON.stringify(startTrack)));
 await key('Control+Shift+z');assert.ok(await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track)===savedTrack));
 const copy=await save();
 const hash=await evaluate(async()=>{
  window.trackDigest=async()=>VideoMatte.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',
   new TextEncoder().encode(JSON.stringify(doc.parts.at(-1).mask.track)))));
  return trackDigest()
 });
 await page.reload();await load(copy);
 assert.equal(await evaluate(async()=>VideoMatte.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify(doc.parts.at(-1).mask.track)))))),hash);
 await compare(ui,meta.timeline);
 t.diagnostic(JSON.stringify(stats));
 if(folder){
  fs.mkdirSync(folder,{recursive:true});
  fs.copyFileSync(copy,join(folder,'manual.rift'));
  fs.writeFileSync(join(folder,'strokes.json'),JSON.stringify({offset,strokes,stats,hash},null,2))
 }
});
