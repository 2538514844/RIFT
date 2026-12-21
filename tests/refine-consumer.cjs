// Load already sealed prediction rows into an offline test project. This
// exercises editor import and the render recipe separately from HostCheck.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,dirname}=require('node:path');
const {editor}=require('./browser.cjs');
const {compare}=require('./offline-check.cjs');
const P=require('../ui/src/precision.js');
const R=require('../ui/src/refine.js');

const config=process.env.RIFT_REFINED_INPUT;
test('冻结序列 · 导入实片、创建独立层、重组对照、撤销、重开与无损导出',{skip:!config},async t=>{
 const {media,prediction,first=0,output}=JSON.parse(config);
 const req=JSON.parse(fs.readFileSync(join(prediction,'request.json')));
 const shift=first-req.first;
 const cfg={w:req.w,h:req.h,first,last:req.last+shift,origin:req.origin+shift};
 const rows=name=>fs.readFileSync(join(prediction,name+'.ndjson'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 const samples=rows('samples'),layers=rows('layers');
 assert.equal(samples.length,layers.length);
 const draft=P.draft(cfg);
 for(const [i,s] of samples.entries()){
  assert.equal(layers[i][0],s[0]);
  draft.add([s[0]+shift,...s.slice(1)],undefined,layers[i][1])
 }
 const track=draft.finish();
 for(const [i,f] of track.refine.frames.entries()){
  assert.deepEqual(R.output(track,track.refine,f),track.samples[i])
 }
 const ui=await editor(t,1512,920);
 const {page,el,click,key,ready,load,save,evaluate,jump}=ui;
 const remote=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 await el('#files').setInputFiles(media);await ready();
 if(await el('#mediaDone').isVisible())throw Error(await el('#dialog').innerText());
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 const meta=await evaluate(({cfg,fps})=>{
  const c=doc.clips[0],a=pool[8],video=a.kind==='video';
  if(a.width!==cfg.w||a.height!==cfg.h||video&&(a.fps!==fps||a.nativeFrames<=cfg.last))
   throw Error('媒体规格不匹配');
  const rate=video?a.fps/30:1;
  if(video){
   c.sourceIn=cfg.first/rate;c.d=(cfg.last-cfg.first+1)/rate;
   if(!Number.isInteger(c.sourceIn)||!Number.isInteger(c.d))throw Error('源片段未对齐到工程帧')
  }
  render();
  return {timeline:Math.floor((cfg.origin-cfg.first)/rate),anchor:cfg.origin,d:c.d}
 },{cfg,fps:req.fps});
 await jump(meta.timeline);
 const before=await evaluate(()=>JSON.stringify(doc));
 const lane=await evaluate(({track,origin})=>{
  const ref=EditModel.item(doc,{lane:'v',id:doc.clips[0].id});
  const result=Precision.layer(doc,ref,track,origin,LaneUI.layout());
  if(result.error)throw Error(result.error);
  if(!validate(result.doc,ProjectFile.describe(pool)))throw Error('无效工程');
  mutate(()=>{doc=result.doc},result.item.lane);
  return result.item.lane
 },{track,origin:cfg.origin});
 const check=async()=>{
  const saved=await evaluate(lane=>Tracks.active(doc,lane,f)?.source.mask.track,lane);
  assert.ok(saved&&saved.samples.length===samples.length);
  assert.ok(JSON.stringify(saved)===JSON.stringify(track),'工程中有帧号、层或透明度丢失')
 };
 await check();await key('Control+z');
 assert.ok(await evaluate(()=>JSON.stringify(doc))===before);
 await key('Control+Shift+z');await check();
 const file=await save();
 await page.reload();await load(file);await jump(meta.timeline);await check();
 await compare(ui,meta.timeline);
 assert.deepEqual(remote,[]);
 t.diagnostic(JSON.stringify({...meta,lane,bytes:fs.statSync(file).size,frames:samples.length,visible:track.refine.visible}));
 if(output){
  fs.mkdirSync(dirname(output),{recursive:true});
  fs.copyFileSync(file,output,fs.constants.COPYFILE_EXCL)
 }
});
