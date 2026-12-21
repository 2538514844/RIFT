// Find a real pixel with an automatic color correction and protect its
// source RGB through the editor, timeline render, project and movie.
const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare}=require('./offline-check.cjs');
const project=process.env.RIFT_REFINED_COLOR;
test('摄影与插画 · 取色保护保留原色，切换强度、撤销、重开与无损导出一致',{skip:!project},async t=>{
 const ui=await editor(t,1536,964);
 const {page,load,click,el,jump,evaluate,save,key}=ui;
 await load(project);
 const meta=await evaluate(()=>{
  const p=doc.parts.at(-1),track=p.mask.track,r=track.refine,f=r.frames[0];
  const {w,h}=track,mask=MatteRecipe.resolve(track,r,f.layers[0]);
  const max=new Uint8Array(w*h);
  if(!f.tint||r.frames.length!==1)throw Error('请选择已有局部去杂色的静图工程');
  for(const c of f.tint)VideoMatte.walk(c,w*h,(a,b,v,off)=>{
   for(let i=a;i<b;i++)max[i]=Math.max(max[i],Math.abs((v?v[off+i-a]:255)-128))
  });
  let chosen=0,score=0;
  for(let i=0;i<max.length;i++){
   const x=i%w,y=Math.floor(i/w),s=max[i]*mask[i];
   if(x>6&&y>6&&x<w-7&&y<h-7&&s>score){chosen=i;score=s}
  }
  if(score<800)throw Error('未找到可验证的真实颜色修正');
  return {x:chosen%w,y:Math.floor(chosen/w),w,h,lane:p.lane,delta:max[chosen]}
 });
 await click('[data-part="'+meta.lane+'"]');await jump(0);await click('#editMask');await click('#precisionEdit');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='0');
 const rgba=()=>evaluate(({x,y})=>[...$('precisionCanvas').getContext('2d').getImageData(x,y,1,1).data],meta);
 await el('#precisionMode').selectOption('image');
 const original=await rgba();
 await el('#precisionMode').selectOption('cut');
 const cleaned=await rgba();
 assert.notDeepEqual(cleaned.slice(0,3),original.slice(0,3));
 async function dab(tool){
  await click('[data-brush="'+tool+'"]');
  if(tool==='colorKeep'){
   await el('#rfTolerance').fill('24');await el('#rfSize').fill('7')
  }
  const b=await el('#precisionCanvas').boundingBox();
  await page.mouse.click(b.x+b.width*(meta.x+.5)/meta.w,b.y+b.height*(meta.y+.5)/meta.h);
  await page.waitForFunction(()=>!$('precisionGo').disabled)
 }
 await dab('sample');await dab('colorKeep');assert.deepEqual(await rgba(),original);
 await key('Control+z');assert.deepEqual(await rgba(),cleaned);
 await key('Control+y');assert.deepEqual(await rgba(),original);
 await el('#rfStrength').fill('20');assert.deepEqual(await rgba(),original);
 await el('#rfStrength').fill('100');assert.deepEqual(await rgba(),original);
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 const file=await save();
 await page.reload();await load(file);await jump(0);
 const saved=await evaluate(({x,y,w,h,lane})=>{
  const part=Tracks.active(doc,lane,0),m=pictureMask(part,0,pool),r=m.track.refine;
  const raw=pool[part.source.asset].img;
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  ctx.drawImage(raw,0,0,w,h);
  const source=[...ctx.getImageData(x,y,1,1).data];
  ctx.drawImage(cleanedSource(ctx,raw,m,0),0,0,w,h);
  const guard=MatteRecipe.decode(m.track,r.frames[0].layers[0].originalRGB);
  return {color:[...ctx.getImageData(x,y,1,1).data],source,marked:guard[y*w+x],count:guard.filter(Boolean).length}
 },meta);
 t.diagnostic(JSON.stringify({original,cleaned,saved}));
 assert.deepEqual(saved.color,saved.source);assert.equal(saved.marked,255);
 assert.deepEqual(saved.source,original);
 await compare(ui,0);
 t.diagnostic(JSON.stringify({delta:meta.delta,marked:saved.count,sameRGB:true}))
});
