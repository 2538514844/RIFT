const test=require('node:test');
const assert=require('node:assert/strict');
const {neighbours,rank,predict}=require('../ui/src/motion-cut.js');
const {region}=require('../ui/src/local-cut.js');
const {image,w,h}=require('./tracking-card.cjs');
const {metrics}=require('./subject-card.cjs');

test('按原生时间采样，起止点和短视频不越界，静止或切镜不增加运动蒙版',()=>{
 assert.deepEqual(neighbours(192,60,72),[60,66,78,84]);
 assert.deepEqual(neighbours(96,30,36),[30,33,39,42]);
 for(const n of [0,71]){
  const a=neighbours(72,60,n);
  assert.equal(a.length,4);assert.ok(a.every(t=>t!==n&&t>=0&&t<72))
 }
 assert.deepEqual(neighbours(1,30,0),[]);
 const {data}=image(36);
 assert.equal(predict(data,w,h,[data,data,data,data]),undefined);
 const white=new Uint8ClampedArray(data.length).fill(255);
 assert.equal(predict(data,w,h,[white,white]),undefined);
 assert.equal(predict(data,w,h,[data,new Uint8Array(4)]),undefined)
});
test('离线运动候选恢复多色身体，保留独立小目标，近似重合时只显示一个',t=>{
 const {data,alpha}=image(36);
 const moving=predict(data,w,h,neighbours(72,60,36).map(n=>image(n).data));
 assert.ok(moving);
 const {iou}=metrics(moving,alpha);
 t.diagnostic('独立运动 IoU '+iou.toFixed(4));
 assert.ok(iou>.68);
 const dot=new Uint8Array(w*h);
 for(let y=45;y<75;y++)dot.fill(1,y*w+20,y*w+52);
 const small=region(w,h,dot);
 assert.deepEqual(rank(moving,moving).map(v=>v.name),['整图']);
 assert.deepEqual(rank(small,moving).map(v=>v.name),['运动','整图']);
 assert.deepEqual(rank(moving,small).map(v=>v.name),['整图','运动']);
 assert.deepEqual(rank(null,moving),[{name:'运动',region:moving}]);
 assert.deepEqual(rank(null,null),[])
});
