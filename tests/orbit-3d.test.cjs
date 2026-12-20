const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js'),T=require('../ui/src/typography.js');
const O=require('../ui/src/orbit-3d.js'),S=require('../ui/src/scene-fx.js'),Mask=require('../ui/src/mask.js');
const group=require('../ui/src/layer-group.js');
function orbit(){
 return {...T.create(),layout:'orbit',orbit3D:O.create(),angle:90,tilt:0,speed:180,radiusX:400,radiusY:400,perspective:1500}
}
test('字面沿曲面弯折，近大远小，侧视收窄，字厚、轮廓、XYZ 与倾角改变空间位置',()=>{
 const o=orbit(),poses=frame=>T.layout(o,[100],frame)[0];
 const near=poses(0),edge=poses(15),far=poses(30);
 assert.ok(near.front&&!far.front);
 assert.ok(near.axes[0]>1&&far.axes[0]<0);
 assert.ok(Math.abs(edge.axes[0])<near.axes[0]*.3);
 const b=T.band(o,[100],0),v=b.glyph(0,0,1,0);
 assert.ok(v(120,0).z<v(0,0).z-12);
 assert.ok(Math.abs(v(0,0,10).z-v(0,0,-10).z-20)<.01);
 const ring={...structuredClone(o.orbit3D),power:5,wave:40};
 const rect={...o,orbit3D:ring};
 assert.ok(O.point(rect,45)[0]>O.point(o,45)[0]+40);
 assert.ok(Math.abs(O.point(rect,45)[1]-40)<.001);
 ring.radii[1]=.5;
 assert.ok(O.point(rect,45)[0]<O.point(o,45)[0]);
 assert.ok(Math.abs(T.layout({...o,tilt:30},[100],0)[0].y)>200);
 assert.equal(T.layout({...o,ry:180},[100],0)[0].front,false);
 assert.equal(T.layout({...o,depth:-500},[100],0)[0].front,false);
 assert.ok(T.layout({...o,orbit3D:{...o.orbit3D,readBack:true}},[100],30)[0].axes[0]>0)
});
test('3D 环绕保持老工程、切割与可调模板，拒绝无效几何和新执行字段',()=>{
 const d=M.seed(),ref={lane:'t',id:1};
 const o=orbit(),legacy={...o};delete legacy.orbit3D;
 const old=E.style(d,ref,legacy);assert.ok(M.validate(old.doc,[]));
 assert.equal(old.item.source.typography.orbit3D,undefined);
 const result=E.style(d,ref,o);assert.ok(M.validate(result.doc,[]));
 const split=E.splitPart(result.doc,ref,24);
 assert.deepEqual(T.layout(split.item.source.typography,[45,111],8),T.layout(o,[45,111],32));
 for(const invalid of [{v:2},{side:'red'},{wave:NaN},{waves:1.5},{thickness:-1},{arc:390},{readBack:1},{radii:[1,1]},{exec:'alert(1)'}])
  assert.ok(E.style(d,ref,{...o,orbit3D:{...o.orbit3D,...invalid}}).error);
 const options=group.options({layers:[{kind:'title',data:{typography:o}}]});
 assert.ok(options.some(q=>q.ref.key==='thickness'));
 assert.ok(options.some(q=>q.ref.key==='wave'))
});
test('从内嵌标题一次提取透明遮挡层，原画面不变，锁轨或无效轮廓整组拒绝',()=>{
 const title={lane:'t',id:1},target={lane:'v',id:1};
 const d=E.style(M.seed(),title,orbit()).doc,old=structuredClone(d);
 const layout={video:[],text:['t'],audio:[]},m=Mask.create('ellipse');
 const r=E.orbitSubject(d,title,target,m,layout);
 assert.deepEqual(d,old);assert.equal(r.doc.clips[0].mask,undefined);
 assert.ok(M.validate(r.doc,[]));
 const subject=r.subject.source;
 assert.equal(r.doc.clips[0].typography.subject,subject.lane);
 assert.equal(subject.inheritMotion,true);assert.equal(subject.gain,0);
 assert.deepEqual(S.order(r.doc).slice(0,2),['v',subject.lane]);
 assert.deepEqual(subject.mask,m);
 for(const id of ['v','t'])assert.ok(E.orbitSubject({...d,lock:{[id]:true}},title,target,m,layout).error);
 assert.ok(E.orbitSubject(d,title,target,Mask.create('polygon'),layout).error)
});
