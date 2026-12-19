const test=require('node:test');
const assert=require('node:assert/strict');
const {seed,cutClip,validate,at,span}=require('../ui/src/model.js');
const T=require('../ui/src/tracks.js'),E=require('../ui/src/edit-model.js');
const L=require('../ui/src/layers.js'),M=require('../ui/src/mask.js');

test('曲线达到 5000 个点后在两端空白分割不产生无法保存的工程',()=>{
 for(const offset of [0,100]){
  const d=seed(),c=d.clips[0];
  d.clips=[c];d.marks=[];c.d=5100;
  c.keys={scale:Array.from({length:5000},(_,n)=>[n+offset,100+n%37])};
  const frame=offset?50:5050;
  const before=[at(c,'scale',frame-1),at(c,'scale',frame)];
  assert.ok(validate(d,[]));
  const right=cutClip(d,frame,51);
  assert.ok(right);assert.ok(validate(d,[]));
  assert.deepEqual([at(c,'scale',c.d-1),at(right,'scale',0)],before)
 }
});

test('锁定标记、闪色和其他画面上的蒙版引用，连带编辑不会绕过锁',()=>{
 const d=seed();d.lock.a=true;
 assert.match(T.removeVideo(d,8).error,/锁/);
 d.lock.a=false;assert.ok(T.removeVideo(d,8).doc);
 const bg=L.register(seed(),8).doc,mark=bg.marks[3];
 mark.bind=4;mark.start=60;
 bg.flashes=[{markId:mark.uid,clipId:4,maskId:1,color:'#112233',d:4}];
 bg.clips[3].keys={};bg.clips[3].fx='';
 bg.lock.fx=true;
 assert.match(T.reorder(bg,4,1).error,/锁/);
 assert.match(E.trim(bg,{id:2,lane:'v'},0,-3,Array(9).fill({})).error,/锁/);
 bg.lock.fx=false;
 assert.ok(T.reorder(bg,4,1).doc);
 const project=seed();project.schema=L.version;
 project.parts=[{id:30,lane:'ov',asset:0,bind:null,start:0,d:30,mask:{...M.create('rect'),follow:4}}];
 project.lock.ov=true;assert.ok(validate(project,[]));
 assert.match(T.removeVideo(project,4).error,/锁/);
 assert.match(T.place(project,{lane:'fx',id:4},230).error,/锁/);
 assert.match(E.trim(project,{lane:'fx',id:4},4,0,[]).error,/锁/);
 project.lock.ov=false;
 assert.equal(T.removeVideo(project,4).doc.parts[0].mask.follow,'clip')
});

test('确定性混合剪辑序列每次成功都能重开，失败与草稿都不改变输入',()=>{
 const assets=[
  {kind:'video',name:'测试片',type:'video/mp4',frames:960,bytes:1000},
  {kind:'audio',name:'一段声音',type:'audio/wav',frames:270,bytes:1000}
 ];
 const pool=[...Array(8).fill({}),...assets.map(a=>({...a,audio:{}}))];
 let state=1305,doc={...seed(),schema:L.version},accepted=0;
 const rand=n=>{state=(1664525*state+1013904223)>>>0;return state%n};
 const pick=list=>list[rand(list.length)];
 for(let i=0;i<900;i++){
  const total=span(doc),layout=T.layout(doc,true,true),clip=pick(doc.clips),v={id:clip.id,lane:'v'};
  const parts=T.items(doc).filter(p=>p.lane!=='a'&&p.lane!=='m');
  const p=parts.length?pick(parts):v;
  const original=JSON.stringify(doc);
  const actions=[
   ()=>E.add(doc,pool,8,pick(layout.video),rand(total)),
   ()=>E.add(doc,pool,9,pick(layout.audio),rand(total)),
   ()=>E.duplicate(doc,p,layout),
   ()=>E.splitPart(doc,p,p.start+rand(p.d)),
   ()=>E.trim(doc,p,rand(10)-4,rand(8)-4,pool),
   ()=>E.trim(doc,v,rand(10)-4,rand(8)-4,pool),
   ()=>T.place(doc,p,rand(total),rand(2)?clip.id:null,pick(layout[T.lanes.kind(p.lane)]||['fx'])),
   ()=>T.reorder(doc,clip.id,pick(doc.clips).id),
   ()=>E.replace(doc,clip.id,8,pool),
   ()=>{const next=structuredClone(doc);return cutClip(next,rand(total),T.nextId(doc))?{doc:next}:{}},
   ()=>T.removeVideo(doc,clip.id),()=>E.extract(doc,pool,clip.id),
   ()=>T.manage(doc,layout,'add',pick(['text','video','audio'])),
   ()=>E.addText(doc,pick(layout.text),rand(total),'字')
  ];
  const action=pick(actions),result=action();
  assert.equal(JSON.stringify(doc),original,'step '+i);
  if(result.doc){
   doc=JSON.parse(JSON.stringify(result.doc));accepted++;
   assert.ok(validate(doc,assets),'step '+i+' '+action.toString())
  }
 }
 assert.ok(accepted>100)
});
