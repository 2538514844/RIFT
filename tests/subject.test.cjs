const test=require('node:test');
const assert=require('node:assert/strict');
const {suggest,correct,pixels}=require('../ui/src/local-cut.js');
const {card,metrics}=require('./subject-card.cjs');
const MaskModel=require('../ui/src/mask.js');
test('拖一次框提取不同颜色，方块腿缝、杯柄和贴近干扰物仍在轮廓外',t=>{
 for(const kind of ['block','cup']){
  const {pixels:data,w,h,truth}=card(kind);
  const a=suggest(data,w,h,kind==='block'?[.34,.04,.66,.97]:[.258,.15,.75,.86]);
  assert.ok(MaskModel.validRegion(a));
  const {iou,selected}=metrics(a,truth);
  assert.ok(iou>.97,kind+' IoU '+iou);
  assert.equal(selected[kind==='block'?165*w+192:110*w+244],0);
  assert.equal(selected[kind==='block'?165*w+175:110*w+270],1);
  const point=kind==='block'?[[303/w,76/h]]:[[97/w,120/h]];
  const add=correct(data,a,point,true);
  const remove=correct(data,add,point,false);
  assert.ok(pixels(add).reduce((a,b)=>a+b)>pixels(a).reduce((a,b)=>a+b));
  assert.deepEqual(pixels(remove),selected);
  t.diagnostic(kind+' 一次框选 IoU '+iou.toFixed(4))
 }
});
test('没有可辨前景时拒绝生成矩形蒙版，检查范围和模型输出大小',()=>{
 const data=new Uint8Array(80*80*4).fill(255);
 assert.throws(()=>suggest(data,80,80,[.1,.1,.9,.9]),/边界/);
 assert.throws(()=>suggest(data,80,80,[.1,.1,.12,.12]),/框/);
 assert.throws(()=>suggest(data,80,80,[0,0,1,1],new Uint8Array(500)),/范围/)
});
