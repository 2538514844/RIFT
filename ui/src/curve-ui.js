// A manual motion edit is visible while dragging, but is not a project change until release.
const CurveUI=(()=>{
 let gesture=null,selection=null;
 function active(){
  const {c,local}=current(),points=c.keys[prop]||[];
  const explicit=selection?.points===points;
  const pivot=explicit?selection.pivot:Math.max(0,points.findLastIndex(p=>p[0]<=local));
  const indices=explicit?selection.indices:points.length?[pivot]:[];
  return {pivot,indices,segment:points.length>=2?Math.min(points.length-2,pivot):-1}
 }
 function commit(points,frame=f){
  const c=sel();
  if(!validCurve(prop,points,c.d)||cannotAdd('fx'))return tell('请检查曲线范围和点数');
  if(JSON.stringify(c.keys[prop])===JSON.stringify(points))return;
  const before=active();
  mutate(()=>{
   doc.schema=Layers.version;c.keys[prop]=points;c.fx||='自定变换';f=frame;
   if(selection&&before.indices.every(i=>i<points.length))selection={...before,points}
  },'fx')
 }
 function markup(){
  return '<div class="row curve-mode"><select id="segmentMode" aria-label="本段插值">'+
   Object.entries(Curves.modes).map(([v,s])=>'<option value="'+v+'">'+s+'</option>').join('')+
   '</select><button id="linkHandles" title="联动时保持两侧切线同向，断开后独立调节"></button><span class="dim" id="curveCount"></span></div>'+
   '<div class="row curve-tools"><select id="curveScope" aria-label="复制范围"><option value="segment">单段</option><option value="axis">整条</option></select>'+
   '<button id="curveCopy">复制</button><button id="curvePaste">粘贴</button><button id="curveLibrary">预设</button></div>'
 }
 function sync(){
  if(!$('segmentMode'))return;
  const {indices,pivot,segment}=active(),c=live(sel()),a=c.keys[prop]||[];
  const linked=a[pivot]?.[2]?.linked;
  const mode=a[segment]?.[2]?.mode||c.ease;
  $('segmentMode').disabled=segment<0;
  $('segmentMode').value=mode;
  $('linkHandles').disabled=!pivot||pivot===a.length-1;
  $('linkHandles').setAttribute('aria-pressed',String(!!linked));
  on($('linkHandles'),linked);set('linkHandles',linked?'已联动':'已断开');
  for(const k of ['smooth','linear'])on($(k),mode===k);
  set('curveCount',indices.length>1?indices.length+' 点':segment<0?'至少两点':'第 '+(segment+1)+' 段')
 }
 function handles(points,x,y,{indices,pivot,segment},ease,lo,hi,visible,spacing){
  let svg='';
  for(const i of new Set([segment,pivot-1])){
   const a=points[i],b=points[i+1];
   if(!a||!b||!visible(a[0])||!visible(b[0]))continue;
   const mode=a[2]?.mode||ease;
   if(mode==='hold')continue;
   const c=Curves.controls(a,b,ease,lo,hi);
   for(const [side,j,p,q] of [['out',i,a,c[1]],['in',i+1,b,c[2]]]){
    if(i!==segment&&j!==pivot)continue;
    const px=x(p[0]),py=y(p[1]),hx=x(q[0]),hy=y(q[1]);
    // Ease-in/out can place a control exactly on its key. Separate the hit
    // target on short accents, keeping the underlying cubic unchanged.
    const shift=Math.hypot(hx-px,hy-py)<spacing?px+(side==='out'?spacing:-spacing)-hx:0;
    svg+='<path d="M'+px+' '+py+' L'+(hx+shift)+' '+hy+'" stroke="#baa3f6" stroke-width="1.25"'+(shift?' stroke-dasharray="2 2"':'')+'/>'+
     '<circle data-h="'+side+'" data-index="'+j+'" data-shift="'+shift+'" r="4" cx="'+(hx+shift)+'" cy="'+hy+'" fill="#baa3f6" stroke="#181a1f"><title>'+(side==='in'?'左':'右')+'手柄 · 拖动自定义</title></circle>'
   }
  }
  return {svg,selected:new Set(indices)}
 }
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
   else if(mutate(()=>{
    if(extendedKeys(clip.keys))doc.schema=Layers.version;
    if(selection?.points===source.keys[axis])selection.points=clip.keys[axis];
    Object.assign(source,clip);f=nextFrame
   },'fx'))return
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
  CurvePresets.bind();
  const setMode=mode=>{
   const {segment,indices}=active(),points=structuredClone(sel().keys[prop]||[]);
   if(segment<0)return tell('请先添加两个关键帧');
   for(const i of indices.length>1?indices:[segment]){
    if(!points[i+1])continue;
    if(mode==='bezier'){
     const [,lo,hi]=PARAMS[prop],a=points[i],b=points[i+1];
     Curves.assign(a,b,Curves.controls(a,b,sel().ease,lo,hi))
    }else Curves.set(points,i,mode)
   }
   commit(points)
  };
  $('segmentMode').onchange=e=>setMode(e.target.value);
  for(const k of ['smooth','linear'])click(k,()=>setMode(k));
  click('linkHandles',()=>{
   const points=structuredClone(sel().keys[prop]),{pivot}=active(),a=points[pivot];
   const meta=a[2]??={};
   if(meta.linked)meta.linked=false;
   else{
    meta.linked=true;
    const [,lo,hi]=PARAMS[prop],ctrl=Curves.controls(a,points[pivot+1],sel().ease,lo,hi);
    Curves.handle(points,pivot,'out',...ctrl[1],sel().ease,lo,hi)
   }
   commit(points)
  });
  bindGesture(el,e=>{
   if(e.button!==0||gesture)return;
   const {p,h,index}=e.target.dataset,i=+(p??index);
   e.preventDefault();
   const r=el.getBoundingClientRect(),{c,start}=current(),points=c.keys[prop];
   if(p==null&&!h){
    selection=null;
    stop();go(start+clamp(Math.round((e.clientX-r.left-13)/(r.width-26)*(c.d-1)),0,c.d-1));
    graph();return
   }
   if(!begin(el,e,prop,i))return;
   const prior=selection?.points===points?selection.indices:[];
   let indices=prior.includes(i)?prior:[i];
   if(!h&&e.shiftKey)indices=prior.includes(i)&&prior.length>1?prior.filter(j=>j!==i):[...new Set([...prior,i])];
   if(!h)selection={points,indices,pivot:indices.includes(i)?i:indices.at(-1)};
   gesture.indices=indices;gesture.handle=h;graph()
  },e=>{
   if(gesture?.el!==el||e.pointerId!==gesture.id)return;
   const {point:i,axis,source,start,x,y,bounds:{lo,hi},handle,indices}=gesture;
   const r=el.getBoundingClientRect(),[,min,max]=PARAMS[axis];
   const from=source.keys[axis];
   let points,frame=gesture.frame;
   if(handle){
    points=structuredClone(from);
    Curves.handle(points,i,handle,(e.clientX-r.left-13)*(source.d-1)/(r.width-26),
     hi-(e.clientY-r.top-13)*(hi-lo)/(r.height-26),source.ease,min,max)
   }else{
    points=Curves.move(from,indices,(e.clientX-x)*(source.d-1)/(r.width-26),-(e.clientY-y)*(hi-lo)/(r.height-26),source.d,min,max);
    frame=start+points[i][0]
   }
   update({...source,keys:{...source.keys,[axis]:points}},frame)
  })
 }
 window.addEventListener('blur',cancel);
 return {active,commit,markup,handles,sync,bindSlider,bindGraph,cancel,get dragging(){return !!gesture},get clip(){return gesture?.clip},get bounds(){return gesture?.bounds}}
})();
