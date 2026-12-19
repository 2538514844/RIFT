// Tool transactions contain editing data only. Rendered controls and undo history belong to the host.
const ToolRuntime=(()=>{
 const node=typeof module!=='undefined';
 const engine=node?require('./tool-engine.js'):RiftTools;
 const tracks=node?require('./tracks.js'):Tracks;
 const spec=node?require('./tool-spec.js'):ToolSpec;
 const multi=node?require('./layer-group.js'):LayerGroup;
 const model=node?require('./model.js'):{locate,validate,span};
 const curveOK=node?require('./model.js').validCurve:validCurve;
 const schema='rift-host/1';
 const error=message=>({error:message});
 function target(doc,selection,subject){
  return doc.clips.find(c=>c.id===selection?.clipId)||
   (!subject&&doc.parts?.find(p=>p.lane==='fx'&&p.id===selection?.clipId))
 }
 function checkTarget(doc,c,subject){
  if(!c)return '请重新选择片段';
  if(doc.lock.fx||subject&&doc.lock.v)return '请先解锁相关轨道';
  if(doc.hide.fx||subject&&doc.hide.v)return '请先显示画面和运镜轨';
  if(!subject&&!c.lane&&doc.parts?.some(p=>p.lane==='fx')){
   const start=tracks.starts(doc).map.get(c.id);
   if(tracks.items(doc,false).some(p=>p.lane==='fx'&&!p.embedded&&tracks.overlaps(p,{start,d:c.d})))
    return '这段画面已有独立运镜，请选中运镜或先分割画面'
  }
 }
 function signature(doc,c,selection,subject){
  const pos=tracks.starts(doc).map;
  return JSON.stringify([c,selection,c.lane?pos.get(c.bind):pos.get(c.id),
   subject?[doc.masks,doc.marks,doc.flashes,Array.from(pos)]:null])
 }
 // Only the requested curves or marker references enter the calculator. Merge checked output
 // into the host's data here. Neither a public preview nor a calculator owns the project.
 function checkPoints(source,step,selection,insert,axes){
  const range=step.selection;
  if(!Number.isInteger(range.start)||!Number.isInteger(range.end)||range.start<0||range.end>source.d||
     range.start>=range.end||!Array.isArray(range.axes)||!range.axes.length||
     new Set(range.axes).size!==range.axes.length||range.axes.some(k=>!axes.includes(k)))return false;
  for(const k of axes){
   const original=source.keys[k]||[],next=step.clip.keys[k]||[];
   if(!range.axes.includes(k)||!insert&&!selection.axes.includes(k)){
    if(JSON.stringify(original)!==JSON.stringify(next))return false;
    continue
   }
   const before=insert?[]:selection.frames?.[k]??original.filter(([f])=>f>=selection.start&&f<selection.end).map(([f])=>f);
   const after=range.frames?.[k];
   if(!Array.isArray(after)||!insert&&before.length!==after.length||
      !after.every((f,i)=>Number.isInteger(f)&&f>=range.start&&f<range.end&&(!i||f>after[i-1])))return false;
   const selected=new Set(before),changed=new Set(after);
   const keep=original.filter(([f])=>!selected.has(f)),rest=next.filter(([f])=>!changed.has(f));
   if(rest.length!==next.length-after.length||keep.length!==rest.length||
     keep.some((p,i)=>JSON.stringify(p)!==JSON.stringify(rest[i])))return false
  }
  return true
 }
 function calculate(doc,c,selection,anchor,definition,values){
  engine.check(definition);
  engine.checkValues(definition,values);
  const subject=definition.selection==='subject',axes=engine.axesOf(definition);
  const denied=()=>{throw Error('工具结果越过允许的写入范围')};
  if(subject){
   const scope={clips:doc.clips.map(({id,d})=>({id,d})),lock:{},marks:doc.marks,
    masks:doc.masks?.map(({id})=>({id})),flashes:doc.flashes};
   const result=engine.preview(structuredClone(scope),selection,anchor,definition,values);
   if(result.error)return error(result.error);
   const {effect,doc:next}=result,action=definition.action;
   const unchanged=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
   if(!unchanged({...next,flashes:scope.flashes},scope))denied();
   const old=doc.flashes?.find(e=>e.markId===selection.markId);
   const expected={clipId:c.id,markId:selection.markId,maskId:selection.maskId,
    d:values[action.duration],color:values[action.color]};
   if(old?.mask)expected.mask={...old.mask,maskId:selection.maskId};
   if(!unchanged(effect,expected))denied();
   const others=(doc.flashes||[]).filter(e=>e.markId!==selection.markId);
   if(!unchanged(next.flashes,[...others,effect]))denied();
   return {...result,doc:{...doc,flashes:next.flashes}}
  }
  const keys=Object.fromEntries(axes.filter(k=>c.keys[k]).map(k=>[k,c.keys[k]]));
  const source={id:c.id,d:c.d,fx:c.fx,keys,...(c.lane?{lane:c.lane}:{})};
  const scope=c.lane?{clips:[],parts:[source],lock:{}}:{clips:[source],lock:{}};
  const result=engine.preview(structuredClone(scope),selection,anchor,definition,values);
  if(result.error)return error(result.error);
  function restore(step){
   const {clip}=step;
   spec.exact(clip,Object.keys(source));
   if(clip.id!==c.id||clip.d!==c.d||clip.lane!==c.lane||step.selection?.clipId!==c.id||
     clip.fx!==(definition.selection==='playhead'&&!c.fx?'自定变换':c.fx)||
     !Object.keys(keys).every(k=>Object.hasOwn(clip.keys,k))||
     !Object.keys(clip.keys).every(k=>axes.includes(k)&&curveOK(k,clip.keys[k],c.d))||
     !checkPoints(source,step,selection,definition.selection==='playhead',axes))denied();
   return {...step,clip:{...c,fx:clip.fx,keys:{...c.keys,...clip.keys}}}
  }
  const output=restore(result);
  if(output.steps)output.steps=output.steps.map(restore);
  return output
 }
 function compose(doc,selection,anchor,t,values,assets){
  engine.check(t);engine.checkValues(t,values);
  if(!Number.isInteger(anchor)||anchor<0||anchor>=model.span(doc))spec.fail('请选择工程中的时间锚点');
  const main=model.locate(doc,anchor),c=main.c;
  if(c.id!==selection?.clipId)spec.fail('时间锚点不在所选画面');
  if(doc.lock.v||doc.hide.v)spec.fail('请先显示并解锁目标画面');
  let next=doc;
  if(t.motion){
   const problem=checkTarget(doc,c,false);
   if(problem)spec.fail(problem);
   if(multi.bundle(t.motion)){
    const updated=multi.insertKeys(c,main.local,t.motion);
    next={...doc,schema:'rift-ui/0.6-edit',clips:doc.clips.map(q=>q===c?updated:q)}
   }else{
    const axes=engine.axesOf(t.motion);
    const range={clipId:c.id,axes,start:selection.start??0,end:selection.end??c.d};
    const result=calculate(doc,c,range,main.local,t.motion,multi.args(t,'motion',values));
    if(result.error)spec.fail(result.error);
    if(result.changed)next={...doc,clips:doc.clips.map(q=>q===c?result.clip:q)}
   }
  }
  if(t.flash){
   const problem=checkTarget(doc,c,true);
   if(problem)spec.fail(problem);
   const mark=tracks.items(doc).find(p=>p.lane==='m'&&p.start===anchor);
   const markId=doc.marks[mark?.id]?.uid;
   if(!markId)spec.fail('请以绑定灰度蒙版的工程标记为锚点');
   const refs={clipId:c.id,markId,maskId:selection.flashMask};
   const result=calculate(next,c,refs,main.local,t.flash,multi.args(t,'flash',values));
   if(result.error)spec.fail(result.error);
   if(result.changed)next=result.doc
  }
  const metadata=assets.map(({kind,frames,fps,nativeFrames})=>({kind,frames,fps,nativeFrames}));
  next=multi.place(next,t,anchor,main,metadata,selection.bindings,values);
  const problem=tracks.conflict(next);
  if(problem)spec.fail(problem);
  if(!model.validate(next,assets))spec.fail('图层、时长或参数无效，请检查绑定的素材和蒙版');
  return {doc:next,changed:next!==doc,anchor,count:t.layers.length+Number(!!t.motion)+Number(!!t.flash)}
 }
 function create({singlePreview=false,media=()=>[]}={}){
  const tickets=new WeakMap();
  let revision=0;
  function stage(doc,selection,anchor,definition,values){
   if(singlePreview)revision++;
   try{
    if(multi.is(definition)){
     const assets=media();
     const draft=structuredClone(compose(doc,selection,anchor,definition,values,assets));
     if(draft.changed)tickets.set(draft,{doc,assets,revision,stamp:JSON.stringify([doc,selection]),anchor,
      definition:structuredClone(definition),values:structuredClone(values)});
     return draft
    }
    const subject=definition?.selection==='subject';
    const c=target(doc,selection,subject),problem=checkTarget(doc,c,subject);
    if(problem)return error(problem);
    const draft=structuredClone(calculate(doc,c,structuredClone(selection),anchor,definition,values));
    if(!draft.changed)return draft;
    tickets.set(draft,{doc,c,subject,revision,stamp:signature(doc,c,selection,subject),anchor,
     definition:structuredClone(definition),values:structuredClone(values)});
    return draft
   }catch(e){return error(e?.message||'工具预览失败')}
  }
  function commit(doc,selection,draft){
   const ticket=tickets.get(draft);
   if(!ticket||ticket.revision!==revision)return error('请重新预览工具');
   tickets.delete(draft);
   try{
    const {subject,c,stamp,anchor,definition,values}=ticket;
    if(multi.is(definition)){
     const assets=media();
     if(doc!==ticket.doc||JSON.stringify([doc,selection])!==stamp||assets.length!==ticket.assets.length||
      assets.some((a,i)=>Object.keys(a).length!==Object.keys(ticket.assets[i]).length||
       Object.keys(a).some(k=>a[k]!==ticket.assets[i][k])))return error('工程或素材已变化，请重新预览');
     return compose(doc,selection,anchor,definition,values,assets)
    }
    if(doc!==ticket.doc||target(doc,selection,subject)!==c||signature(doc,c,selection,subject)!==stamp)
     return error('选区或工程已变化，请重新预览');
    const problem=checkTarget(doc,c,subject);
    if(problem)return error(problem);
    // Recompute from the checked input. The public preview object is never applied as a patch.
    const result=calculate(doc,c,structuredClone(selection),anchor,definition,values);
    if(!result.changed)return error(result.error||'没有可应用的改动');
    const key=c.lane?'parts':'clips';
    const next=subject?result.doc:{...doc,[key]:doc[key].map(item=>item===c?result.clip:item)};
    const conflict=tracks.conflict(next);
    if(conflict)return error(conflict);
    return {...result,doc:next}
   }catch(e){return error(e?.message||'工具应用失败')}
  }
  return {stage,commit,discard:draft=>tickets.delete(draft)}
 }
 return {schema,create,target}
})();
if(typeof module!=='undefined')module.exports=ToolRuntime;
