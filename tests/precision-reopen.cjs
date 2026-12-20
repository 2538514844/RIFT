// Run with RIFT_SUBJECT_PROJECT pointing at the native host's test project.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {compare}=require('./offline-check.cjs');
const VM=require('../ui/src/video-matte.js');
const path=process.env.RIFT_SUBJECT_PROJECT;
test('本机主体工程 · 浏览器复核、局部纠正、独立特效、文字绑定与无损导出',{skip:!path},async t=>{
 const ui=await editor(t,1520,960);
 const {page,load,click,el,jump,evaluate,save,key}=ui,requests=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())});
 await load(path);
 const project=await evaluate(()=>doc),part=project.parts.at(-1),track=part.mask.track;
 assert.equal(track.v,3);assert.ok(VM.valid(track));assert.equal(part.gain,0);
 const index=track.samples.find(s=>s[1]==='anchor')[0],asset=await evaluate(()=>pool[8].fps);
 const anchor=Math.floor(index*30/asset)-part.sourceIn;
 const matte=n=>VM.alphaInto(VM.region(track,n),new Uint8Array(track.w*track.h));
 await jump(anchor);
 const stats=await evaluate(lane=>{
  const p=Tracks.active(doc,lane,f),a=pool[p.source.asset],m=pictureMask(p,f,pool);
  const c=MaskTrackUI.target({...m,invert:false},a.width,a.height,[0,0,0,1,0],pool,doc);
  const rgba=c.getImageData(0,0,a.width,a.height).data;
  const raw=VideoMatte.alphaInto(m.region,new Uint8Array(a.width*a.height));
  let errors=0,mixed=0,visible=0;
  for(let i=0;i<raw.length;i++){
   if(rgba[4*i+3]!==raw[i])errors++;
   if(raw[i]>0&&raw[i]<255)mixed++;
   if(raw[i]>=128)visible++
  }
  return {errors,mixed,visible}
 },part.lane);
 assert.equal(stats.errors,0);assert.ok(stats.mixed>0&&stats.visible>100);
 assert.equal(stats.visible,matte(index).filter(v=>v>=128).length);
 t.diagnostic(JSON.stringify(stats));
 await click('[data-part="'+part.lane+'"]');
 await jump(anchor);
 await click('#editMask');
 assert.ok(await el('#correctFrame').isVisible());
 assert.equal(await el('#maskTrack').count(),0);
 assert.equal(await el('#videoTrack').count(),0);
 await click('#correctFrame');await page.waitForFunction(()=>!$('penApply').disabled);
 const b=await el('#penCanvas').boundingBox();
 await page.mouse.click(b.x+.20*b.width,b.y+.16*b.height);
 await click('#penApply');
 const changed=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.equal(changed.v,3);
 assert.ok(VM.at(changed,index)[3]!==VM.at(track,index)[3],await evaluate(()=>[f,$('toast')?.innerText,$('penHint')?.innerText]));
 assert.deepEqual(changed.samples.filter(s=>s[0]!==index),track.samples.filter(s=>s[0]!==index));
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),project);
 await click('#hideFrame');
 assert.deepEqual(await evaluate(()=>pictureMask(EditModel.item(doc,trackUI.selection),f,pool).region.alpha),'');
 await key('Control+z');await click('#leaveMask');
 assert.deepEqual(await evaluate(()=>doc),project);
 const before=await evaluate(()=>canvas.toDataURL());
 await evaluate(lane=>{
  const p=Tracks.active(doc,lane,f),outline=SceneFX.create('outline'),outer=SceneFX.create('outer');
  outline.params.width=3;outline.params.color='#c0fff2';outer.params.radius=18;
  const result=EditModel.compose(doc,p,{effects:[outline,outer]});
  if(result.error)throw Error(result.error);
  mutate(()=>{doc=result.doc},p.lane)
 },part.lane);
 await evaluate(()=>previewFrames.ready());
 assert.notEqual(await evaluate(()=>canvas.toDataURL()),before);
 assert.deepEqual(await evaluate(()=>doc.parts.at(-1).mask.track),track);
 await compare(ui,anchor);
 if(project.clips[0].d>=96){
  for(const frame of [31,70,80,95])await compare(ui,frame);
  await jump(anchor)
 }
 await click('[data-tab="text"]');await el('#caption').fill('RIFT');await click('#setTitle');
 await click('[data-part="t"]');await click('#quickOrbit');
 assert.equal(await el('#type-subject').inputValue(),part.lane);
 await compare(ui,anchor);
 const after=await evaluate(()=>doc);
 assert.deepEqual(after.parts.find(p=>p.lane===part.lane).mask.track,track);
 const file=await save();
 if(process.env.RIFT_EFFECTS_PROJECT)fs.copyFileSync(file,process.env.RIFT_EFFECTS_PROJECT);
 await page.reload();await load(file);assert.deepEqual(await evaluate(()=>doc),after);
 await compare(ui,anchor);
 assert.deepEqual(requests,[])
});
