const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../ui/src/tracks.js'),Edit=require('../ui/src/edit-model.js');
const {seed,validate}=require('../ui/src/model.js');
const Mixer=require('../ui/src/mixer.js'),Time=require('../ui/src/time-scale.js');
const create=()=>{
 let d=seed();
 for(const kind of ['video','video','video','text','text','audio','audio','audio']){
  const result=T.manage(d,T.layout(d),'add',kind);
  assert.ok(result.doc);d=result.doc
 }
 return d
};
test('视频、文字、音乐可重叠，同类转轨与改名无副作用，锁、移除和非法轨道被拦截',()=>{
 const d=create();
 assert.deepEqual(d.lanes.video,['ov','ov2','ov3']);
 assert.deepEqual(d.lanes.audio,['a1','a2','a3']);
 assert.deepEqual(d.lanes.text,['t','t2','t3']);
 assert.ok(validate(d,[]));
 const before=structuredClone(d);
 const a=Edit.add(d,[{},{}],1,'ov2',0),b=Edit.add(a.doc,[{},{}],0,'ov3',0);
 assert.ok(validate(b.doc,[]));
 assert.equal(b.item.start,0);
 assert.ok(Edit.add(b.doc,[{}],0,'ov2',24).error);
 assert.ok(T.place(b.doc,a.item,0,null,'ov3').error);
 assert.ok(T.place(b.doc,a.item,0,null,'a1').error);
 assert.ok(T.place(b.doc,a.item,0,null,'ov5').error);
 assert.ok(T.manage(b.doc,b.doc.lanes,'remove','ov3').error);
 assert.ok(T.manage(b.doc,b.doc.lanes,'rename','ov2','<invalid>').error);
 const named=T.manage(b.doc,b.doc.lanes,'rename','ov2','手绘').doc;
 const raised=T.manage(named,named.lanes,'up','ov2').doc;
 assert.equal(raised.lanes.video.at(-1),'ov2');assert.equal(T.lanes.label(raised,'ov2'),'手绘');
 const locked={...raised,lock:{ov:true,ov3:true}};
 assert.ok(T.place(locked,a.item,0,null,'ov').error);
 assert.ok(T.manage(locked,locked.lanes,'down','ov2').error);
 const moved=T.place(raised,a.item,10,null,'ov');
 assert.equal(moved.item.lane,'ov');assert.ok(validate(moved.doc,[]));
 const removed=T.manage(moved.doc,moved.doc.lanes,'remove','ov2');
 assert.equal(removed.doc.lanes.names.ov2,undefined);
 assert.ok(validate(removed.doc,[]));assert.deepEqual(d,before);
 const title=T.place(d,{lane:'t',id:1},0,null,'t2');
 assert.equal(title.item.source.title,'夏夜漫游');assert.ok(!title.doc.clips[0].title);
 const sub=Edit.addText(title.doc,'t3',3,'另一行');
 assert.ok(validate(sub.doc,[]));
 assert.equal(T.active(sub.doc,'t2',3).source.title,'夏夜漫游');
 for(const patch of [{video:['ov2','ov2']},{video:['ov4']},{text:[]},{audio:['a17']},{names:{ov7:'失效'}},{text:null},{audio:['ov']}])
  assert.equal(validate({...b.doc,lanes:{...b.doc.lanes,...patch}},[]),false)
});
test('三条声音相加、隐藏与分离原声位置',()=>{
 const asset={name:'a',kind:'audio',type:'audio/wav',bytes:8,frames:40};
 const pool=Array(8).fill({}).concat({...asset,audio:{pcm:[new Float32Array(40*1600).fill(.25)],rate:48000}});
 let d={...create(),practice:false};
 for(const lane of d.lanes.audio)d=Edit.add(d,pool,8,lane,30).doc;
 assert.ok(validate(d,[asset]));
 const sample=frame=>Mixer.samples(Mixer.plan(d,pool),frame,1)[0][0];
 assert.equal(sample(29),0);assert.equal(sample(30),.75);
 d.hide.a3=true;assert.equal(sample(30),.5);assert.equal(sample(70),0);
 d.parts[0].gain=50;assert.equal(sample(30),.375)
});
test('逐帧缩放级别、鼠标锚点和长时间轴局部刻度',()=>{
 for(const frames of [30,720,18000]){
  const width=1216,max=Time.maximum(frames,width);
  assert.ok(max*width/frames>=28);
  assert.equal(Time.value(1,max),0);assert.equal(Time.value(max,max),1000);
  assert.equal(Time.ratio(1000,max),max);
  const x=Time.anchor(width,0,1,max,.25,500);
  assert.equal(500*max-x,500);
  const ticks=Time.ticks(frames,width*max,x,width);
  assert.ok(ticks.length<120);
  assert.ok(ticks.every(({n},i)=>Number.isInteger(n)&&(!i||n===ticks[i-1].n+1)))
 }
});

test('标题独立分割不会连带剪断画面。复制到新轨道保留绑定和参数，副本互不修改',()=>{
 const d=seed(),initial=structuredClone(d);
 const split=Edit.splitPart(d,{lane:'t',id:1},45);
 assert.equal(split.item.d,45);assert.equal(split.item.start,45);
 assert.equal(split.doc.clips[0].d,90);assert.equal(split.doc.parts[0].title,'夏夜漫游');
 assert.ok(validate(split.doc,[]));assert.deepEqual(d,initial);
 const duplicate=Edit.duplicate(split.doc,split.item,T.layout(split.doc));
 assert.equal(duplicate.item.start,45);assert.equal(duplicate.item.lane,'t2');
 assert.equal(duplicate.item.bind,1);assert.ok(validate(duplicate.doc,[]));
 const picture=Edit.duplicate(d,{lane:'v',id:4},T.layout(d));
 assert.equal(picture.item.start,225);assert.equal(picture.item.bind,4);
 assert.ok(validate(picture.doc,[]));
 const layer=Edit.duplicate(picture.doc,picture.item,T.layout(picture.doc));
 layer.item.source.pose.rot=55;
 assert.equal(picture.item.source.pose.rot,undefined);assert.ok(validate(layer.doc,[]))
});
