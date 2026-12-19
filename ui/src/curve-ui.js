// A manual motion edit is visible while dragging, but is not a project change until release.
const CurveUI=(()=>{
 let gesture=null;
 function begin(el,event,axis,point){
  if(gesture||event.button!==0||blocked('fx')||cannotAdd('fx'))return false;
  stop();
  const {c,start,local}=current();
  gesture={source:c,project:doc,frame:f,start,local,axis,point,el,id:event.pointerId,
   x:event.clientX,y:event.clientY,bounds:point===undefined?null:el.bounds};
  el.setPointerCapture(event.pointerId);
  return true
 }
 function update(clip,frame){
  gesture.clip=clip;gesture.nextFrame=frame;
  f=frame;updateTime();syncParams();graph();paint()
 }
 function finish(commit){
  const state=gesture;
  if(!state)return;
  gesture=null;
  const {source,project,frame,nextFrame,clip,el,id,axis}=state;
  if(el.hasPointerCapture(id))el.releasePointerCapture(id);
  f=frame;
  if(commit&&doc===project&&source===sel()&&clip&&
    JSON.stringify(source.keys[axis])!==JSON.stringify(clip.keys[axis])){
   if(clip.keys[axis].length>5000)tell('单条曲线最多 5000 个点');
   else if(mutate(()=>{Object.assign(source,clip);f=nextFrame},'fx'))return
  }
  updateTime();syncParams();graph();paint()
 }
 const cancel=()=>finish(false);
 function bindGesture(el,down,move){
  el.onpointerdown=down;
  if(move)el.onpointermove=move;
  el.onpointerup=e=>{if(gesture?.el===el&&e.pointerId===gesture.id)finish(true)};
  el.onlostpointercapture=el.onpointercancel=()=>{if(gesture?.el===el)cancel()}
 }
 function bindSlider(el,k){
  let pointerInput=false;
  bindGesture(el,e=>{
   // A native range may keep emitting input after pointer cancellation. Only accept
   // keyboard edits or a live pointer gesture.
   pointerInput=true;
   if(!begin(el,e,k))e.preventDefault()
  });
  el.onkeydown=e=>{if(!gesture&&e.key!=='Escape')pointerInput=false};
  el.oninput=()=>{
   if(gesture?.el===el){
    const {source,local,frame}=gesture;
    const clip={...source,keys:{...source.keys},fx:source.fx||'自定变换'};
    put(clip,k,local,el.valueAsNumber);
    prop=k;$('prop').value=k;
    update(clip,frame);
    return
   }
   if(pointerInput||blocked('fx')||cannotAdd('fx')||cannotInsertKey(k))return syncParams();
   if(!mutate(()=>writeParam(k,el.valueAsNumber),'fx'))syncParams()
  };
 }
 function bindGraph(el){
  bindGesture(el,e=>{
   if(e.button!==0||gesture)return;
   const index=e.target.dataset.p;
   e.preventDefault();
   if(index==null){
    const r=el.getBoundingClientRect(),{c,start}=current();
    stop();go(start+clamp(Math.round((e.clientX-r.left-13)/(r.width-26)*(c.d-1)),0,c.d-1));
    return
   }
   begin(el,e,prop,+index)
  },e=>{
   if(gesture?.el!==el||e.pointerId!==gesture.id)return;
   const {point:i,axis,source,start,x,y,bounds:{lo,hi}}=gesture;
   const points=source.keys[axis].slice(),r=el.getBoundingClientRect();
   const [time,value]=points[i];
   const offset=Math.round((e.clientX-x)*(source.d-1)/(r.width-26));
   const frame=clamp(time+offset,i?points[i-1][0]+1:0,i===points.length-1?source.d-1:points[i+1][0]-1);
   const next=value-(e.clientY-y)*(hi-lo)/(r.height-26);
   points[i]=[frame,e.clientY===y?value:clamp(Math.round(next*10)/10,PARAMS[axis][1],PARAMS[axis][2])];
   update({...source,keys:{...source.keys,[axis]:points}},start+frame)
  })
 }
 window.addEventListener('blur',cancel);
 return {bindSlider,bindGraph,cancel,get dragging(){return !!gesture},get clip(){return gesture?.clip},get bounds(){return gesture?.bounds}}
})();
