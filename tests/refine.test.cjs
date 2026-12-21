const test=require('node:test');
const assert=require('node:assert/strict');
const VM=require('../ui/src/video-matte.js');
const R=require('../ui/src/refine.js');
const B=require('../ui/src/refine-brush.js');
const P=require('../ui/src/precision.js');

const w=58,h=47,t={v:3,w,h};
const at=(x,y)=>y*w+x,make=fn=>Uint8Array.from({length:w*h},(_,i)=>fn(i%w,Math.floor(i/w))||0);
const code=fn=>VM.packAlpha(make(fn));
const base=code((x,y)=>x>=12&&x<34&&y>=10&&y<39?255:0);
const auto=code((x,y)=>x>=12&&x<=34&&y>=10&&y<39?x===34?90:255:0);
const prop=code((x,y)=>x>34&&x<48&&y===18?191:0);
const f={n:12,state:'auto',score:85,layers:[{base,auto},{base:prop}]};
const r={v:1,visible:[true,true],enabled:true,strength:100,frames:[f]};
const track=R.freeze(t,r);
const paint=(tool,x=33,y=21,extra={},pixels)=>B.stroke(t,r,f,0,
 {tool,points:[[x+.5,y+.5]],radius:4,range:2,...extra},pixels);
const pixel=(fr,x=33,y=21)=>R.merged(t,r,fr)[at(x,y)];
const brush=(tool,x,y,extra,pixels)=>R.apply(t,f,0,paint(tool,x,y,extra,pixels));
test('相连找回 · 从空白处起笔，双向颜色竞争，避开同色孤岛、已保护区和其他物件',()=>{
 const fg=[140,108,58],bg=[125,97,48],pixels=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const c=x===40?[15,40,55]:x===38?bg:x===36?[145,110,60]:fg;
  pixels.set([...c,255],at(x,y)*4)
 }
 const options={foreground:[fg,[155,100,60]],samples:[bg],tolerance:24,radius:12};
 const lock=R.apply(t,f,0,paint('protect',35,23,{radius:1}));
 const patch=B.stroke(t,r,lock,0,{...options,tool:'recover',points:[[35.5,21.5]]},pixels);
 const out=R.apply(t,lock,0,patch);
 const body=R.resolve(t,r,out.layers[0]);
 assert.equal(body[at(35,21)],255);
 assert.equal(body[at(36,21)],255);
 assert.equal(body[at(35,23)],0);
 assert.equal(body[at(36,18)],0);
 assert.equal(body[at(38,21)],0);
 assert.equal(body[at(39,21)],0);
 assert.equal(body[at(41,21)],0);
 assert.equal(out.layers[1],f.layers[1]);
 assert.equal(R.decode(t,out.layers[0].originalRGB)[at(35,21)],255);
 assert.ok(R.confirmations(t,r,out.layers[0]).some(p=>p.originalRGB));
 assert.equal(pixel(brush('recover',35,21,{...options,tolerance:1},pixels),36,21),0);
 assert.equal(pixel(brush('recover',35,21,{...options,amount:50},pixels),35,21),128);
 assert.equal(pixel(brush('recover',35,21,{...options,samples:[fg]},pixels),35,21),0);
 assert.throws(()=>paint('recover',35,21,{},pixels),/前景色/);
 const dragged=brush('recover',35,21,{...options,points:[[35,21],[42,21]]},pixels);
 assert.equal(pixel(dragged,42,21),255);
 assert.equal(pixel(dragged,40,21),0)
});
test('智能精修 · 连续强度、原始对比、物件显隐、独立修改、手动增层与无损复原',()=>{
 const snapshot=structuredClone(r);
 assert.equal(pixel(f,34),90);
 assert.equal(R.merged(t,r,f,true)[at(34,21)],0);
 assert.equal(R.merged(t,{...r,strength:50},f)[at(34,21)],45);
 assert.equal(R.merged(t,{...r,enabled:false},f)[at(34,21)],0);
 assert.equal(pixel(f,45,18),191);
 assert.equal(R.merged(t,{...r,visible:[true,false]},f)[at(45,18)],0);
 assert.equal(R.merged(t,r,f,false,1)[at(23,18)],0);
 const updated=R.apply(t,f,1,paint('erase',45,18));
 assert.equal(pixel(updated,45,18),0);
 assert.equal(updated.layers[0],f.layers[0]);
 assert.equal(R.output(t,r,updated)[1],'anchor');
 const item=R.apply(t,updated,2,paint('keep',51,18));
 const next={...r,visible:[true,true,true],frames:[item]};
 assert.equal(R.merged(t,next,item)[at(51,18)],255);
 assert.deepEqual(R.reset(next),r);
 assert.deepEqual(r,snapshot);
 assert.ok(VM.valid(R.freeze(t,next)));
 assert.equal(R.frame(r,11),undefined);
 assert.ok(VM.valid(track))
});
test('画笔 · 有界前景、排除、透明度、滤镜和擦除，保护阻止传播写入',()=>{
 const old=R.merged(t,r,f);
 for(const tool of ['erase','feather','smooth','shrink','expand','restore']){
  const next=brush(tool),values=R.merged(t,r,next);
  assert.notDeepEqual(values,old,tool);
  for(let i=0;i<values.length;i++)if(Math.hypot(i%w-33,Math.floor(i/w)-21)>4.5)
   assert.equal(values[i],old[i],tool);
 }
 const half=brush('erase',33,21,{amount:50});
 assert.equal(pixel(half),128);
 assert.equal(pixel(brush('keep',50,10),50,10),255);
 const protectedFrame=brush('protect');
 assert.equal(pixel(protectedFrame),255);
 assert.equal(R.apply(t,protectedFrame,0,paint('erase'),false),protectedFrame);
 const unlocked=R.apply(t,protectedFrame,0,paint('release'));
 const erased=R.apply(t,unlocked,0,paint('erase'),false);
 assert.equal(pixel(erased),0);
 assert.equal(R.output(t,r,erased)[1],'auto');
 assert.deepEqual(R.apply(t,erased,0,paint('reset')),f);
 assert.deepEqual(R.apply(t,half,0,paint('reset')),f);
 const stripe=B.coverage(w,h,[[2,1.5],[47,1.5]],.5).mask;
 assert.ok(stripe.slice(w+2,w+47).every(Boolean));
 assert.throws(()=>B.coverage(w,h,[],5));
 assert.throws(()=>paint('unknown'))
});
test('画笔 · 颜色保护、多样本容差、取色局限、调整边缘与找回遗漏的细节',()=>{
 const src=new Uint8ClampedArray(w*h*4);
 for(let i=0;i<w*h;i++)src.set(i%w<35?[165,215,100,255]:[20,32,28,255],i*4);
 const copy=src.slice();
 const match={samples:[[47,18,0],[162,217,101]],tolerance:5};
 const after=brush('colorOut',33,21,match,src);
 assert.equal(pixel(after),0);
 assert.equal(pixel(after,14,21),255);
 assert.equal(pixel(brush('colorOut',33,21,{...match,tolerance:1},src)),255);
 assert.equal(pixel(brush('colorKeep',34,21,match,src),34),255);
 assert.equal(pixel(brush('colorKeep',34,21,match,src),36),0);
 assert.throws(()=>paint('colorOut',33,21,{},src),/吸管/);
 for(const tool of ['edge','detail']){
  const out=brush(tool,34,21,{range:5},src);
  assert.ok(pixel(out,34)>90,tool);
  assert.equal(pixel(out,24),255);
  if(tool==='detail')assert.ok(R.merged(t,r,out).every((a,i)=>a>=R.merged(t,r,f)[i]))
 }
 assert.deepEqual(src,copy)
});
test('原色保护 · 多类笔迹分开传播，单层显示、划入物件、重算与局部复原',()=>{
 const pixels=new Uint8ClampedArray(w*h*4).fill(84);
 const tint=[code((x,y)=>y===21&&x>=12&&x<34?144:0),'',''];
 const frame={...f,tint};
 const keep=paint('colorKeep',32,21,{samples:[[84,84,84]],tolerance:0},pixels);
 const kept=R.apply(t,frame,0,keep);
 const mixed=R.apply(t,kept,0,paint('erase',17,21));
 const parts=R.confirmations(t,r,mixed.layers[0]);
 assert.equal(parts.length,2);
 assert.equal(R.decode(t,parts[0].mask)[at(17,21)],255);
 assert.equal(R.decode(t,parts[0].mask)[at(32,21)],0);
 assert.equal(parts[1].originalRGB,true);
 const next=parts.reduce((row,p)=>R.apply(t,row,0,p,false),frame);
 assert.equal(next.layers[0].guard,undefined);
 const red=(fr,x,solo=-1)=>R.tintPixels(pixels.slice(),tint,100,null,R.colorLocks(r,fr,solo))[4*at(x,21)];
 for(const row of [kept,next,R.rebase(frame,mixed)]){
  assert.equal(red(row,32),84);
  assert.equal(red(row,32,1),100);
  assert.equal(red(row,20),100);
  assert.equal(red(R.apply(t,row,0,paint('reset',32,21)),32),100);
  assert.deepEqual(R.clear(row),frame);
  assert.ok(VM.valid(R.freeze(t,{...r,frames:[row]})))
 }
 const split=R.transfer(t,r,mixed,1,paint('transfer',32,21));
 assert.equal(red(split,32,1),84);
 assert.equal(red(split,32,0),100);
 assert.equal(red(R.apply(t,frame,0,paint('restore',32,21)),32),84);
 assert.equal(VM.validDetail({layers:[{base,originalRGB:prop}]},w,h),false)
});
test('跨帧修正 · 已确认的局部不受传播覆盖，涂抹与双向传播一次撤销',()=>{
 const rows=[11,12,13].map(n=>({...f,n}));
 const recipe={...r,frames:rows},history=R.session(R.freeze(t,recipe));
 const guard=paint('protect',29,22),patch=paint('erase',33,22);
 const locked=R.apply(t,rows[2],0,guard);
 history.save(R.change(recipe,new Map([[13,locked]])));
 const next=R.change(history.recipe,new Map(history.recipe.frames.map(q=>[q.n,R.apply(t,q,0,patch,q.n===12)])));
 history.save(next);
 assert.equal(pixel(next.frames[2],30,22),255);
 assert.equal(pixel(next.frames[2],33,22),255);
 assert.equal(pixel(next.frames[2],34,22),0);
 assert.equal(pixel(next.frames[1],33,22),0);
 assert.equal(pixel(next.frames[0],33,22),0);
 assert.ok(history.step());assert.equal(history.recipe.frames[2],locked);
 assert.ok(history.step(false));assert.deepEqual(history.recipe,next);
 assert.ok(history.step());history.save(R.reset(history.recipe,13));
 assert.equal(history.redo,false);assert.deepEqual(history.recipe,recipe)
});
test('补框 · 保留原始、手工与传播值，继承物件开关和强度后重新合成',()=>{
 const old=R.freeze(t,{...r,strength:30,visible:[true,false],frames:[brush('erase')]});
 const draft=P.draft({w,h,first:12,last:13,origin:12},old);
 draft.add([12,'anchor',100,track.samples[0][3]],undefined,{layers:f.layers});
 draft.add([13,'auto',93,track.samples[0][3]],undefined,{layers:f.layers});
 const next=draft.finish();
 assert.deepEqual(next,R.freeze(t,next.refine));
 assert.ok(next.refine.frames[0].layers[0].guard);
 assert.equal(R.decode(t,next.samples[0][3])[at(33,21)],0);
 const frame=R.decode(t,next.samples[1][3]);
 assert.equal(frame[at(45,18)],0);assert.equal(frame[at(34,21)],27);
 const cont=P.draft({w,h,first:12,last:12,origin:12,alpha:old.samples[0][3]},old);
 cont.add(old.samples[0],undefined,{layers:[{base:old.samples[0][3]}]});
 assert.deepEqual(cont.finish().refine.frames[0].layers,old.refine.frames[0].layers);
 const bad=P.draft({w,h,first:12,last:13,origin:12});
 bad.add([12,'anchor',100,base],undefined,{layers:f.layers});
 bad.add([13,'auto',60,base]);
 assert.throws(()=>bad.finish(),/缺帧/)
});
test('工程 · 校验分层和色样，接受旧 v3，RGB 去色溢不写透明度',()=>{
 const before=Uint8ClampedArray.of(246,10,87,101,55,39,65,21);
 const delta=d=>VM.packAlpha(Uint8Array.of(128+d,0));
 const rgb=[delta(28),delta(-52),delta(16)];
 assert.deepEqual([...R.tintPixels(before.slice(),rgb,50)],[255,0,95,101,55,39,65,21]);
 assert.deepEqual(R.tintPixels(before.slice(),rgb,0),before);
 const style={...r,palette:[[1,2,3]],frames:[{...f,tint:rgb}]};
 assert.ok(VM.valid({...track,refine:style}));
 const legacy={...t,samples:track.samples};
 assert.deepEqual(R.freeze(legacy,R.start(legacy)).samples,legacy.samples);
 for(const bad of [{v:2},{visible:[true]},{visible:[true,1]},{enabled:1},{strength:110},{strength:22.5},
  {frames:[]},{palette:[[1,2,-3]]},{palette:Array(17).fill([0,2,3])},{other:0},...[{n:13},{state:'hidden'},
  {layers:[{base,mask:prop}]},{layers:[{base,auto:'1!'}]},{layers:[{base,unknown:prop}]},
  {tint:['',base]},{layers:Array(10).fill({base})}].map(m=>({frames:[{...f,...m}]}))])
  assert.equal(VM.valid({...track,refine:{...style,...bad}}),false,JSON.stringify(bad).slice(0,40));
 assert.deepEqual(P.range({d:90},{kind:'image',width:w,height:h},0),{
  w,h,fps:30,nativeFrames:1,first:0,last:0,origin:0,still:true
 })
})
test('手动归属 · 拆分和双向传播保持原始透明度，隐藏与重置可逆',()=>{
 const patch=paint('transfer',33,21);
 const next=R.transfer(t,r,f,1,patch);
 assert.deepEqual(R.merged(t,r,next),R.merged(t,r,f));
 assert.equal(R.merged(t,{...r,visible:[true,false]},next)[at(33,21)],0);
 assert.equal(R.merged(t,{...r,visible:[false,true]},next)[at(34,21)],90);
 assert.equal(R.transfer(t,r,brush('protect'),1,patch,false).layers[0].base,base);
 assert.equal(R.transfer(t,r,brush('protect'),1,patch,false).layers.length,2);
 assert.deepEqual(R.clear(next),f);
 assert.throws(()=>R.transfer(t,r,f,0,patch));
 const rows=Array.from({length:1061},(_,n)=>({...f,n}));
 const batches=R.batches({...r,frames:rows});
 assert.equal(batches.length,3);
 assert.equal(batches[0].rows.at(-2)[0],batches[1].rows[0][0]);
 assert.equal(batches.at(-1).after,rows.length);
 assert.equal(batches.reduce((n,b)=>n+b.after-b.start,0),rows.length)
});
test('局部去杂色 · 稀疏区域与整图精确一致',()=>{
 const colors=[code((x,y)=>x===34&&y>11&&y<39?112:0),code((x,y)=>x===21&&y===35?188:0),''];
 const input=new Uint8ClampedArray(w*h*4).fill(56);
 const roi=R.tintBounds(colors,w,h);
 assert.deepEqual(roi,{x:21,y:12,width:14,height:27,w,h});
 const full=R.tintPixels(input.slice(),colors,70);
 const part=R.tintPixels(new Uint8ClampedArray(roi.width*roi.height*4).fill(56),colors,70,roi);
 for(let y=0;y<roi.height;y++){
  const start=4*at(roi.x,y+roi.y);
  assert.deepEqual(full.slice(start,start+4*roi.width),part.slice(y*4*roi.width,(y+1)*4*roi.width))
 }
 assert.ok(input.every(i=>i===56))
})
test('补框更换物件排序 · 显隐和手工修正跟随物件，保留独立手绘层',()=>{
 const second=code((x,y)=>x>5&&x<=11&&y===35?255:0);
 const unique=code((x,y)=>x>42&&x<55&&y===5?255:0);
 const frame={...f,layers:[...f.layers,{base:second}]};
 const locked=R.apply(t,frame,2,paint('erase',10,35));
 const custom=R.apply(t,locked,3,paint('keep',49,24));
 const prior=R.freeze(t,{...r,visible:[true,false,true,false],frames:[custom]});
 const task=P.draft({w,h,first:12,last:12,origin:12},prior);
 const layers=[f.layers[0],{base:second},{base:unique},f.layers[1]];
 const fresh=R.output(t,{...r,visible:[true,true,true,true]},{...f,layers});
 task.add([12,'anchor',100,fresh[3]],undefined,{layers});
 const result=task.finish();
 assert.deepEqual(result,task.finish());
 assert.deepEqual(result.refine.visible,[true,false,true,false,true]);
 const next=result.refine.frames[0];
 assert.deepEqual(next.layers.slice(0,4),custom.layers);
 assert.deepEqual(next.layers[4],{base:unique});
 const pixels=R.decode(t,result.samples[0][3]);
 assert.equal(pixels[at(45,18)],0);
 assert.equal(pixels[at(10,35)],0);
 assert.equal(pixels[at(48,5)],255);
 assert.deepEqual(result,R.freeze(t,result.refine))
});
test('自动排除的原始像素可按笔刷找回，重置及撤销不丢备份',()=>{
 const excluded=code((x,y)=>x>=46&&x<53&&y===10?217:0);
 const frame=R.put(f,0,{...f.layers[0],excluded});
 const recipe={...r,frames:[frame]},initial=R.freeze(t,recipe);
 const history=R.session(JSON.parse(JSON.stringify(initial)));
 const restore=B.stroke(t,recipe,frame,0,{tool:'restore',points:[[47.5,10.5]],radius:1.5});
 const recovered=R.apply(t,frame,0,restore);
 assert.equal(pixel(recovered,47,10),217);
 assert.equal(pixel(recovered,52,10),0);
 history.save({...recipe,frames:[recovered]});
 history.save(R.reset(history.recipe,12));
 assert.deepEqual(R.freeze(t,history.recipe),initial);
 history.step();assert.equal(pixel(history.recipe.frames[0],47,10),217);
 assert.equal(history.recipe.frames[0].layers[0].excluded,excluded);
 assert.equal(VM.validDetail({layers:[{base},{base:prop,excluded}]},w,h),false)
});
test('原有画笔的整帧隐藏跨强度和显隐保持，恢复时保留原分层',()=>{
 const painted=R.apply(t,f,1,paint('erase',45,18));
 const recipe={...r,frames:[painted]};
 const muted=R.correct(t,recipe,painted,null);
 const next={...recipe,frames:[muted]};
 for(const visible of [[true,true],[false,true],[true,false]]){
  for(const strength of [0,50,100]){
   const mode={...next,visible,strength};
   assert.deepEqual(R.freeze(t,mode).samples,[[12,'hidden',0,'']]);
   assert.ok(!R.merged(t,mode,muted).some(Boolean));
   assert.ok(R.merged(t,mode,muted,true).some(Boolean))
  }
 }
 assert.deepEqual(R.unmute(muted),painted);
 assert.deepEqual(R.reset(next),r);
 assert.equal(VM.valid({...track,refine:next}),false);
 const recovered=R.correct(t,next,muted,auto);
 assert.equal(R.output(t,next,recovered)[3],auto)
});
test('外部合成修正保留物件来源，不把修改放到隐藏的人体层',()=>{
 for(const visible of [[true,true],[false,true]]){
  const recipe={...r,visible};
  const current=R.merged(t,recipe,f);
  current[at(46,18)]=120;
  current[at(52,18)]=191;
  const changed=R.correct(t,recipe,f,VM.packAlpha(current));
  assert.deepEqual(R.merged(t,recipe,changed),current);
  assert.equal(R.resolve(t,recipe,changed.layers[1])[at(46,18)],120);
  assert.equal(R.resolve(t,recipe,changed.layers[0])[at(46,18)],0);
  assert.equal(R.output(t,recipe,changed)[1],'anchor');
  if(!visible[0])assert.deepEqual(changed.layers[0],f.layers[0])
 }
});

test('相连去背 · 外侧取样、前景色样、保护区和相同底色被线稿隔开',()=>{
 const pixels=new Uint8ClampedArray(w*h*4);
 const bg=[201,172,111],fg=[55,22,12],mixed=[190,184,110];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const color=x<31&&x!==28?fg:x===32&&y===22?mixed:bg;
  pixels.set([...color,255],at(x,y)*4)
 }
 const options={samples:[bg],foreground:[mixed],range:5,radius:10,tolerance:18};
 const lock=R.apply(t,f,0,paint('protect',33,20,{radius:.5}));
 const patch=B.stroke(t,r,lock,0,{...options,tool:'key',points:[[33,21]]},pixels);
 const out=R.apply(t,lock,0,patch);
 assert.equal(pixel(out,28),255);
 assert.equal(pixel(out,31),0);
 assert.equal(pixel(out,32,22),255);
 assert.equal(pixel(out,33,20),255);
 assert.equal(pixel(out,30),255);
 assert.equal(pixel(out,33,37),255);
 assert.equal(pixel(out,34),0);
 assert.throws(()=>paint('key',33,21,{},pixels),/背景/);
 const snap=brush('snap',33,21,{range:5},pixels);
 assert.equal(pixel(snap,33),0);
 assert.equal(pixel(snap,30),255)
});
test('手动净化 · 替换自动去色溢，不叠加，独立显隐、局部恢复与全局重置',()=>{
 const pixels=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)pixels.set(
  [...(x<34?[187,83,60]:x===34?[108,146,153]:[65,180,203]),255],at(x,y)*4);
 const delta=code((x,y)=>x===34&&y===21?100:0);
 const frame={...f,tint:[delta,'','']};
 const cleaned=paint('purify',34,21,{range:5},pixels);
 const next=R.apply(t,frame,0,cleaned);
 const edit=R.change(r,new Map([[12,next]]));
 assert.equal(edit.v,2);assert.ok(VM.valid(R.freeze(t,edit)));
 assert.equal(pixel(next,34),90);
 const read=(fr,style=edit)=>{
  const plan=R.colorPlan(style,fr,w,h),result=pixels.slice();
  if(!plan)return result[at(34,21)*4];
  const {x,y,width,height}=plan.roi;
  const buf=new Uint8ClampedArray(width*height*4);
  for(let j=0;j<height;j++)buf.set(pixels.subarray(at(x,y+j)*4,at(x+width,y+j)*4),j*width*4);
  plan.apply(buf);return buf[((21-y)*width+34-x)*4]
 };
 assert.ok(read(next)>177);
 assert.equal(read(next),read(next,{...edit,enabled:false}));
 assert.equal(read(next),read(next,{...edit,strength:0}));
 assert.equal(read(frame),80);
 assert.equal(read(R.apply(t,next,0,paint('reset',34,21))),80);
 assert.equal(read(R.apply(t,next,0,paint('restore',34,21))),80);
 assert.equal(read(R.apply(t,next,0,paint('colorKeep',34,21,{samples:[[108,146,153]]},pixels))),108);
 assert.equal(read(R.rebase(frame,next)),read(next));
 assert.deepEqual(R.reset(edit).frames,[frame]);
 const prop=R.transfer(t,edit,next,1,{mask:cleaned.mask,value:''});
 assert.equal(read(prop),read(next));
 assert.equal(read(prop,{...edit,visible:[true,false]}),80);
 const broken=structuredClone(R.freeze(t,edit));
 delete broken.refine.frames[0].layers[0].shiftG;
 assert.equal(VM.valid(broken),false)
});

test('多帧场景复查 · 初始值、重算输入、最终边缘与手工区域独立保存',()=>{
 const scene=code((x,y)=>x>=12&&x<31&&y>=10&&y<39?255:0);
 const edge=code((x,y)=>x>=12&&x<=31&&y>=10&&y<39?x===31?78:255:0);
 const part={base,scene,auto:edge};
 const task=P.draft({w,h,first:12,last:12,origin:12});
 task.add([12,'anchor',100,edge],undefined,{layers:[part]});
 const result=task.finish(),recipe=result.refine,frame=recipe.frames[0];
 assert.equal(recipe.v,2);
 assert.equal(VM.valid(result),true);
 assert.equal(R.output(result,recipe,frame)[3],edge);
 assert.equal(R.output(result,{...recipe,enabled:false},frame)[3],base);
 assert.equal(R.merged(t,recipe,frame,true)[at(33,21)],255);
 assert.equal(R.merged(t,recipe,frame)[at(33,21)],0);
 assert.equal(R.merged(t,{...recipe,strength:50},frame)[at(33,21)],128);
 const painted=R.apply(t,frame,0,paint('keep',33,21));
 const custom=R.change(recipe,new Map([[12,painted]]));
 assert.deepEqual(R.batches(custom,2)[0].rows,[[12,scene]]);
 assert.equal(R.merged(t,custom,painted)[at(33,21)],255);
 assert.deepEqual(R.reset(custom),recipe);
 assert.deepEqual(R.freeze(t,R.reset(custom,12)),result);
 assert.equal(VM.validDetail({layers:[{base},{...part}]},w,h),false);
 assert.equal(VM.validDetail({layers:[{base,scene}]},w,h),false);
 assert.equal(VM.validDetail({layers:[{base,scene:'x',auto}]},w,h),false);
 assert.equal(VM.valid({...result,refine:{...r,frames:[frame]}}),false)
});
