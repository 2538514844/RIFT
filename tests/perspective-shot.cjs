// Apply one measured wall placement through the offline editor. Keep the input untouched.
const {editor}=require('./browser.cjs');
const fs=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');

function unpack(file){
 const bytes=fs.readFileSync(file),end=11+bytes.readUInt32LE(7);
 return {header:JSON.parse(bytes.subarray(11,end)),payload:bytes.subarray(end)}
}
function check(before,after){
 const a=unpack(before),b=unpack(after);
 const layout=h=>h.doc.parts.find(p=>p.anchor25).anchor25.layout;
 assert.ok(a.payload.equals(b.payload),'素材或蒙版发生变化');
 assert.notDeepEqual(layout(a.header).plane,layout(b.header).plane);
 for(const {header} of [a,b])delete layout(header).plane;
 assert.deepEqual(a.header,b.header);
 console.log('Only layout.plane changed. Payload bytes identical:',a.payload.length)
}
(async()=>{
 let done;
 const [source,spec,prefix]=process.argv.slice(2).map(s=>resolve(s));
 const placement=JSON.parse(fs.readFileSync(spec));
 assert.ok(!fs.existsSync(prefix+'.rift')&&!fs.existsSync(prefix+'.mp4'),'输出路径已存在');
 try{
  const ui=await editor({after:fn=>done=fn},1440,900);
  const {page,load,click,evaluate,jump,el}=ui;
  page.setDefaultTimeout(40000);
  await load(source);await click('.clip.caption');await jump(placement.timeline);
  await evaluate(async({corners,reference})=>{
   const p=Tracks.find(doc,trackUI.selection),b=p.source.anchor25;
   if(doc.lock[p.lane]||doc.hide[p.lane]||b.mode!=='plane'||Anchor25.active(b).manual.length||
      AnchorRender.current(doc,f,pool,b).frame!==reference||Anchor25.active(b).reference!==reference)
    throw Error('当前选择或参考帧不符');
   const next=Anchor25.place(b,reference,{corners});
   if(!next||!Anchor25.valid(next,pool[b.asset]))throw Error('四角无效');
   const parts=doc.parts.map(item=>item===p.source?{...item,anchor25:next}:item);
   if(!mutate(()=>{doc={...doc,parts};raw=false},p.lane))throw Error('不能修改当前轨道');
   await previewFrames.ready()
  },placement);
  const snapshot=()=>evaluate(()=>canvas.toDataURL());
  const expected=await snapshot();
  fs.copyFileSync(await ui.save(),prefix+'.rift',fs.constants.COPYFILE_EXCL);
  check(source,prefix+'.rift');
  await load(prefix+'.rift');await click('.clip.caption');await jump(placement.timeline);
  assert.ok(await snapshot()===expected,'重开画面不符');
  console.log('Reload pixel-identical. Exporting.');
  await click('#export');
  assert.equal(await el('#movieSize').inputValue(),'1080');
  assert.equal(await el('#movieQuality').inputValue(),'high');
  assert.ok(await el('#movieAudio').isChecked());
  const start=Date.now();
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:300000}),click('#makeMovie')]);
  await file.saveAs(prefix+'.mp4');
  console.log(prefix,fs.statSync(prefix+'.mp4').size,(Date.now()-start)/1000,'s')
 }finally{if(done)await done()}
})().catch(e=>{console.error(e);process.exitCode=1});
