const test=require('node:test');
const assert=require('node:assert/strict');
const {checkRate}=require('../ui/src/media.js');
const {seed,validate}=require('../ui/src/model.js');
const Tracks=require('../ui/src/tracks.js');
test('按显示时间检查整个视频，允许 B 帧和毫秒舍入，拒绝漏帧、重复及可变速',()=>{
 const times=Array.from({length:360},(_,i)=>Math.round(i/30*1000)/1000+.007);
 assert.equal(checkRate(times.slice().reverse(),12.007),.007);
 for(const t of [times.slice(0,359),times.map((v,i)=>i===290?v+.002:v),times.map((v,i)=>i===12?times[11]:v),times.map((v,i)=>i/29.97)]){
  assert.throws(()=>checkRate(t,12.007),/30 fps/)
 }
});
test('素材元数据必须与工程版本、时长和片段类型一致，移动不降级',()=>{
 const doc=seed(),asset={kind:'video',name:'test',type:'video/mp4',frames:120,bytes:1024};
 doc.clips[3].asset=8;doc.clips[3].sourceIn=0;
 assert.equal(validate(doc,[asset]),false);
 doc.schema='rift-ui/0.5';
 assert.ok(validate(doc,[asset]));
 doc.clips[3].sourceIn=1;assert.equal(validate(doc,[asset]),false);
 doc.clips[3].sourceIn=0;
 for(const fields of [{frames:119},{frames:NaN},{bytes:0},{bytes:1.5},{kind:'audio'},{kind:'text'},{type:[]}]){
  assert.equal(validate(doc,[{...asset,...fields}]),false)
 }
 assert.equal(Tracks.place(doc,{lane:'t',id:1},15).doc.schema,doc.schema)
});
