// Tool transactions contain editing data only. Rendered controls and undo history belong to the host.
const ToolRuntime=(()=>{
 const node=typeof module!=='undefined';
 const engine=node?require('./tool-engine.js'):RiftTools;
 const tracks=node?require('./tracks.js'):Tracks;
 const schema='rift-host/1';
 const error=message=>({error:message});
 function target(doc,selection,subject){
  return doc.clips.find(c=>c.id===selection?.clipId)||
   (!subject&&doc.parts?.find(p=>p.lane==='fx'&&p.id===selection?.clipId))
 }
 function checkTarget(doc,c,subject){
  if(!c)return '请重新选择片段';
  if(doc.lock.fx||subject&&doc.lock.v)return '请先解锁相关轨道';
  if(subject&&(doc.hide.v||doc.hide.fx))return '请先显示画面和运镜轨';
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
 function create(){
  const tickets=new WeakMap();
  function stage(doc,selection,anchor,definition,values){
   try{
    const subject=definition?.selection==='subject';
    const c=target(doc,selection,subject),problem=checkTarget(doc,c,subject);
    if(problem)return error(problem);
    const draft=engine.preview(doc,selection,anchor,definition,values);
    if(!draft.changed)return draft;
    tickets.set(draft,{doc,c,subject,stamp:signature(doc,c,selection,subject),anchor,
     definition:structuredClone(definition),values:structuredClone(values)});
    return draft
   }catch(e){return error(e.message||'工具预览失败')}
  }
  function commit(doc,selection,draft){
   const ticket=tickets.get(draft);
   if(!ticket)return error('请重新预览工具');
   tickets.delete(draft);
   try{
    const {subject,c,stamp,anchor,definition,values}=ticket;
    if(doc!==ticket.doc||target(doc,selection,subject)!==c||signature(doc,c,selection,subject)!==stamp)
     return error('选区或工程已变化，请重新预览');
    const problem=checkTarget(doc,c,subject);
    if(problem)return error(problem);
    // Recompute from the checked input. The public preview object is never applied as a patch.
    const result=engine.preview(doc,selection,anchor,definition,values);
    if(!result.changed)return error(result.error||'没有可应用的改动');
    const key=c.lane?'parts':'clips';
    const next=subject?result.doc:{...doc,[key]:doc[key].map(item=>item===c?result.clip:item)};
    const conflict=tracks.conflict(next);
    if(conflict)return error(conflict);
    return {...result,doc:next}
   }catch(e){return error(e.message||'工具应用失败')}
  }
  return {stage,commit,discard:draft=>tickets.delete(draft)}
 }
 return {schema,create,target}
})();
if(typeof module!=='undefined')module.exports=ToolRuntime;
