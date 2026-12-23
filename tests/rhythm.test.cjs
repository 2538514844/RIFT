const test=require('node:test');
const assert=require('node:assert/strict');
const {seed,span,validate,cutClip}=require('../ui/src/model.js');
const R=require('../ui/src/rhythm.js'),C=require('../ui/src/curves.js');
const T=require('../ui/src/tracks.js'),E=require('../ui/src/edit-model.js');
const add=(doc,kind,at)=>R.edit(doc,span(doc),null,R.create(kind,at));

test('音乐卡点 · 两种预设在绝对工程帧叠加，跨切点并在尾帧复原',()=>{
 const source=seed(),shake=add(source,'shake',89),doc=add(shake,'black',86);
 assert.equal(source.rhythm,undefined);
 assert.ok(validate(source,[])&&validate(doc,[]));
 assert.equal(doc.clips,source.clips);assert.equal(doc.marks,source.marks);
 assert.equal(doc.rhythm.hits[1],shake.rhythm.hits[0]);
 assert.equal(R.sample(doc,85),undefined);assert.equal(R.sample(doc,86),undefined);
 assert.equal(R.sample(doc,89).shake,85);
 assert.equal(R.sample(doc,91).black,100);
 for(let t=87;t<=91;t++)assert.ok(R.sample(doc,t).black>(R.sample(doc,t-1)?.black??0));
 for(let t=92;t<=99;t++)assert.ok((R.sample(doc,t)?.black??0)<R.sample(doc,t-1).black);
 assert.equal(R.sample(doc,100),undefined);
 const before=Array.from({length:span(doc)},(_,i)=>R.sample(doc,i));
 assert.ok(cutClip(doc,93,30));assert.ok(validate(doc,[]));
 assert.deepEqual(Array.from({length:span(doc)},(_,i)=>R.sample(doc,i)),before);
 const again=add(doc,'shake',91);
 assert.equal(R.sample(again,91).time,0);
 assert.equal(R.sample(again,91).black,100);
 assert.throws(()=>add(again,'shake',91),/已有/);
 assert.equal(R.list(again).length,3)
});

test('音乐卡点 · 曲线、手柄、增删点、拉伸、移动、复用和锁',()=>{
 const doc=add(seed(),'black',30),hit=R.list(doc)[0];
 const a=R.key(hit,3,47);
 assert.equal(R.amount(a,3),47);assert.equal(a.points.length,4);
 assert.deepEqual(R.key(a,3),hit);
 assert.throws(()=>R.key(hit,0),/首尾/);assert.throws(()=>R.key(hit,13),/首尾/);
 const b=R.key(hit,5,80);assert.equal(R.amount(b,5),80);
 assert.equal(R.amount(hit,5),100);
 const moved=R.resize(b,26);
 assert.deepEqual(moved.points.map(p=>p[0]),[0,10,26]);
 C.handle(moved.points,1,'in',7,53,'linear',0,100);
 assert.equal(moved.points[0][2].mode,'bezier');
 const next=R.edit(doc,span(doc),hit,{...moved,at:0});
 assert.ok(validate(next,[]));
 assert.equal(R.sample(next,6).black,C.sample(moved.points,6,'linear',0,0,100));
 assert.equal(R.amount(moved,26),0);assert.equal(R.amount(moved,27),0);
 const preset=R.preset(moved),other=R.create('black',40,preset);
 preset.points[1][1]=0;
 assert.equal(other.points[1][1],80);assert.equal(R.amount(moved,10),80);
 assert.throws(()=>R.edit(next,span(next),hit,null),/重新/);
 const empty=R.edit(next,span(next),R.list(next)[0],null);
 assert.equal(empty.rhythm,undefined);assert.ok(validate(empty,[]));
 for(const field of ['lock','hide']){
  const locked={...doc,[field]:{rhythm:true}};
  assert.throws(()=>add(locked,'shake',45),/解锁/);
  assert.throws(()=>R.edit(locked,span(doc),hit,null),/解锁/);
  assert.equal(!!R.sample(locked,35),field==='lock')
 }
});

test('音乐卡点 · 校验版本、顺序、边界和损坏数据，缩短工程不留下越界拍点',()=>{
 const doc=add(add(seed(),'shake',0),'black',719);
 assert.ok(validate(doc,[]));
 assert.ok(validate(JSON.parse(JSON.stringify(doc)),[]));
 assert.throws(()=>add(doc,'shake',720));
 assert.throws(()=>R.resize(R.list(doc)[1],1));
 assert.equal(validate({...doc,schema:'rift-ui/0.1'},[]),false);
 for(const change of [
  r=>r.v++,r=>r.extra=1,r=>r.hits=[],r=>r.hits.reverse(),r=>r.hits.push(r.hits[1]),
  r=>r.hits[1]=null,r=>r.hits[1].at=720,r=>r.hits[0].frequency=Infinity,r=>r.hits[0].frequency=-1,
  r=>r.hits[0].kind='constructor',r=>r.hits[1].frequency=2,r=>r.hits[0].points[0][0]=1,
  r=>r.hits[0].points[1][0]=0,r=>r.hits[0].points[2][0]=301,r=>r.hits[1].points[0][1]=101,
  r=>r.hits[1].points[0][2]={mode:'bad'},r=>r.hits[1].points[1][2]={in:[1,110]}
 ]){
  const copy=structuredClone(doc);change(copy.rhythm);assert.equal(validate(copy,[]),false,String(change))
 }
 assert.match(E.trim(doc,{lane:'v',id:8},0,-1,Array(8).fill({})).error,/音乐卡点/);
 const shortened=T.removeVideo(doc,8).doc;
 assert.ok(validate(shortened,[]));assert.equal(R.list(shortened).length,1);
 doc.lock.rhythm=true;assert.match(T.removeVideo(doc,8).error,/音乐卡点/);
 assert.equal(R.list(doc).length,2)
});

test('音乐卡点 · 片尾压缩、重叠取强值和长工程随机定位',()=>{
 const hits=[];
 for(let i=0;i<4500;i++)hits.push(R.create(i%2?'shake':'black',i*4));
 const doc={...seed(),schema:'rift-ui/0.6-edit',rhythm:{v:1,hits}};
 doc.clips[0].d+=18000-span(doc);assert.ok(validate(doc,[]));
 for(const f of [0,5,9,119,124,1111,9034,17999,13,1]){
  for(const kind of ['black','shake']){
   const expected=Math.max(0,...hits.filter(h=>h.kind===kind).map(h=>R.amount(h,f-h.at)));
   assert.equal(R.sample(doc,f)?.[kind]||0,expected)
  }
 }
 const last=R.create('black',717,undefined,720);
 assert.deepEqual(last.points.map(p=>p.slice(0,2)),[[0,0],[1,100],[2,0]]);
 assert.throws(()=>R.create('black',718,undefined,720),/片尾/);
 assert.equal(R.amount(R.create('shake',719,undefined,720),0),85);
 assert.equal(R.duration(R.defaults.black),13)
});

test('音乐卡点 · 慢放调度换算设备时间与缓冲偏移，连续块无缝衔接',()=>{
 const vm=require('node:vm'),source=require('node:fs').readFileSync(require.resolve('../ui/src/audio.js'),'utf8');
 for(const speed of [1,.5,.1]){
  const starts=[],blocks=[];
  let device;
  class AudioContext{
   constructor(){device=this;this.state='running';this.currentTime=10}
   createGain(){return {gain:{},connect(){}}}
   resume(){}
   createBuffer(n,size,rate){return {duration:size/rate,copyToChannel(){}}}
   createBufferSource(){return {playbackRate:{},connect(){},stop(){},disconnect(){},
    start(when,skip){starts.push({when,skip,speed:this.playbackRate.value,d:this.buffer.duration})}}}
  }
  const Mixer={plan:()=>({}),perFrame:1600,rate:48000,samples(m,f,count){blocks.push([f,count]);return [[]]}};
  const music=vm.runInNewContext(source+'\nMusic',{AudioContext,Mixer,FPS:30,console});
  assert.ok(music.play(12,.6,{},[],49,speed));
  device.currentTime=10.025+.5/speed+.1;music.elapsed();
  device.currentTime=10.025+1/speed+.2;music.elapsed();
  assert.deepEqual(blocks,[[12,15],[27,15],[42,7]]);
  assert.equal(starts.length,3);
  assert.ok(starts.every(p=>p.speed===speed));
  for(let i=1;i<3;i++)assert.ok(Math.abs(starts[i-1].when+starts[i-1].d/speed-starts[i].when)<1e-8);
  if(speed<1)assert.ok(Math.abs(starts[1].skip-.1*speed)<1e-8);
  music.stop();assert.equal(music.elapsed(),null)
 }
});
