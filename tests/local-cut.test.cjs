const test=require('node:test');
const assert=require('node:assert/strict');
const {fit}=require('../ui/src/local-cut.js');
const {card,metrics}=require('./subject-card.cjs');
const Mask=require('../ui/src/mask.js');
test('本机图割按颜色学习前景与排除点，保留不连通的同色部件和杯柄空洞',t=>{
 for(const kind of ['block','cup']){
  const {pixels,truth,w,h}=card(kind),pts=[];
  const point=(x,y,v)=>{
   pts.push([x/w,y/h,v]);const result=fit(pixels,w,h,pts);
   assert.ok(Mask.validRegion(result));
   return metrics(result,truth)
  };
  const initial=point(191,120,true);
  const added=kind==='block'?point(176,165,true):point(165,60,true);
  const corrected=kind==='block'?point(303,76,false):point(97,120,false);
  assert.ok(corrected.iou>.98);
  assert.ok(corrected.iou>initial.iou);
  if(kind==='cup'){
   assert.equal(corrected.selected[110*w+244],0);assert.equal(corrected.selected[110*w+270],1);
   assert.equal(added.selected[120*w+97],1);assert.equal(corrected.selected[120*w+97],0)
  }else{
   assert.equal(corrected.selected[165*w+192],0);
   assert.equal(corrected.selected[76*w+303],0);assert.equal(corrected.selected[105*w+151],1)
  }
  t.diagnostic(kind+' IoU '+[initial,added,corrected].map(m=>m.iou.toFixed(4)).join(' → '));
  assert.throws(()=>fit(pixels,w,h,[[.5,.5,false]]),/前景/)
 }
});
