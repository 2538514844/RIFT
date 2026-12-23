const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../ui/src/anchor.js');
const M=require('../ui/src/model.js');
const T=require('../ui/src/time-map.js');
const Edit=require('../ui/src/edit-model.js');
const asset={kind:'video',width:640,height:360,name:'source',type:'video/mp4',frames:150,fps:60,nativeFrames:300,bytes:200};

function fixture(){
 const t=structuredClone(require('../examples/anchor-pin.json'));
 t.source.end=282;t.reference=260;t.manual=[];
 t.frames=Array.from({length:42},(_,i)=>({...t.frames[0],frame:240+i,position:[210+i*2,180]}));
 return A.imported(t,8,100,50)
}

test('已落盘的钉点与四角协议双向读取，拒绝坏矩阵、跨面和错片',()=>{
 for(const mode of ['pin','plane']){
  const t=require('../examples/anchor-'+mode+'.json');
  assert.ok(A.validTrack(t,asset));
  const b=A.imported(t,8,210,90);
  assert.ok(A.valid(b,asset));assert.equal(A.active(b),t);
  assert.ok(A.sample(b,241).edited);
  assert.ok(!A.valid(b,{...asset,fps:30}));
  assert.ok(!A.valid(b,{...asset,width:1920}));
  assert.ok(!A.valid(b,{...asset,nativeFrames:241}));
  for(const mutate of [o=>o.version='bad',o=>o.frames.pop(),o=>o.frames[0].confidence=2,
   o=>o.frames[1].held=true,o=>o.manual.push(o.manual[0]),o=>o.manual[0].frame=239,
   o=>o.frames[0].frame=241,o=>o.frames[1].engine='lk',o=>o.frames[1].confidence=Infinity,
   o=>{if(mode==='pin')o.frames[0].scale=99;else o.frames[0].matrix[2]+=.1}]){
   const copy=structuredClone(t);mutate(copy);assert.equal(A.validTrack(copy,asset),false)
  }
 }
 assert.equal(A.matrix([[0,0],[0,1],[1,1],[1,0]]),null);
 assert.equal(A.matrix([[0,0],[1,1],[0,1],[1,0]]),null);
 assert.equal(A.matrix([[0,0],[1,0],[0,0],[1,1]]),null)
});
test('钉点修正在运动轨迹上双向渐变，相邻关键帧、角度跨界与清除',()=>{
 const b=fixture(),original=structuredClone(b);
 const a=A.setKey(b,260,{position:[270,190],rotation:10,scale:110});
 assert.deepEqual(A.sample(a,260).position,[270,190]);
 for(const sign of [-1,1]){
  const n=260+sign*9,q=A.sample(a,n);
  assert.deepEqual(q.position,[250+sign*18+10,185]);assert.equal(q.scale,105);assert.equal(q.rotation,5);
  assert.deepEqual(A.sample(a,260+sign*18),A.sample(b,260+sign*18))
 }
 const next=A.setKey(a,266,{position:[260,168],rotation:-10,scale:90});
 assert.deepEqual(A.sample(next,263).position,[265,179]);
 assert.equal(A.sample(next,263).scale,100);
 assert.deepEqual(A.setKey(next,266,null),a);
 const overwrite=A.setKey(a,260,{position:[271,190],rotation:11,scale:120});
 assert.equal(A.active(overwrite).manual.length,1);assert.deepEqual(b,original);
 const wrap=fixture();wrap.tracks.pin.frames.forEach((p,i)=>{if(i>25)p.rotation=i%2?179:-179});
 assert.ok(Math.abs(A.sample(wrap,270).rotation)>178);
 const turn=A.setKey(A.setKey(b,260,{position:[250,180],rotation:179,scale:100}),266,
  {position:[262,180],rotation:-179,scale:100});
 assert.equal(Math.abs(A.sample(turn,263).rotation),180)
});
test('单角调整保留自动帧、重算投影，反向和半速取同一原片帧',()=>{
 const b={...fixture(),mode:'plane'},q=A.sample(b,260),corners=structuredClone(q.corners);
 corners[1][0]+=22;corners[1][1]+=10;
 const edited=A.setKey(b,260,{corners});
 assert.deepEqual(A.sample(edited,260).corners,corners);
 assert.deepEqual(A.sample(b,260).corners,q.corners);
 const pose=A.sample(edited,259);
 assert.ok(pose.corners[1][0]>q.corners[1][0]+15);
 assert.ok(Math.abs(A.project(pose.matrix,1,0)[0]-pose.corners[1][0])<1e-5);
 for(const [x,y,at] of [[120,141,10],[120,130.5,20],[141,120,10]]){
  const clip={asset:8,d:21,time:{v:1,spans:[T.segment(0,21,x,y)]}};
  assert.equal(A.frame(edited,clip,at,asset).frame,T.frame(clip,at,asset))
 }
 assert.equal(A.frame(b,{asset:9},0,asset),undefined);assert.equal(A.sample(b,282),undefined)
});
test('静止轻抖衰减，缺点与低质量提示，坏帧保持、人工值优先',()=>{
 const b=fixture(),t=A.active(b);
 b.tracks.support=t.frames.map(()=>[96,100]);
 b.tracks.support[18]=[91,20];b.tracks.support[26]=[40,70];
 t.frames[24].position[1]+=2;
 t.frames[30].position=[2000,2000];t.frames[30].confidence=.2;
 t.frames[31].held=true;t.frames[31].confidence=0;
 assert.ok(A.sample(b,264).position[1]<181.1);
 for(const n of [258,266,270,271])assert.ok(A.sample(b,n).reason);
 assert.deepEqual(A.sample(b,270).position,t.frames[29].position);
 assert.deepEqual(A.sample(b,271).position,t.frames[29].position);
 const fixed=A.setKey(b,271,{position:[299,101],rotation:1,scale:112});
 assert.deepEqual(A.sample(fixed,271).position,[299,101]);assert.equal(A.sample(fixed,271).confidence,0)
});
test('慢镜按同一批背景点对齐，消除单角离群，不拖慢平移或跨越甩镜',()=>{
 const b={...fixture(),mode:'plane'},frames=b.tracks.plane.frames;
 b.tracks.support=frames.map(()=>[96,100,2,0]);
 b.tracks.support[32]=[96,100];
 frames[30].corners[1][0]+=24;
 frames[30].matrix=A.matrix(frames[30].corners);
 for(let i=32;i<frames.length;i++){
  frames[i].corners.forEach(pt=>pt[0]+=105);
  frames[i].matrix=A.matrix(frames[i].corners)
 }
 assert.ok(A.valid(b,asset));
 const q=A.sample(b,270);
 assert.ok(q.corners[1][0]-320<7);assert.equal(q.corners[0][0],220);
 assert.equal(A.sample(b,272).corners[0][0],329)
});
test('工程新旧兼容，内嵌文字分割和复制保留轨迹，坏轨迹拒收',()=>{
 const doc=M.seed();doc.schema='rift-ui/0.6-edit';doc.clips=doc.clips.slice(0,1);doc.marks=[];
 const c=doc.clips[0];Object.assign(c,{asset:8,sourceIn:120,d:21,keys:{}});
 assert.ok(M.validate(doc,[asset]));c.anchor25=fixture();
 assert.ok(M.validate(doc,[asset]));
 const list={video:[],text:['t'],audio:[]};
 const next=Edit.duplicate(doc,{lane:'t',id:c.id},list);
 assert.deepEqual(next.item.source.anchor25,c.anchor25);
 const split=Edit.splitPart(doc,{lane:'t',id:c.id},10);
 assert.ok(M.validate(split.doc,[asset]));assert.equal(split.doc.clips[0].anchor25,undefined);
 assert.ok(split.doc.parts.every(p=>A.valid(p.anchor25,asset)));
 c.anchor25.tracks.pin.manual=[{frame:10}];assert.equal(M.validate(doc,[asset]),false)
});

function refined(mode='pin'){
 const b=fixture();
 return {...b,v:2,refined:true,layout:A.defaults(true),mode}
}

test('整段摆放不污染自动帧，两模式独立，修偏量在重新摆放后保留',()=>{
 const b=refined(),original=structuredClone(b);
 const placed=A.place(b,260,{position:[190,116],scale:130,rotation:6});
 assert.ok(A.valid(placed,asset));assert.deepEqual(b,original);
 assert.equal(placed.tracks.pin.frames,b.tracks.pin.frames);
 assert.equal(placed.tracks.pin.manual.length,0);
 for(const n of [240,259,260,281]){
  const q=A.sample(placed,n);
  assert.deepEqual(q.position,[190+2*(n-260),116]);
  assert.equal(q.scale,130);assert.equal(q.rotation,6)
 }
 const edit=A.setKey(placed,255,{position:[186,112],rotation:8,scale:135});
 const at=A.sample(edit,256);
 const next=A.place(edit,256,{...at,position:[at.position[0]+80,at.position[1]+50]});
 assert.ok(A.valid(next,asset));
 assert.deepEqual(A.sample(next,255).position,[266,162]);
 assert.deepEqual(A.sample(next,281).position,[312,166]);
 const wall=A.place({...next,mode:'plane'},260,{corners:[[170,80],[360,85],[352,198],[167,195]]});
 assert.ok(A.valid(wall,asset));assert.equal(wall.tracks.plane.manual.length,0);
 const other=A.sample(wall,272);
 assert.ok(Math.abs(other.corners[0][0]-194)<1e-6);
 assert.deepEqual(A.sample({...wall,mode:'pin'},255),A.sample(next,255));
 const second=A.reuse(wall,'pin');
 assert.ok(A.valid(second,asset));assert.deepEqual(second.tracks.pin.manual,[]);
 assert.equal(second.tracks.pin.frames,b.tracks.pin.frames);
 assert.deepEqual(A.sample(second,255),A.sample(b,255));
 assert.equal(A.active({...wall,mode:'pin'}).manual.length,1);
 assert.equal(A.place(wall,260,{corners:[[0,0],[1,0],[0,1],[1,1]]}),null)
});

test('悬空字正面等比，保持水平与锁定大小独立，新定位和明确导入不重复平滑',()=>{
 const b=refined(),t=b.tracks.pin;
 b.tracks.support=t.frames.map(()=>[80,94,2,0]);
 Object.assign(t.frames[30],{rotation:31,scale:175,position:[271.2,165.4]});
 const raw=A.sample(b,270);
 assert.equal(raw.rotation,0);assert.equal(raw.scale,175);
 assert.deepEqual(raw.position,[271.2,165.4]);assert.equal(raw.corners,undefined);
 const locked=A.place(b,260,{position:[250,125],rotation:0,scale:120},{fixed:true});
 const at=A.sample(locked,270);
 assert.deepEqual(at.position,[271.2,110.4]);assert.equal(at.scale,120);assert.equal(at.rotation,0);
 assert.ok(A.valid(locked,asset));
 const turn=A.place(locked,260,A.sample(locked,260),{level:false});
 assert.equal(A.sample(turn,270).rotation,31);
 assert.equal(A.sample(turn,270).scale,120);
 const fresh=A.resetPlacement(turn);
 assert.deepEqual(fresh.layout,A.defaults(true));
 assert.deepEqual(A.sample(fresh,270),raw);
 assert.ok(A.valid({...b,v:2,refined:false},asset));
 assert.notDeepEqual(A.sample({...b,refined:false},270).position,raw.position)
});

test('带断点的双轨工程不跨缺帧修偏，导出仍为单轨 V1，归一参考大小与角度',()=>{
 const b=refined();
 b.tracks.breaks=[250,261];
 const placed=A.place(b,260,{position:[180,135],rotation:12,scale:150});
 const keyed=A.setKey(placed,259,{position:[183,138],scale:165,rotation:17});
 const right=A.setKey(keyed,263,{position:[182,130],scale:120,rotation:-3});
 assert.deepEqual(A.sample(right,249),A.sample(placed,249));
 assert.deepEqual(A.sample(right,260),A.sample(keyed,260));
 assert.deepEqual(A.sample(keyed,261),A.sample(placed,261));
 const out=A.exported(right);
 assert.ok(A.validTrack(out,asset));assert.equal(out.version,'rift.anchor/1');
 assert.equal(out.frames[20].rotation,0);assert.equal(out.frames[20].scale,100);
 assert.deepEqual(out.frames[20].position,[180,135]);assert.equal(out.manual[0].rotation,5);
 assert.ok(Math.abs(out.manual[0].scale-110)<1e-6);
 const wall=A.place({...keyed,mode:'plane'},260,{corners:[[90,90],[330,102],[340,191],[86,200]]});
 const copy=JSON.parse(JSON.stringify(wall));
 assert.ok(A.valid(copy,asset));
 const plane=A.exported(wall);assert.ok(A.validTrack(plane,asset));
 const imported={...A.imported(plane,8,100,50),v:2,refined:true,layout:A.defaults(false)};
 assert.ok(A.valid(imported,asset));
 for(let i=240;i<282;i++){
  const orig=A.sample(wall,i),reloaded=A.sample(copy,i),again=A.sample(imported,i);
  assert.deepEqual(orig,reloaded);
  assert.ok(orig.corners.flat().every((x,j)=>Math.abs(x-again.corners.flat()[j])<1e-6))
 }
});

test('检查整段的投影极点，拒收缺字段、跨版本、乱序断点与非有限摆放',()=>{
 for(const breakIt of [b=>delete b.layout,b=>delete b.refined,b=>b.v=1,b=>b.refined=1,
  b=>b.layout.pin.x=NaN,b=>b.layout.pin.level=null,b=>b.layout.pin.fixed=0,b=>b.layout.pin.scale=-1,
  b=>b.layout.plane=[[0,0],[1,0],[0,1],[1,1]],b=>b.tracks.breaks=[240],b=>b.tracks.breaks=[282],
  b=>b.tracks.breaks=[261,260],b=>b.tracks.breaks=[265,265],b=>b.tracks.breaks='missing']){
  const b=refined();breakIt(b);assert.equal(A.valid(b,asset),false)
 }
 const b=refined('plane'),last=b.tracks.plane.frames.at(-1);
 last.corners=[[0,0],[200,0],[100,100],[0,100]];
 last.matrix=A.matrix(last.corners);assert.ok(A.valid(b,asset));
 const bad=A.place(b,260,{corners:[[200,55],[300,55],[300,105],[200,105]]});
 assert.ok(!bad||!A.valid(bad,asset));
 assert.ok(A.valid(fixture(),asset))
});
