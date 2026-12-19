const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js');
const L=require('../ui/src/layers.js'),G=require('../ui/src/geometry.js');
const K=require('../ui/src/keyframes.js');
const clone=structuredClone,assets=Array(8).fill({});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b);
function original(mode){
 const doc=M.seed(),c=doc.clips[3];
 if(mode){
  doc.schema=L.version;
  c.keys.x=[[0,0,{mode}],[30,96,{mode:'bezier',out:[.82,72]}],[69,-55,{in:[.8,-175],mode:'hold'}],[92,10,{mode:'out'}],[119,-50]]
 }
 return doc
}
test('分割与重复双端裁剪保留每帧运动，包括旧平滑、保持和过冲段',()=>{
 for(const mode of [null,'in','linear','over','back','smooth','out','hold']){
  const doc=original(mode),c=doc.clips[3];
  for(let cut=3;cut<=117;cut++){
   const split=clone(doc),right=M.cutClip(split,225+cut,81);
   assert.ok(right);assert.ok(M.validate(JSON.parse(JSON.stringify(split)),[]));
   for(let f=0;f<120;f++)near(M.at(c,'x',f),M.at(f<cut?split.clips[3]:right,'x',f<cut?f:f-cut));
   const cropped=E.trim(doc,{lane:'v',id:4},cut,0,assets);
   if(cut>110)continue;
   const again=E.trim(cropped.doc,{lane:'v',id:4},2,-3,assets);
   assert.ok(M.validate(again.doc,[]));
   for(let f=0;f<again.item.d;f++)near(M.at(c,'x',cut+2+f),M.at(again.item.source,'x',f))
  }
  assert.deepEqual(doc,original(mode))
 }
});
test('逐段插值、手柄、选择移动、校验和工具路径',()=>{
 const doc=original('hold'),c=doc.clips[3];
 assert.equal(M.at(c,'x',29.99),0);assert.equal(M.at(c,'x',30),96);
 assert.ok(M.at(c,'x',35)>96);
 const moved=K.preview(doc,{clipId:4,start:30,end:70,axes:['x']},3);
 assert.deepEqual(moved.clip.keys.x[1],[33,...c.keys.x[1].slice(1)]);
 for(const bad of [{mode:'junk'},{in:[-.1,1]},{out:[2,0]},{out:[0,Infinity]},{linked:'true'},{code:'bad'}]){
  const broken=clone(doc);broken.clips[3].keys.x[0][2]=bad;
  assert.equal(M.validate(broken,[]),false)
 }
});
test('锚点像素在缩放、旋转、翻转和运镜下保持固定',()=>{
 for(const flipX of [true,false]){
  const p={scale:122,rot:72,anchorX:-300,anchorY:140,flipX};
  const b=G.picture({kind:'video'},{pose:p},{...G.defaults,scale:125,rot:-30});
  const pivot=G.point(b,p.anchorX*1.525,p.anchorY*1.525);
  near(pivot.x,-300);near(pivot.y,140)
 }
});
