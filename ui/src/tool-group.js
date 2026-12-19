// Groups embed their definitions. The host never resolves names or reads a project to expand them.
const ToolGroup=(()=>{
 const node=typeof module!=='undefined';
 const spec=node?require('./tool-spec.js'):ToolSpec;
 const frames=node?require('./keyframes.js'):Keyframes;
 const schema='rift-group/1',maxDepth=3,maxSteps=8,maxParams=24;
 const is=t=>t?.schema===schema;
 const {fail}=spec;
 const axesOf=t=>spec.curves.filter(k=>t.capabilities.includes(spec.axes[k].capability));
 function check(t){
  let count=0,params=0;
  const stack=new Set();
  function visit(item){
   if(stack.has(item?.id))fail('组合不能循环引用自身');
   if(!is(item)){
    spec.check(item);
    if(item.selection==='subject')fail('背景闪色需要单独选择标记和蒙版');
    if(++count>maxSteps||(params+=item.parameters.length)>maxParams)fail('组合展开后最多 8 步、24 个参数');
    return spec.axesOf(item)
   }
   spec.checkHeader(item,schema,['steps']);
   if(stack.size>=maxDepth)fail('组合最多嵌套 3 层');
   if(!Array.isArray(item.steps)||item.steps.length<2||item.steps.length>maxSteps)fail('组合需要 2 到 8 个步骤');
   stack.add(item.id);
   const keys=new Set();
   for(const step of item.steps){
    const axes=visit(step);
    if(item.selection==='keys'){
     if(step.selection!=='keys')fail('请把插入关键帧的工具放在开头');
    }else if(item.selection==='playhead'){
     if(step.selection==='keys'&&axes.some(k=>!keys.has(k)))fail('请先在对应曲线上插入关键帧');
    }else fail('组合选区类型无效');
    axes.forEach(k=>keys.add(k))
   }
   stack.delete(item.id);
   spec.checkCapabilities(item,[...keys]);
   return [...keys]
  }
  if(!is(t))fail('组合版本无效');
  visit(t);
  if(new TextEncoder().encode(JSON.stringify(t)).length>spec.maxBytes)fail('组合文件不能超过 64 KiB');
  return t
 }
 function create(id,name,steps){
  if(!Array.isArray(steps)||!steps.length)fail('请选择要组合的工具');
  const capabilities=[...new Set(steps.flatMap(s=>s.capabilities))];
  // A catalog item can appear twice. Match the independent copies obtained after a file round trip.
  const group=check({schema,id,name,selection:steps[0].selection,capabilities,steps});
  return JSON.parse(JSON.stringify(group))
 }
 // Each occurrence has its own controls, including two uses of the same tool.
 function leaves(t){
  return is(t)?t.steps.flatMap(leaves):[t]
 }
 const field=(i,id)=>'s'+(i+1)+'-'+id;
 function withDefaults(tool,values){
  const copy=JSON.parse(JSON.stringify(tool));
  leaves(copy).forEach((leaf,i)=>{
   for(const p of leaf.parameters)p.default=values[is(copy)?field(i,p.id):p.id]
  });
  return copy
 }
 function controls(t){
  return leaves(t).flatMap((step,i)=>spec.controls(step).map(p=>({
   ...p,id:field(i,p.id),when:p.when?field(i,p.when):undefined,stepIndex:i
  })))
 }
 function union(clipId,axes,ranges){
  return {clipId,axes,start:Math.min(...axes.map(k=>ranges[k].start)),end:Math.max(...axes.map(k=>ranges[k].end)),
   frames:Object.fromEntries(axes.map(k=>[k,ranges[k].frames]))}
 }
 function run(doc,selection,anchor,t,values,source,single){
  const axes=axesOf(t),ranges={},steps=[];
  const anchored=t.selection==='playhead',clipId=source.id;
  if(!anchored){
   if(!Array.isArray(selection.axes)||selection.axes.length!==axes.length||!axes.every(k=>selection.axes.includes(k)))
    fail('请选择组合需要的全部曲线');
   const start=frames.preview(doc,selection,0);
   if(start.error)return start;
   for(const k of axes)ranges[k]={start:selection.start,end:selection.end,frames:start.selection.frames[k]}
  }
  let clip=source;
  const list=source.lane?'parts':'clips';
  for(const [i,step] of leaves(t).entries()){
   const insert=step.selection==='playhead',keys=spec.axesOf(step);
   const range=insert?{clipId}:union(clipId,keys,ranges);
   const args=Object.fromEntries(step.parameters.map(p=>[p.id,values[field(i,p.id)]]));
   const view={...doc,[list]:doc[list].map(c=>c===source?clip:c)};
   const result=single(view,range,anchor,step,args);
   if(result.error)fail('第 '+(i+1)+' 步「'+step.name+'」'+result.error);
   clip=result.clip;
   for(const k of keys){
    const before=ranges[k],next=result.selection;
    const times=next.frames[k];
    if(insert&&before){
     ranges[k]={start:Math.min(before.start,next.start),end:Math.max(before.end,next.end),
      frames:before.frames.concat(times).sort((a,b)=>a-b)}
    }else if(step.action.type==='move'&&before){
     const delta=args[step.action.offset];
     ranges[k]={start:Math.max(0,before.start+delta),end:Math.min(source.d,before.end+delta),frames:times}
    }else if(insert)ranges[k]={start:next.start,end:next.end,frames:times}
   }
   steps.push({clip,selection:union(clipId,Object.keys(ranges),ranges),count:result.count})
  }
  const changed=axes.some(k=>JSON.stringify(source.keys[k])!==JSON.stringify(clip.keys[k]));
  const count=axes.reduce((n,k)=>n+ranges[k].frames.length,0);
  return {clip,steps,selection:union(clipId,axes,ranges),changed,count}
 }
 return {schema,maxDepth,maxSteps,maxParams,is,axesOf,check,create,leaves,withDefaults,controls,run}
})();
if(typeof module!=='undefined')module.exports=ToolGroup;
