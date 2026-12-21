const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const VM=require('../ui/src/video-matte.js');
const Mask=require('../ui/src/mask.js');
const MT=require('../ui/src/mask-track.js');
const {seed,validate}=require('../ui/src/model.js');
const Layers=require('../ui/src/layers.js');

const alpha=Uint8Array.from([0,3,44,255,255,0,255,1,128,254]);
const code='AQUDLAAEAQIABwGA/g==';
const anchor=[7,'anchor',100,code];
const track={v:3,w:5,h:2,samples:[anchor,[9,'review',74,code],[10,'lost',0,'']]};
const mask={...Mask.create('polygon'),region:VM.region(track,7),track};
test('原片蒙版 · Python 兼容、半透明像素、源帧缺口及空间文字范围',()=>{
 assert.equal(VM.packAlpha(alpha),code);
 assert.ok(MT.valid(track));
 assert.ok(Mask.valid(mask,{},new Set()));
 assert.deepEqual(MT.at(track,8),[8,0,0,1,0]);
 assert.deepEqual(VM.alphaInto(mask.region,new Uint8Array(10)),alpha);
 assert.deepEqual(VM.visibleRuns(mask.region),[3,2,6,1,8,2]);
 assert.deepEqual(VM.alphaInto(mask.region,new Uint8Array(40),4,3).filter((_,i)=>i%4===3),alpha);
 for(const n of [0,6,8,10,11])assert.equal(VM.region(track,n).alpha,'');
 const updated=VM.replace(track,[[8,'hidden',0,'']]);
 assert.equal(track.samples.length,3);
 assert.deepEqual(VM.interval(updated,9,[2,6,7,8,9,10,11,12]),[[10,11,12],[]]);
 assert.equal(VM.at(updated,8)[1],'hidden');
});
test('原片蒙版 · 1080p 与 4K 尾像素无损、亮度 0 至 255、可验证损坏',()=>{
 for(const [w,h] of [[1920,1080],[3840,2160],[1024,1]]){
  const u=new Uint8Array(w*h);
  for(let i=0;i<256;i++)u[i]=i;
  u.fill(255,280,Math.floor(w*h*.9));
  u[u.length-1]=79;
  const r={w,h,alpha:VM.packAlpha(u)};
  assert.ok(VM.validAlpha(r));
  assert.deepEqual(VM.alphaInto(r,new Uint8Array(u.length)),u)
 }
 for(const a of ['a','aa=','A== =','A','雪雪雪雪','AB==','AAI@',...[
  [0,1],[0,2,0,2],[0,3,0],[0,3,255],[0,5,21],[128,0,2],[10,2],[5,18],[0,255,255,255,255,1]
 ].map(v=>VM.encode(Uint8Array.from(v)))]){
  assert.equal(VM.validAlpha({w:5,h:2,alpha:a}),false,a);
  assert.equal(VM.valid({...track,samples:[[7,'anchor',100,a]]}),false)
 }
 for(const bad of [{h:9999},{w:0},{w:5000,h:4000},{v:4},{foo:1}])assert.equal(VM.valid({...track,...bad}),false);
 assert.equal(Mask.valid({...mask,region:{w:10,h:1,alpha:code}},{},new Set()),false);
 assert.equal(VM.valid({...track,samples:[[7,'auto',100,'']]}),false)
});
test('原片蒙版 · 附件去重、原媒体对齐、校验、旧工程兼容',async()=>{
 const api=new Function('VideoMatte','MediaFiles','validate',fs.readFileSync(join(__dirname,'../ui/src/project-file.js'),'utf8')+';return ProjectFile')(
  VM,{maxBytes:1024**3,async open(file,pool,signal,name){
   assert.equal(await file.text(),'RIFT original');
   return {name,kind:'video',file,fps:30,frames:180,nativeFrames:180}
  }},validate);
 const pool=Array(8).fill(null).concat({name:'source',kind:'video',file:new Blob(['RIFT original']),fps:30,frames:180});
 const doc=seed();doc.schema=Layers.version;
 Object.assign(doc.clips[0],{asset:8,sourceIn:0,mask});
 const copy=structuredClone(doc);
 const {blob}=api.save(doc,pool,7);
 assert.deepEqual(doc,copy);
 assert.equal(await blob.slice(0,7).text(),'RIFT06\n');
 const bytes=new Uint8Array(await blob.arrayBuffer());
 const length=new DataView(bytes.buffer).getUint32(7,true);
 const header=JSON.parse(await blob.slice(11,11+length).text());
 assert.equal(header.alphaV1.length,2);
 assert.equal(header.doc.clips[0].mask.region.alpha,0);
 assert.deepEqual((await api.load(blob)).doc,doc);
 bytes[11+length]^=8;
 await assert.rejects(api.load(new Blob([bytes])),/校验/);
 await assert.rejects(api.load(blob.slice(0,blob.size-1)));
 delete doc.clips[0].mask;
 const old=api.save(doc,pool,7).blob;
 assert.equal(await old.slice(0,7).text(),'RIFT05\n');
 assert.deepEqual((await api.load(old)).doc,doc);
});

test('原片工程 · 分层、排除备份、颜色保护、去杂色与整帧静音共用校验附件',async()=>{
 const api=new Function('VideoMatte','MediaFiles','validate',fs.readFileSync(join(__dirname,'../ui/src/project-file.js'),'utf8')+';return ProjectFile')(
  VM,{maxBytes:1024**3,async open(file){return {kind:'video',file,fps:30,frames:180,nativeFrames:180}}},validate);
 const pool=Array(8).fill(null).concat({name:'source',kind:'video',file:new Blob(['video']),fps:30,frames:180});
 const doc=seed();doc.schema=Layers.version;
 const patch=VM.packAlpha(Uint8Array.from([0,0,0,255,255,0,0,0,0,0]));
 const other=VM.packAlpha(Uint8Array.from([255,0,0,0,0,0,0,0,0,0]));
 const delta=VM.packAlpha(Uint8Array.from([0,0,0,110,0,0,0,0,0,0]));
 const rows=[7,9].map(n=>({n,state:'anchor',score:100,...(n===9?{mute:true}:{}),
  layers:[{base:code,auto:code,mask:patch,value:patch,guard:patch,originalRGB:patch,excluded:other},{base:other}],
  tint:[delta,'',delta]}));
 const refine={v:1,enabled:true,strength:65,visible:[true,false],palette:[[40,50,60]],frames:rows};
 const t={...track,samples:[anchor,[9,'hidden',0,'']],refine};
 Object.assign(doc.clips[0],{asset:8,sourceIn:0,mask:{...mask,track:t}});
 const before=structuredClone(doc),{blob}=api.save(doc,pool,7);
 assert.deepEqual(before,doc);
 assert.deepEqual((await api.load(blob)).doc,doc);
 const data=new Uint8Array(await blob.arrayBuffer());
 const size=new DataView(data.buffer).getUint32(7,true);
 const h=JSON.parse(await blob.slice(11,11+size).text());
 assert.equal(h.alphaV1.length,5);
 const [a,b]=h.doc.clips[0].mask.track.refine.frames;
 assert.equal(a.layers[0].originalRGB,b.layers[0].mask);
 assert.equal(a.layers[0].excluded,b.layers[1].base);
 assert.equal(a.tint[0],b.tint[2]);
 let offset=11+size;
 for(const [bytes] of h.alphaV1){
  if(bytes){
   const bad=data.slice();bad[offset]^=1;
   await assert.rejects(api.load(new Blob([bad])),/校验/);
  }
  offset+=bytes
 }
});

const P=require('../ui/src/precision.js');
const E=require('../ui/src/edit-model.js');
const T=require('../ui/src/tracks.js');
const TM=require('../ui/src/time-map.js');
test('一框跟踪 · 正向、反向、定格、变速、片尾与纠正边界',()=>{
 const asset={width:1920,height:1080,fps:60,nativeFrames:415,frames:208};
 const c={sourceIn:87,d:120};
 const expected={w:1920,h:1080,fps:60,nativeFrames:415,first:174,last:413,origin:282};
 assert.deepEqual(P.range(c,asset,282),expected);
 assert.deepEqual(P.range(c,asset,282,2),{...expected,first:222,last:341});
 assert.deepEqual(P.range(c,asset,180,2),{...expected,origin:180,last:293});
 assert.deepEqual(P.range(c,asset,412,2),{...expected,origin:412,first:294});
 assert.deepEqual(P.range({...c,d:121},asset,282),{...expected,last:414});
 const rev={...c,time:{v:1,spans:[TM.segment(0,120,207,87)]}};
 assert.deepEqual(P.range(rev,asset,282),expected);
 const faster={...c,d:60,time:{v:1,spans:[TM.segment(0,60,87,207)]}};
 assert.deepEqual(P.range(faster,asset,282),expected);
 const frozen={...c,time:{v:1,freeze:141}};
 assert.deepEqual(P.range(frozen,asset,282),{...expected,first:282,last:282});
 const old={samples:[[212,'anchor'],[245,'hidden'],[282,'anchor'],[331,'anchor'],[344,'anchor']]};
 assert.deepEqual(P.range(rev,asset,282,0,old),{...expected,first:246,last:330});
 assert.deepEqual(P.drag([1180.2,625.2],[934.7,384.8],1920,1080),[935,385,1180,625]);
 assert.deepEqual(P.drag([-1,11],[11,-1],10,10),[0,0,10,10]);
 assert.throws(()=>P.drag([6,8],[6,14],10,20));
 assert.throws(()=>P.range(c,asset,415))
});
test('一框跟踪 · 草稿拒收缺帧、重复、非法状态与跨任务数据',()=>{
 const cfg={w:5,h:2,first:6,last:8,origin:7};
 const draft=P.draft(cfg);
 assert.throws(()=>draft.add([5,'auto',90,code]));
 assert.throws(()=>draft.add([6,'anchor',100,code]));
 assert.throws(()=>draft.add([7,'auto',50,code]));
 assert.throws(()=>draft.add([8,'hidden',0,'']));
 draft.add(anchor);assert.throws(()=>draft.add(anchor));
 draft.add([8,'lost',0,'']);assert.throws(()=>draft.finish());
 draft.add([6,'review',14,code]);
 assert.deepEqual(draft.finish().samples.map(s=>s[0]),[6,7,8]);
 const groups=P.checks({samples:[[0,'review',42],[1,'review',12],[2,'review',36],[4,'lost',0],[5,'found',40]]});
 assert.deepEqual(groups.map(q=>q.at),[1,4,5]);
 const edit=P.draft(cfg,track);
 for(const s of draft.finish().samples)edit.add(s);
 assert.deepEqual(edit.finish().samples.map(s=>s[0]),[6,7,8,9,10]);
 assert.deepEqual(track.samples.map(s=>s[0]),[7,9,10])
});
test('一框跟踪 · 原层蒙版和音量保留、独立图层与锁轨',()=>{
 const doc=seed();doc.schema=Layers.version;
 Object.assign(doc.clips[0],{asset:8,sourceIn:0,gain:85,mask:Mask.create('ellipse')});
 const before=structuredClone(doc),p=E.item(doc,{lane:'v',id:1});
 const r=P.layer(doc,p,track,7,T.layout(doc));
 assert.ok(!r.error,r.error);assert.deepEqual(doc,before);assert.deepEqual(r.doc.clips,doc.clips);
 assert.equal(r.item.source.gain,0);assert.equal(r.item.source.inheritMotion,true);
 assert.equal(r.item.source.mask.track.v,3);
 assert.ok(validate(r.doc,[{kind:'video',name:'test',bytes:12,type:'video/mp4',frames:180}]));
 const edited=P.layer(r.doc,r.item,VM.replace(track,[[8,'anchor',100,code]]),8,T.layout(r.doc),true);
 assert.equal(edited.doc.parts.length,r.doc.parts.length);
 assert.equal(edited.item.source.mask.track.samples.length,4);
 assert.equal(r.item.source.mask.track.samples.length,3);
 assert.ok(P.layer(before,p,track,7,T.layout(before)).error);
 doc.lock.v=true;assert.ok(P.layer(doc,p,track,7,T.layout(doc)).error)
});

test('补框纠正 · 保留原来可信的手脚，隔离新一轮向背景漂移的预测',()=>{
 const pixels=arr=>VM.packAlpha(Uint8Array.from(arr.map(x=>255*x)));
 const a=[10,'auto',92,pixels([1,1,1,1,1,0,0,0,0,0])];
 const t={v:3,w:5,h:2,samples:[a]};
 const b=[10,'auto',98,pixels([0,0,0,0,1,1,1,1,1,1])];
 assert.equal(P.agreement(t,a,b),.1);
 assert.deepEqual(P.revise(t,b),[10,'review',65,a[3]]);
 assert.equal(P.revise(t,[10,'lost',0,'']),a);
 assert.equal(P.revise(t,[10,'review',50,b[3]]),a);
 const manual=[10,'anchor',100,b[3]];
 assert.equal(P.revise(t,manual),manual);
 const same=[10,'auto',98,pixels([1,1,1,1,1,1,0,0,0,0])];
 assert.equal(P.revise(t,same),same);
 assert.equal(P.agreement(t,same,a),5/6);
 assert.equal(P.agreement(t,a,same),5/6);
 assert.equal(P.revise({ ...t,samples:[manual]},a),manual)
});

test('精细跟踪 · 可选独立物件、复核中心定位及空帧',()=>{
 const cfg={w:5,h:2,first:7,last:8,origin:7};
 const draft=P.draft(cfg);
 const other=VM.packAlpha(Uint8Array.from([0,255,255,0,0,0,0,0,0,0]));
 assert.throws(()=>draft.add(anchor,'x'));
 draft.add(anchor,other);draft.add([8,'lost',0,'']);
 assert.equal(VM.at(draft.finish(),7)[3],code);
 assert.equal(VM.at(draft.finish(true),7)[3],other);
 assert.deepEqual(P.focus(draft.finish(true),7),[.4,.25]);
 assert.equal(P.focus(draft.finish(),8),null);
 assert.deepEqual(P.focus({v:2,w:20,h:20,samples:[[0,'anchor',100,VM.pack([18,7])]]},0),[.5,.05])
});
