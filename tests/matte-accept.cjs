// Offline comparison of two real, separately built editors. All source
// video, prediction records, projects and lossless exports stay outside Git.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {editor}=require('./browser.cjs');
const {lossless,rgb}=require('./offline-check.cjs');
const input=process.env.RIFT_MATTE_ACCEPT;
const digest=b=>createHash('sha256').update(b).digest('hex');

const baseline19='1bed3ef0eac5560f04f0f1a457315bb2103a2ef4ef3b94b5dd7b9d4bc0f94222';
async function checkMovie(file,expected,baseline){
 const ff=spawn(process.env.RIFT_FFMPEG||'ffmpeg',['-v','error','-xerror','-i',file,'-an',...rgb],{windowsHide:true});
 const exit=new Promise((ok,fail)=>{ff.on('error',fail);ff.on('exit',ok)});
 ff.stderr.on('data',data=>process.stderr.write(data));
 const bytes=1920*1080*3,actual=[];
 let count=0,current=createHash('sha256');
 for await(const b of ff.stdout)for(let k=0;k<b.length;){
  const n=Math.min(bytes-count,b.length-k);
  current.update(b.subarray(k,k+n));k+=n;count+=n;
  if(count===bytes){
   actual.push(current.digest('hex'));count=0;current=createHash('sha256')
  }
 }
 assert.equal(await exit,0);assert.equal(count,0);
 assert.equal(actual.length,expected.length);
 const mismatch=actual.flatMap((h,k)=>h===expected[k]?[]:[k]);
 // Keep failures of the archived control measurable without attributing
 // them to the new renderer. The current build must match byte for byte.
 if(!baseline)assert.deepEqual(mismatch,[],'MOV 与预览不一致的帧 '+mismatch.join(','));
 return {mismatch,decoded:actual}
}

test('原片抠像验收 · 同框导入、独立图层、重开、播放、换底、变换和 MOV 逐帧比对',{skip:!input},async t=>{
 const cfg=JSON.parse(input);
 const {media,prediction,first=0,folder,html,styles=['black','white','outline','glow','replace','rotate']}=cfg;
 const req=JSON.parse(fs.readFileSync(join(prediction,'request.json')));
 const shift=first-req.first,rate=req.fps/30,d=(req.last-req.first+1)/rate;
 assert.ok(Number.isInteger(first/rate)&&Number.isInteger(d));
 const anchor=Math.floor((req.origin-req.first)/rate);
 const rows=k=>fs.readFileSync(join(prediction,k+'.ndjson'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 const samples=rows('samples'),layers=rows('layers');
 assert.equal(samples.length,layers.length);assert.equal(samples.length,d*rate);
 fs.mkdirSync(folder,{recursive:true});
 const ui=await editor(t,1512,920);
 const {page,el,click,ready,evaluate,save,load,jump,key}=ui;
 const remote=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 if(html)await page.goto(pathToFileURL(resolve(html)).href);
 page.setDefaultTimeout(45000);
 await el('#files').setInputFiles(media);await ready();
 if(await el('#mediaDone').isVisible())throw Error(await el('#dialog').innerText());
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(({req,d,first,rate})=>{
  const c=doc.clips[0],a=pool[8];
  if(a.width!==req.w||a.height!==req.h||a.fps!==req.fps||a.nativeFrames<first+d*rate)throw Error('原片规格不符');
  c.sourceIn=first/rate;c.d=d;render()
 },{req,d,first,rate});
 await jump(anchor);
 const report=await evaluate(({samples,layers,req,first,shift})=>{
  const cfg={w:req.w,h:req.h,first,last:req.last+shift,origin:req.origin+shift};
  const draft=Precision.draft(cfg);
  for(const [i,s] of samples.entries()){
   if(layers[i][0]!==s[0])throw Error('预测顺序错误');
   draft.add([s[0]+shift,...s.slice(1)],undefined,layers[i][1])
  }
  const track=draft.finish();
  for(const [i,f] of track.refine.frames.entries()){
   if(JSON.stringify(MatteRecipe.output(track,track.refine,f))!==JSON.stringify(track.samples[i]))
    throw Error('分层重组失败 '+i)
  }
  const ref=EditModel.item(doc,{lane:'v',id:doc.clips[0].id});
  const result=Precision.layer(doc,ref,track,cfg.origin,LaneUI.layout());
  if(result.error||!validate(result.doc,ProjectFile.describe(pool)))throw Error(result.error||'工程无效');
  mutate(()=>{doc=result.doc},result.item.lane);
  return {lane:result.item.lane,recipe:track.refine.v,layers:track.refine.visible.length,frames:track.samples.length}
 },{samples,layers,req,first,shift});
 const project=join(folder,'editable.rift');
 const raw=await evaluate(()=>JSON.stringify(doc.parts.at(-1).mask.track));
 await key('Control+z');assert.ok(await evaluate(()=>!doc.parts?.length));
 await key('Control+Shift+z');
 assert.ok(await evaluate(old=>old===JSON.stringify(doc.parts.at(-1).mask.track),raw));
 const packed=await save();
 fs.copyFileSync(packed,project);
 await page.reload();await load(project);await jump(anchor);
 const identical=async()=>assert.ok(await evaluate(old=>old===JSON.stringify(doc.parts.at(-1).mask.track),raw));
 await identical();
 t.diagnostic(JSON.stringify(report));
 const source=await evaluate(async()=>{
  async function solid(fill){
   const c=document.createElement('canvas');c.width=1920;c.height=1080;
   const ctx=c.getContext('2d');ctx.fillStyle=fill;ctx.fillRect(0,0,c.width,c.height);
   pool.push(await MediaFiles.image(fill,c.toDataURL()));return pool.length-1
  }
  return {black:await solid('#000000'),white:await solid('#ffffff')}
 });
 const result={...report,d,anchor,first,shift,source:fs.statSync(media).size,project:fs.statSync(project).size,
               build:digest(fs.readFileSync(html||resolve(__dirname,'../RIFT.html'))),outputs:{}};
 for(const style of styles){
  await jump(anchor);
  const rect=await evaluate(({style,lane,source})=>{
   const p=Tracks.active(doc,lane,f),o=SceneFX.create('outline'),g=SceneFX.create('outer');
   Object.assign(o.params,{width:11,color:'#ffeb54'});
   Object.assign(g.params,{radius:38,color:'#35ffd6'});
   const effects=style==='outline'?[o]:style==='glow'?[o,g]:style==='rotate'?[o,g]:[];
   const edit=EditModel.compose(doc,p,{effects});
   if(edit.error)throw Error(edit.error);
   const asset=['replace','rotate'].includes(style)?1:source[style==='white'?'white':'black'];
   const next={...edit.doc,clips:[{...newPicture(asset,doc.clips[0].id),d:doc.clips[0].d}]};
   next.hide={...next.hide,v:false};
   next.parts=next.parts.map(v=>v.lane===lane?{...v,inheritMotion:false,
    pose:style==='rotate'?{scale:83,rot:23,x:.5,y:-.5}:{scale:100}}:v);
   if(!validate(next,ProjectFile.describe(pool)))throw Error('工程设置错误 '+style);
   mutate(()=>{doc=next},lane);
   const visible=Tracks.active(doc,lane,f);
   return overlayBox(doc,f,pool,visible)
  },{style,lane:report.lane,source});
  await evaluate(()=>previewFrames.ready());await identical();
  const full=(cfg.full||['black','rotate']).includes(style);
  const start=full?0:anchor,end=full?d-1:anchor;
  if(style==='rotate'){
   assert.equal(rect.rot,23);
   await jump(0);await click('#play');
   await page.waitForFunction(()=>!playing&&f===span(doc)-1,null,{timeout:150000});
   await evaluate(()=>previewFrames.ready());assert.equal(await el('#frameError').isVisible(),false);
   fs.copyFileSync(await save(),join(folder,'transformed.rift'))
  }
  // Sample the real canvas in the page to avoid PNG encode/decode or
  // sending test imagery across the browser protocol for each frame.
  const expected=[];
  for(let n=start;n<=end;n++){
   expected.push(await evaluate(async n=>{
    go(n);await previewFrames.ready();
    if(n!==Number(canvas.dataset.frame)||playing||fastPlayback)throw Error('画布未更新到静帧 '+n);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const px=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    if(canvas.width!==1920||canvas.height!==1080)throw Error('时间轴画布尺寸错误');
    const rgb=new Uint8Array(px.length/4*3);
    for(let i=0,k=0;i<px.length;i+=4){rgb[k++]=px[i];rgb[k++]=px[i+1];rgb[k++]=px[i+2]}
    const hash=await crypto.subtle.digest('SHA-256',rgb);
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
   },n));
   if(cfg.inspect&&style==='rotate'&&cfg.inspect.includes(n)){
    const url=await evaluate(()=>canvas.toDataURL());
    fs.writeFileSync(join(folder,'view-'+n+'.png'),Buffer.from(url.split(',')[1],'base64'))
   }
  }
  const out=await lossless(ui,start,end,false,900000);
  const path=join(folder,style+'.mov');fs.copyFileSync(out,path);
  const {mismatch,decoded}=await checkMovie(path,expected,html&&result.build===baseline19);
  result.outputs[style]={start,end,rect,bytes:fs.statSync(path).size,sha256:expected,mismatch,decoded};
  fs.writeFileSync(join(folder,'result.json'),JSON.stringify(result,null,2));
  console.log(style,expected.length,'frames, RGB mismatches',mismatch.length,'bytes',fs.statSync(path).size)
 }
 assert.deepEqual(remote,[]);
 await identical();
 fs.writeFileSync(join(folder,'complete.json'),JSON.stringify(result,null,2))
});
