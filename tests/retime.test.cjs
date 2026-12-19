const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js'),T=require('../ui/src/tracks.js');
const R=require('../ui/src/time-map.js'),Mixer=require('../ui/src/mixer.js'),media=require('../ui/src/media.js');
const ref={lane:'v',id:1};
function sample(){
 const video={name:'60',kind:'video',type:'video/quicktime',bytes:100,frames:40,fps:60,nativeFrames:80,
  audio:{rate:48000,pcm:[Float32Array.from({length:64000},(_,i)=>i/64000)]}};
 const doc=M.seed(),assets=[...Array(8).fill({}),video];
 doc.clips=[{...doc.clips[0],asset:8,sourceIn:0,d:40,keys:{},title:'',fx:''}];
 Object.assign(doc,{marks:[],practice:false,schema:'rift-ui/0.5.10'});
 return {doc,assets,video}
}
test('恒定 60 fps 整段检测、半帧采样、半速与倒放音频',()=>{
 const times=Array.from({length:80},(_,i)=>Math.round(i/60*1000)/1000);
 assert.deepEqual(media.probeRate(times.slice().reverse(),80/60),{fps:60,frames:40,nativeFrames:80,origin:0});
 assert.throws(()=>media.probeRate(times.filter((_,i)=>i!==12),80/60));
 const {doc,assets,video}=sample();
 for(const [x,y,first,last,src,step] of [[0,20,0,39,0,.5],[40,0,79,1,63999,-1],[0,40,0,78,0,1],[39,19,77,38,62399,-.5]]){
  const res=E.remap(doc,ref,assets,R.replace(doc.clips[0],0,40,x,y));
  assert.ok(M.validate(res.doc,[video]));
  const c=res.item.source;
  assert.equal(R.frame(c,0,video),first);assert.equal(R.frame(c,39,video),last);
  const mix=Mixer.plan(res.doc,assets),all=Mixer.samples(mix,0,40)[0];
  for(let i=0;i<64000;i+=213)assert.ok(Math.abs(all[i]-(src+i*step)/64000)<1e-6);
  assert.deepEqual(Mixer.samples(mix,10,8)[0],all.slice(16000,28800))
 }
});
test('局部变速、曲线变速和倒放在分割、裁剪、提取原声后保持时间与锁',()=>{
 const {doc,assets,video}=sample();
 const before=structuredClone(doc);
 const first=E.remap(doc,ref,assets,R.replace(doc.clips[0],5,25,4,30,'smooth'));
 const audio=E.extract(first.doc,assets,1);assert.ok(T.mirrors(first.item.source,audio.item.source));
 const map=R.replace(first.item.source,29,39,35,22,'out');
 const next=E.remap(audio.doc,ref,assets,map);
 assert.deepEqual(next.doc.parts[0].time,map);
 const check=(c,i,j)=>assert.deepEqual(R.frame(c,j,video),R.frame(next.item.source,i,video));
 const pcm=d=>Mixer.samples(Mixer.plan(d,assets),0,M.span(d))[0];
 const all=pcm(next.doc);
 for(let cut=3;cut<=37;cut++){
  const split=structuredClone(next.doc),right=M.cutClip(split,cut,2);
  assert.ok(right);assert.ok(M.validate(split,[video]));assert.ok(T.mirrors(right,split.parts[1]));
  for(let f=0;f<40;f++)check(f<cut?split.clips[0]:right,f,f<cut?f:f-cut);
  const mixed=pcm(split);
  for(let n=0;n<mixed.length;n+=317)assert.ok(Math.abs(mixed[n]-all[n])<1e-5,'audio '+n+' cut '+cut);
  const trim=E.trim(next.doc,ref,cut,0,assets);
  assert.ok(M.validate(trim.doc,[video]));
  for(let f=cut;f<40;f++)check(trim.item.source,f,f-cut)
 }
 audio.doc.lock={a1:true};assert.ok(E.remap(audio.doc,ref,assets,map).error);
 assert.deepEqual(doc,before)
});
test('定格包含最后一帧，不挪动标记、配乐，拒绝无效映射',()=>{
 const {doc,assets,video}=sample();
 doc.marks=[30];
 const initial=E.add(doc,assets,8,'a1',0).doc;
 const before=structuredClone(initial);
 for(const frame of [12,38,39]){
  const res=E.freeze(initial,ref,frame,assets,T.layout(initial,true,true));
  assert.ok(M.validate(res.doc,[video]));
  assert.equal(res.item.d,40-frame);
  assert.equal(res.item.source.time.freeze,frame);
  assert.equal(M.span(res.doc),40);
  assert.deepEqual(res.doc.marks,[30]);assert.deepEqual(res.doc.parts[0],before.parts[0]);
  assert.equal(Mixer.plan(res.doc,assets).parts.length,2);
  res.item.source.gain=1;assert.equal(M.validate(res.doc,[video]),false)
 }
 for(const map of [{v:2,freeze:3},{v:1,spans:[R.segment(0,39,0,39)]},R.replace(doc.clips[0],0,40,0,41),R.replace(doc.clips[0],0,40,0,20,'bad')]){
  assert.ok(E.remap(initial,ref,assets,map).error)
 }
 assert.deepEqual(initial,before)
});

test('整段改速与完全对齐的分离原声同步伸缩，变速后再分割',()=>{
 const {doc,assets,video}=sample();
 const src=E.extract(doc,assets,1).doc;
 for(const d of [20,80]){
  const mapped=E.remap(src,ref,assets,{v:1,spans:[R.segment(0,d,0,40)]},d).doc;
  assert.equal(M.span(mapped),d);assert.equal(mapped.parts[0].d,d);assert.ok(M.validate(mapped,[video]));
  assert.equal(R.frame(mapped.clips[0],d/2,video),40);
  assert.ok(M.cutClip(mapped,8,2));assert.ok(M.validate(mapped,[video]));
  assert.equal(mapped.parts[1].d,d-8)
 }
});
