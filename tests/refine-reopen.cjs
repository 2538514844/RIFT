// Run on a local HostCheck project. Keep imagery and exports off Git.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {join}=require('node:path');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {preview,lossless,rgb}=require('./offline-check.cjs');
const {run}=require('./fixtures.cjs');

const project=process.env.RIFT_REFINED_PROJECT;
const folder=process.env.RIFT_REFINED_RESULTS;
const hash=buf=>createHash('sha256').update(buf).digest('hex');
async function decode(path){
 const child=spawn(process.env.RIFT_FFMPEG||'ffmpeg',['-v','error','-xerror','-i',path,'-an',...rgb],{windowsHide:true});
 const exit=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve)});
 child.stderr.on('data',data=>process.stderr.write(data));
 const bytes=1920*1080*3,frames=[];
 let next=createHash('sha256'),used=0;
 for await(const data of child.stdout){
  for(let i=0;i<data.length;){
   const n=Math.min(bytes-used,data.length-i);
   next.update(data.subarray(i,i+n));i+=n;used+=n;
   if(used===bytes){frames.push(next.digest('hex'));used=0;next=createHash('sha256')}
  }
 }
 assert.equal(used,0);assert.equal(await exit,0);
 return frames
}
function evidence(key,buf){
 if(!folder)return;
 fs.mkdirSync(folder,{recursive:true});
 run(['-s','1920x1080','-f','rawvideo','-pix_fmt','rgb24','-i','pipe:0','-frames:v','1',join(folder,key+'.png')],buf)
}
test('精修成片 · 重开多帧、双层显隐、连续播放、黑底、强描边与发光、换底、逐帧无损对齐',{skip:!project},async t=>{
 const ui=await editor(t,1480,928);
 const {load,page,click,key,evaluate,el,save,jump}=ui,requests=[];
 page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
 await load(project);
 const [n,lane,d,sourceIn,fps,kind,frames,colors,visibleItem]=await evaluate(()=>{
  const p=doc.parts.at(-1),a=pool[p.asset],t=p.mask.track;
  if(!t.refine||!VideoMatte.valid(t))throw Error('未加载精修工程');
  const at=t.samples.findIndex(s=>s[1]==='anchor');
  for(let i=0;i<t.samples.length;i++)if(MatteRecipe.output(t,t.refine,t.refine.frames[i])[3]!==t.samples[i][3])
   throw Error('重开后分层不一致 '+i);
  const hasItem=f=>f.layers.slice(1).some(l=>l.mask||l.auto||l.base);
  const atItem=hasItem(t.refine.frames[at])?t.refine.frames[at]:t.refine.frames.find(hasItem);
  return [t.samples[at][0],p.lane,p.d,p.sourceIn||0,a.fps||30,a.kind,t.samples.length,t.refine.palette?.length||0,atItem?.n]
 });
 const anchor=Math.floor(n*30/fps)-sourceIn;
 await jump(anchor);await click('[data-part="'+lane+'"]');await jump(anchor);await click('#editMask');
 await click('#precisionEdit');await page.waitForFunction(n=>$('precisionCanvas')?.dataset.frame===String(n),n);
 assert.equal(await el('#precisionRetry').isVisible(),false);
 assert.equal(await el('#precisionSteps').isVisible(),frames>1);
 if(frames>1){
  const first=Number(await el('#precisionSeek').getAttribute('min'));
  const other=n===first?1:n-first-1;
  for(const delta of [other,n-first]){
   await el('#precisionOffset').fill(String(delta));await key('Enter');
   await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,first+delta)
  }
 }
 const shot=()=>evaluate(()=>$('precisionCanvas').toDataURL());
 if(colors){
  await click('[data-brush="sample"]');assert.equal(await page.locator('#rfSwatches button').count(),colors);
  await click('#rfSwatches button');assert.equal(await page.locator('#rfSwatches button').count(),colors-1);
  await key('Control+z');assert.equal(await page.locator('#rfSwatches button').count(),colors)
 }
 await el('#precisionMode').selectOption('alpha');
 const before=await shot();await click('#rfCompare');assert.notEqual(await shot(),before);
 await click('#rfCompare');assert.equal(await shot(),before);
 const item=await el('#precisionItems').isVisible();
 if(item){
  const seek=async k=>{
   await evaluate(n=>{$('precisionSeek').value=n;$('precisionSeek').oninput()},k);
   await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,k)
  };
  assert.ok(Number.isInteger(visibleItem));
  if(visibleItem!==n)await seek(visibleItem);
  const withItem=await shot();
  await click('#precisionInclude');assert.notEqual(await shot(),withItem);
  await click('#precisionInclude');assert.equal(await shot(),withItem);
  if(visibleItem!==n)await seek(n);
  assert.equal(await shot(),before)
 }
 await click('#precisionZoom');await click('#precisionZoom');
 assert.equal(await el('#precisionZoom').innerText(),'4×');
 const bg=[];
 for(const mode of ['black','white','custom','cut','image']){
  await el('#precisionMode').selectOption(mode);
  bg.push(hash(await shot()))
 }
 assert.equal(new Set(bg).size,bg.length);
 await click('#precisionZoom');
 if(frames>1){
  const init=await evaluate(()=>{
   const s=$('precisionSeek');s.value=s.min;s.oninput();
   return [+s.min,+s.max]
  });
  await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,init[0]);
  await evaluate(()=>{
   window.checkedFrames=[];
   const canvas=$('precisionCanvas');
   window.watchFrames=new MutationObserver(()=>checkedFrames.push(+canvas.dataset.frame));
   window.watchFrames.observe(canvas,{attributes:true,attributeFilter:['data-frame']})
  });
  const start=Date.now();
  await click('#precisionPlay');
  await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n&&$('precisionPlay').textContent==='播放',init[1],{timeout:120000});
  const seen=await evaluate(()=>{watchFrames.disconnect();return checkedFrames});
  assert.deepEqual(seen,Array.from({length:init[1]-init[0]},(_,i)=>i+init[0]+1));
  t.diagnostic(JSON.stringify({checked:seen.length+1,elapsedMs:Date.now()-start}))
 }
 await click('#precisionCancel');await click('#leaveMask');
 const original=await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track));
 const black=await evaluate(async()=>{
  const c=document.createElement('canvas');c.width=1920;c.height=1080;
  const ctx=c.getContext('2d');ctx.fillStyle='#000000';ctx.fillRect(0,0,1920,1080);
  pool.push(await MediaFiles.image('纯黑底',c.toDataURL()));
  return pool.length-1
 });
 async function restyle(bg,stage){
  await evaluate(([bg,stage,lane,black])=>{
   const p=Tracks.active(doc,lane,f),outline=SceneFX.create('outline'),outer=SceneFX.create('outer');
   Object.assign(outline.params,{width:11,color:'#ffee44'});
   Object.assign(outer.params,{radius:38,color:'#36ffd4'});
   const mods=EditModel.compose(doc,p,{effects:[outline,outer].slice(0,stage)});
   if(mods.error)throw Error(mods.error);
   let next=mods.doc;
   next={...next,clips:[{...newPicture(bg==='replace'?1:black,doc.clips[0].id),d:doc.clips[0].d}]};
   next={...next,hide:{...next.hide,v:false}};
   if(!validate(next,ProjectFile.describe(pool)))throw Error('背景替换工程校验失败');
   mutate(()=>{doc=next},lane)
  },[bg,stage,lane,black]);
  await evaluate(()=>previewFrames.ready())
 }
 const states=new Set();
 for(const [bg,stage] of [['black',0],['black',1],['black',2],['replace',2]]){
  await restyle(bg,stage);
  const buf=await preview(ui,anchor);
  assert.equal(buf.length,1920*1080*3);
  const sig=hash(buf);states.add(sig);
  evidence(bg+stage,buf);
  if(bg==='black'&&stage===0)assert.equal(Math.max(...buf.slice(0,30)),0);
  if(bg==='black'){
   const single=await lossless(ui,anchor,anchor,false);
   assert.deepEqual(await decode(single),[sig])
  }
 }
 assert.equal(states.size,4);
 assert.equal(await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track)),original);
 const packed=await save();
 if(folder)fs.copyFileSync(packed,join(folder,'effects.rift'));
 await page.reload();await load(packed);
 assert.equal(await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track)),original);
 const full=process.env.RIFT_REFINED_FULL==='1';
 const start=full?0:Math.max(0,Math.min(d-12,anchor-6)),end=full?d-1:Math.min(d-1,start+11);
 await jump(start);
 if(kind==='video'){
  await click('#play');
  await page.waitForFunction(()=>!playing&&f===span(doc)-1,null,{timeout:120000});
  await evaluate(()=>previewFrames.ready());
  assert.equal(await el('#frameError').isVisible(),false)
 }
 const expected=[];
 for(let i=start;i<=end;i++)expected.push(hash(await preview(ui,i)));
 const clock=Date.now();
 const report=setInterval(async()=>{
  try{console.log('MOV',await evaluate(()=>[$('movieStage').textContent,$('moviePercent').textContent]))}catch{}
 },30000);
 let out;
 try{
  out=await lossless(ui,start,end,false,full?900000:90000)
 }finally{clearInterval(report)}
 t.diagnostic(JSON.stringify({encodeMs:Date.now()-clock}));
 const decoded=await decode(out);
 assert.deepEqual(decoded,expected);
 if(kind==='video')assert.ok(new Set(expected).size>2);
 if(folder)fs.copyFileSync(out,join(folder,'export.mov'));
 t.diagnostic(JSON.stringify({first:start,last:end,frames:expected.length,sameRGB:true,bytes:fs.statSync(out).size}));
 assert.deepEqual(requests,[])
})
