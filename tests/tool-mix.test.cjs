const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../ui/src/layers.js'),S=L.scene,T=require('../ui/src/tracks.js');
const {seed,validate}=require('../ui/src/model.js');
const runtime=require('../ui/src/tool-runtime.js'),tools=require('../ui/src/tool-engine.js');
const G=require('../ui/src/layer-group.js'),V1=require('../ui/src/tool-group.js');
const type=require('../ui/src/typography.js');
const video={kind:'video',name:'test.mp4',type:'video/mp4',frames:180,bytes:1024,fps:60,nativeFrames:360};
const image={name:'mask.png',src:'data:image/png;base64,AAAA'};
const media=()=>[video,image];
function clip(){
 const doc=L.register(seed(),9).doc;
 doc.schema=L.version;
 Object.assign(doc.clips[3],{asset:8,sourceIn:10});
 assert.ok(validate(doc,media()));
 return doc
}
function group(){
 const mask={...L.masks.create('polygon'),points:[[.2,.1],[.8,.1],[.7,.9]]};
 const cam=S.create('camera');
 cam.keys.x=[[0,0,{mode:'bezier',out:[.15,10]}],[20,120]];
 const layers=[
  {kind:'adjustment',start:-2,d:28,data:{mix:{effects:[S.create('bars')]}}},
  {kind:'freeze',start:0,d:24,data:{pose:{},mask,mix:{effects:[S.create('outer')]}}},
  {kind:'title',start:2,d:22,data:{title:'命中',typography:{...type.create(),layout:'orbit',subject:'r1'}}},
  {kind:'adjustment',start:0,d:24,data:{mix:{effects:[cam,S.create('motion')]}}}
 ];
 const args=[['effect',1,'radius',-1],['effect',3,'x',1],['mask',1,'expand',-1],['type',2,'speed',-1],['effect',1,'color',-1]];
 return G.create('hit','命中',layers,args.map(([domain,layer,key,point],i)=>({id:'c'+i,label:'参数 '+i,layer,domain,index:0,key,point})))
}
const refs=t=>({clipId:4,bindings:G.bindings(t)});
test('跨层定格、遮挡、特效曲线与相对时间，重绑定 60 fps 素材及蒙版，草稿与提交隔离',()=>{
 const t=group(),d=clip(),orig=structuredClone(d);
 const host=runtime.create({media}),s=refs(t),v=tools.defaults(t);
 assert.ok(G.options(t).some(p=>p.name.includes('羽化')));
 assert.deepEqual(v,{c0:24,c1:120,c2:0,c3:110,c4:'#54ffd0'});
 Object.assign(v,{c0:17.5,c1:-40,c2:-2,c3:210,c4:'#abcdef'});
 const draft=host.stage(d,s,270,t,v);
 assert.ok(draft.changed,draft.error);
 assert.equal(draft.doc.parts[1].time.freeze,55);
 assert.deepEqual(draft.doc.parts.map(p=>p.start),[268,270,272,270]);
 draft.doc.parts[1].asset=31;draft.doc.clips[0].d=12;
 const r=host.commit(d,s,draft);
 assert.ok(r.doc,r.error);
 assert.deepEqual(d,orig);
 assert.ok(validate(r.doc,media()));
 const [bars,subject,text,camera]=r.doc.parts;
 assert.equal(subject.mask.expand,-2);
 assert.equal(subject.mix.effects[0].params.radius,17.5);
 assert.equal(text.typography.subject,subject.lane);
 assert.equal(text.typography.speed,210);
 assert.equal(camera.mix.effects[0].keys.x[1][1],-40);
 assert.equal(bars.start,268);
 assert.equal(subject.mix.effects[0].params.color,'#abcdef');
 const out=G.capture(r.doc,270,G.sources(r.doc).filter(p=>!p.embedded));
 const saved=G.create('impact','二次复用',out,t.parameters);
 assert.doesNotMatch(JSON.stringify(saved),/"(asset|lane|maskId|sourceIn|clipId|bind|uid|markId)"|test\.mp4/);
 const savedV=tools.defaults(saved);
 assert.deepEqual(savedV,v);
 const preset=tools.preset(saved,'大光圈',v);
 assert.throws(()=>tools.checkPreset(t,{...preset,tool:t.id}));
 const newRefs=refs(saved);
 newRefs.bindings[1]={asset:8,frame:22,mask:{kind:'image',id:1}};
 const second=host.stage(d,newRefs,285,saved,savedV);
 assert.ok(second.changed,second.error);
 assert.equal(second.doc.parts[1].time.freeze,22);
 assert.equal(second.doc.parts[1].mask.maskId,1);
 assert.equal(second.doc.parts[1].mask.kind,'image');
 assert.equal(second.doc.parts[0].start,283);
 host.discard(second);
 assert.ok(host.commit(d,newRefs,second).error)
});
test('跨层组合拒绝携带具体引用、脚本、无效权限、过期选择和越界绑定',()=>{
 const t=group(),d=clip(),host=runtime.create({media}),v=tools.defaults(t),s=refs(t);
 const stage=()=>host.stage(d,s,270,t,v);
 for(const change of [x=>x.capabilities.pop(),x=>x.layers[1].data.asset=8,x=>x.layers[1].data.mask.maskId=1,
  x=>x.layers[1].data.mask.follow=4,x=>x.layers[1].data.mix.effects[0].script='do()',x=>x.layers[2].data.typography.subject='ov',
  x=>x.parameters[0].domain='__proto__',x=>x.parameters[0].id='constructor',x=>x.parameters[2].point=0,
  x=>x.layers[0].data.mix.matte={lane:'r0',mode:'alpha',only:false},x=>x.layers[0].d=-1]){
  const item=structuredClone(t);change(item);
  assert.throws(()=>tools.check(item),undefined,String(change));
  assert.ok(host.stage(d,s,270,item,v).error)
 }
 assert.ok(host.stage(d,s,270,t,{...v,c0:181}).error);
 let p=stage();d.lock.v=true;assert.ok(host.commit(d,s,p).error);assert.ok(stage().error);d.lock.v=false;
 p=stage();s.bindings[1].asset=9;assert.ok(host.commit(d,s,p).error);assert.ok(stage().error);
 s.bindings[1].asset=8;s.bindings[1].frame=180;assert.ok(stage().error);
 s.bindings[1].frame=0;s.bindings[1].mask={kind:'image',id:9};assert.ok(stage().error);
 assert.equal(d.parts,undefined);
 assert.ok(validate(d,media()))
});
test('有明确蒙版绑定的背景组和纵移同时提交，旧组合继续拒绝无绑定的背景动作',()=>{
 const d=clip(),host=runtime.create({media}),motion=G.create('pulse','命中',[],[],tools.accents()[0],tools.builtins[3]);
 const v=tools.defaults(motion),s={...refs(motion),flashMask:1};
 assert.throws(()=>V1.create('old','旧版',[tools.accents()[0],tools.builtins[3]]),/蒙版/);
 assert.ok(host.stage(d,s,270,motion,v).error);
 const draft=host.stage(d,s,285,motion,v);
 assert.ok(draft.changed,draft.error);
 const r=host.commit(d,s,draft);
 assert.equal(r.doc.flashes[0].markId,d.marks[3].uid);
 assert.equal(r.doc.flashes[0].maskId,1);
 assert.equal(r.doc.clips[3].keys.y[1][1],-72);
 assert.ok(validate(r.doc,media()));
 assert.equal(d.flashes,undefined)
});

test('跨工程复制实际运镜关键帧及自定义手柄，保留原曲线，不覆盖目标已存在的点',()=>{
 const d=seed(),c=d.clips[3],s={clipId:4,bindings:[]};
 c.keys.y=[[0,0],[20,10,{mode:'bezier',out:[.1,-19]}],[37,-30,{in:[.2,15]}],[50,3]];
 const curve=G.captureKeys(c,30,20,38);
 const t=G.create('curve','运镜',[],[],curve);
 const host=runtime.create();
 const clean=seed();clean.clips[3].keys={};
 const draft=host.stage(clean,s,270,t,{});
 assert.ok(draft.changed,draft.error);
 assert.deepEqual(draft.doc.clips[3].keys.y,[[35,10,{mode:'bezier',out:[.1,-19]}],[52,-30,{mode:'smooth',in:[.2,15]}]]);
 assert.deepEqual(draft.doc.clips[3].keys.x,[[45,-55,{mode:'smooth'}]]);
 const r=host.commit(clean,s,draft);
 assert.ok(validate(r.doc,[]));
 assert.equal(clean.clips[3].keys.x,undefined);
 assert.ok(host.stage(r.doc,s,270,t,{}).error);
 assert.ok(host.stage(clean,s,225,t,{}).error);
 const tampered=structuredClone(t);tampered.motion.keys.y[0][2].script='code';
 assert.throws(()=>tools.check(tampered));
 const base=G.capture(d,225,[{lane:'v',id:4}]);
 assert.equal(base[0].data.inheritMotion,true);
 assert.equal(base[0].data.asset,undefined)
});
