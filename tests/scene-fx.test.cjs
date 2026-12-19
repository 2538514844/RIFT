const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../ui/src/model.js'),T=require('../ui/src/tracks.js'),E=require('../ui/src/edit-model.js');
const FX=require('../ui/src/scene-fx.js');
test('特效数值与颜色遵循局部时间，分割与裁剪不重置动画，标题可独立移动',()=>{
 const original=M.seed(),v={id:1,lane:'v'},t={id:1,lane:'t'};
 let effect=FX.create('bars');
 for(const [k,a,b] of [['color','#000000','#ff2244'],['top',0,40]]){
  effect=FX.put(effect,k,0,a,'key');effect=FX.put(effect,k,80,b,'key')
 }
 assert.equal(FX.at(effect,'top',40),20);assert.equal(FX.at(effect,'color',40),'#801122');
 const main=E.compose(original,v,{effects:[effect],blend:'screen'}).doc;
 const doc=E.compose(main,t,{effects:[effect]}).doc;
 assert.ok(M.validate(doc,[]));assert.deepEqual(original,M.seed());
 const moved=T.place(doc,t,0,null,'t');
 assert.ok(M.validate(moved.doc,[]));assert.deepEqual(moved.item.source.titleMix.effects,[effect]);
 const crop=E.trim(doc,v,5,-4,Array(8).fill({}));
 assert.ok(M.validate(crop.doc,[]));
 assert.equal(FX.at(crop.item.source.mix.effects[0],'top',35),20);
 const split=E.splitPart(doc,t,35);assert.ok(M.validate(split.doc,[]));
 assert.equal(FX.at(split.item.source.titleMix.effects[0],'top',5),20);
 const right=M.cutClip(doc,31,42);assert.ok(M.validate(doc,[]));
 assert.deepEqual(FX.values(right.mix.effects[0],9),FX.values(effect,40));
 assert.deepEqual(FX.values(right.titleMix.effects[0],9),FX.values(effect,40))
});
test('调整层与混合、遮罩引用、轨道顺序和旧工程校验',()=>{
 const doc=M.seed(),p=E.adjustment(doc,T.layout(doc),240,45),id=p.item.lane;
 assert.ok(M.validate(p.doc,[]));assert.equal(p.doc.stack.at(-1),id);
 assert.equal(p.item.source.asset,undefined);assert.equal(E.trim(p.doc,p.item,3,-4,[]).item.d,38);
 const s=E.splitPart(p.doc,p.item,255);assert.ok(M.validate(s.doc,[]));
 const moved=FX.reorder(p.doc,id,-1).doc;
 assert.ok(M.validate(moved,[]));assert.equal(moved.stack.at(-2),id);
 const mix={effects:[FX.create('grade')],matte:{lane:'t',mode:'alpha',only:true}};
 assert.ok(E.compose(moved,p.item,mix).doc);
 for(const bad of [{blend:'junk'},{effects:[{kind:'code'}]},{effects:Array(25).fill(FX.create('fill'))},{matte:{...mix.matte,lane:id}},{opacity:110}]){
  assert.ok(E.compose(moved,p.item,{...mix,...bad}).error)
 }
 for(const change of [d=>d.stack.push('v'),d=>d.parts[0].asset=0,d=>d.schema='rift-ui/0.5.10',d=>d.parts[0].mix.effects.push({...FX.create('bars'),keys:{top:[[1,200]]}})]){
  const copy=structuredClone(moved);change(copy);assert.equal(M.validate(copy,[]),false)
 }
 moved.lock[id]=true;assert.ok(FX.reorder(moved,id,1).error);assert.ok(E.compose(moved,p.item,mix).error)
});

test('未重排图层也不能删除仍被引用的遮罩轨',()=>{
 const doc=M.seed(),added=T.manage(doc,T.layout(doc),'add','video');
 const mapped=E.compose(added.doc,{id:1,lane:'v'},{effects:[],matte:{lane:added.id,mode:'alpha',only:true}});
 assert.ok(M.validate(mapped.doc,[]));
 assert.ok(T.manage(mapped.doc,T.layout(mapped.doc),'remove',added.id).error)
});
