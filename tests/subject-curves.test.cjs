const test=require('node:test');
const assert=require('node:assert/strict');
const FX=require('../ui/src/scene-fx.js');
const SC=require('../ui/src/subject-curves.js');
const Curves=require('../ui/src/curves.js');

test('主体曲线沿用特效时间，首尾和单帧也保留落点',()=>{
 for(const [kind,{axis,peak}] of Object.entries(SC.looks)){
  for(const d of [1,2,3,120])for(const at of [0,Math.floor(d/2),d-1]){
   const e=SC.pulse(kind,at,d);
   assert.ok(FX.validEffect(e));assert.equal(FX.at(e,axis,at),peak);
   assert.ok(e.keys[axis].every(([t])=>t>=0&&t<d));
   if(at>0)assert.equal(FX.at(e,axis,0),0);
   if(at<d-1)assert.equal(FX.at(e,axis,d-1),0)
  }
 }
 assert.throws(()=>SC.pulse('outer',-1,60));
 assert.throws(()=>SC.pulse('outer',60,60));
 assert.throws(()=>SC.pulse('bars',1,60))
});

test('主体曲线不覆盖前一拍，裁剪后移动不能越界或和片外点相撞',()=>{
 const e=SC.pulse('outer',54,120);
 assert.deepEqual(e.keys.amount.map(p=>p[0]),[50,54,64]);
 const next=SC.pulse('outer',70,120,e);
 assert.deepEqual(next.keys.amount.slice(0,3),e.keys.amount);
 assert.equal(e.keys.amount.length,3);
 assert.throws(()=>SC.pulse('outer',64,120,e));
 const cut=FX.shift({mix:{effects:[e]}},52).mix.effects[0];
 assert.equal(FX.at(cut,'amount',2),95);
 const left=SC.move(cut,'amount',1,-100,-102,6);
 const right=SC.move(cut,'amount',1,200,30,6);
 assert.deepEqual(left.keys.amount[1].slice(0,2),[52,0]);
 assert.deepEqual(right.keys.amount[1].slice(0,2),[57,100]);
 assert.equal(SC.move(e,'amount',1,40,0,120).keys.amount[1][0],63);
 assert.throws(()=>SC.move(cut,'amount',0,1,1,6));
 assert.ok(FX.validEffect(left)&&FX.validEffect(right))
});

test('按播放头保存与套用特效，不携带蒙版，不泄漏共享引用，不替换其他特效',()=>{
 const e=SC.pulse('outer',54,120),outline=SC.pulse('outline',57,120);
 Curves.handle(e.keys.amount,1,'out',58,42,'linear',0,100);
 const grade=FX.create('grade'),muted={...SC.pulse('fill',54,120),enabled:false};
 const item=SC.capture([grade,e,muted,outline],54,120,'亮边');
 assert.equal(item.effects.length,2);
 const source=[grade],applied=SC.apply(source,JSON.parse(JSON.stringify(item)),10,90);
 assert.equal(source.length,1);assert.deepEqual(applied[0],grade);
 for(let i=0;i<30;i++){
  assert.deepEqual(FX.values(applied[1],i),FX.values(e,i+44));
  assert.deepEqual(FX.values(applied[2],i),FX.values(outline,i+44))
 }
 applied[1].keys.amount[1][1]=3;
 assert.equal(item.effects[0].keys.amount[1][1],95);
 assert.equal(e.keys.amount[1][1],95);
 for(const bad of [{schema:'bad'},{effects:[grade]},{effects:[muted]},{effects:[null]},{effects:[{...e,mask:{}}]},{asset:1},{name:''}]){
  assert.equal(SC.valid({...item,...bad}),false);assert.throws(()=>SC.apply([], {...item,...bad},3,90))
 }
 assert.throws(()=>SC.apply(Array(23).fill(grade),item,0,90));
 assert.throws(()=>SC.capture([grade],10,90,'空'));
 assert.throws(()=>SC.apply([],item,90,90))
});
