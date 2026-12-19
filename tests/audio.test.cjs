const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../ui/src/tracks.js');
const E=require('../ui/src/edit-model.js');
const M=require('../ui/src/mixer.js');
const {seed,validate,cutClip}=require('../ui/src/model.js');
const asset={name:'clock',kind:'video',type:'video/mp4',frames:360,bytes:1000};
const pcm=[new Float32Array(360*1600),new Float32Array(360*1600)];
for(let t=0;t<360;t+=15){pcm[0][1600*t]=.5;pcm[1][1600*t+1]=-.75}
const pool=Array(8).fill({kind:'image'}).concat({...asset,audio:{pcm,rate:48000}});
function project(){
 const doc=seed();doc.schema='rift-ui/0.5';doc.practice=false;doc.marks=[];
 doc.clips=doc.clips.slice(0,1);
 Object.assign(doc.clips[0],{asset:8,sourceIn:0,d:360,keys:{},fx:''});
 return doc
}
test('PCM 样本对齐到原声，修剪和分割后偏移只算一次，分块连续',()=>{
 const original=project(),{doc}=E.trim(original,{id:1,lane:'v'},29,-10,pool);
 cutClip(doc,45,T.nextId(doc));
 const plan=M.plan(doc,pool),[l,r]=M.samples(plan,0,180);
 assert.equal(plan.channels,2);
 for(let i=1;i<180;i+=15){
  assert.equal(l[i*1600],.5);assert.equal(r[i*1600+1],-.75)
 }
 assert.deepEqual(M.samples(plan,30,30)[0],l.slice(48000,96000));
 assert.deepEqual(M.interleave(M.samples(plan,1,1,.5)).slice(0,4),new Float32Array([.25,0,0,-.375]));
 assert.ok(validate(doc,[asset]))
});
test('分离原声后主片静音，绑定的声音不翻倍，可单独拖动、裁剪、调音量',()=>{
 const original=project(),{doc,item}=E.extract(original,pool,1);
 assert.equal(item.bind,1);assert.equal(item.lane,'a1');
 assert.equal(doc.clips[0].gain,0);
 assert.deepEqual(M.samples(M.plan(doc,pool),0,4),M.samples(M.plan(original,pool),0,4));
 const short=E.trim(doc,item,15,-15,pool),shifted=T.place(short.doc,item,5);
 assert.equal(shifted.item.source.sourceIn,15);assert.equal(shifted.item.bind,null);
 const added=E.add(shifted.doc,pool,8,'a2',5);
 assert.equal(added.item.lane,'a2');assert.ok(validate(added.doc,[asset]));
 const [l]=M.samples(M.plan(added.doc,pool),0,30);
 assert.equal(l[5*1600],1);assert.equal(l[0],0);
 added.doc.hide.a2=true;added.doc.parts[0].gain=25;
 assert.equal(M.samples(M.plan(added.doc,pool),5,1)[0][0],.125);
 added.doc.parts[0].gain=300;assert.equal(validate(added.doc,[asset]),false);
 assert.equal(M.envelope(pool[8].audio)[0],.75)
});
test('人工拍点的稳定标识随移动保留，非整帧间隔的 BPM 按绝对时间吸附',()=>{
 const doc=project();
 doc.marks=[{uid:7,bind:null,start:102}];
 const moved=T.place(doc,{lane:'m',id:0},111,1);
 assert.deepEqual(moved.doc.marks,[{uid:7,bind:1,start:111}]);
 doc.tempo={bpm:127,start:5};
 assert.equal(E.snapTo(doc,290,3),Math.round(5+20*1800/127));
 assert.ok(validate(doc,[asset]));
 doc.marks.push({uid:7,bind:null,start:130});assert.ok(!validate(doc,[asset]))
});
