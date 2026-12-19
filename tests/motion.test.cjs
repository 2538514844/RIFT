const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../ui/src/trajectory.js'),FX=require('../ui/src/scene-fx.js');
test('亚帧快门取样以当前帧为中心并限片内，矩阵反变换和镜像补偿',()=>{
 const times=T.shutter(10,0,50,{shutter:360,samples:8,strength:100});
 assert.equal(times.length,8);assert.equal(times[0],9.5625);assert.equal(times.at(-1),10.4375);
 assert.equal(T.shutter(0,0,50,{shutter:720,samples:8,strength:200})[0],0);
 for(const a of [0,15,80,360]){
  const m=T.matrix(-120,65,.75,a,80,120);
  assert.ok(T.equal(T.multiply(T.inverse(m),m),T.identity))
 }
 assert.deepEqual(Array.from({length:10},(_,i)=>T.mirror(i-3,3)),[2,1,0,0,1,2,2,1,0,0]);
 const d=T.blur('direction',{samples:5,angle:90,distance:70});
 assert.ok(d.every(m=>Math.abs(m[2])<1e-8));assert.equal(d[0][3],-35);
 assert.equal(T.blur('zoomBlur',{samples:3,distance:50,cx:50,cy:0})[2][2],-25);
 assert.equal(T.blur('radial',{samples:7,angle:90,cx:0,cy:0})[3][0],1)
});
test('种子、频率、衰减与回弹的时间确定性，所有镜头参数可存档',()=>{
 for(const kind of Object.keys(FX.specs)){
  const e=FX.create(kind);
  assert.ok(FX.validEffect(e),kind);
  for(const [k,v] of Object.entries(e.params)){
   const keyed=FX.put(e,k,0,v,'key');
   assert.ok(FX.validEffect(keyed));assert.equal(FX.at(keyed,k,0),v)
  }
 }
 const s=FX.create('shake').params,at=(n,change={})=>T.motion('shake',{...s,...change},n);
 const first=at(10.25);at(15);assert.deepEqual(first,at(10.25));
 assert.notDeepEqual(first,at(10.25,{seed:64}));assert.notDeepEqual(first,at(10.25,{frequency:11}));
 assert.deepEqual(at(s.duration),T.identity);
 assert.ok(Math.abs(at(6,{decay:1})[2])>Math.abs(at(6,{decay:3})[2]));
 const v={...FX.create('impact').params,bounce:100};
 assert.equal(T.motion('impact',v,v.attack)[0],1.28);
 assert.ok(T.motion('impact',v,v.attack+(v.duration-v.attack)/3)[0]<1);
 assert.deepEqual(T.motion('impact',v,v.duration),T.identity)
});
test('色差按通道移位，鱼眼、扭曲保持范围外像素',()=>{
 const w=192,h=108,a=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)a.set([x,x+y,y,255],(y*w+x)*4);
 const data=T.lens(a,w,h,'rgb',{distance:30,angle:0,mirror:1});
 assert.deepEqual([...data.slice(400,404)],[97,100,0,255]);
 for(const kind of ['warp','fisheye']){
  const b=T.lens(a,w,h,kind,{...FX.create(kind).params,radius:290});let changed=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=(y*w+x)*4;if(b[k]!==a[k]){changed++;assert.ok(Math.hypot(x-96,y-54)<29)}
  }
  assert.ok(changed>600)
 }
});

test('切割与延时叠加后仍是同一个种子震动相位，快门角度和强度可独立动画',()=>{
 const M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js');
 const shake=FX.create('shake');shake.params.duration=90;
 let motion=FX.create('motion');
 for(const k of ['strength','shutter']){
  motion=FX.put(motion,k,0,0,'key');motion=FX.put(motion,k,60,k==='strength'?200:360,'key')
 }
 const doc=E.compose(M.seed(),{lane:'v',id:1},{effects:[shake,motion]}).doc;
 const right=M.cutClip(doc,20,30);
 assert.ok(M.validate(doc,[]));
 const [s,m]=right.mix.effects;
 assert.deepEqual(T.motion('shake',FX.values(s,10),10+s.offset),T.motion('shake',FX.values(shake,30),30));
 assert.equal(FX.at(m,'shutter',10),180);assert.equal(FX.at(m,'strength',10),100);
 const taps=FX.taps(FX.create('echo'),{start:20},24);
 assert.equal(taps.length,2);assert.equal(taps[1].lag,4);
 assert.ok(taps[1].weight<taps[0].weight)
});
