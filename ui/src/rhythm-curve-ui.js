// Edit one tap with the same SVG plot, value handles and interpolation
// operations as the motion and subject inspectors.
const RhythmCurveUI=(()=>{
 const R=Rhythm;
 let drag=null;
 const local=h=>f-h.at;
 const frame=(h,t)=>clamp(h.at+t,0,span(doc)-1);
 const viewEnd=h=>Math.min(R.maxFrames,Math.ceil(R.duration(h)*1.25));
 const current=()=>$('rhythmEditor')?.entry;
 function mount(hit,locked,commit){
  const root=$('rhythmEditor');
  const s=root.entry={hit,locked,commit};
  function button(id,icon,label){
   return '<button id="'+id+'" title="'+label+'" aria-label="'+label+'">'+ico(icon)+'</button>'
  }
  root.innerHTML='<div class="row rhythm-fields"><label>强度 <input type="number" aria-label="卡点强度" id="rhythmValue" min="0" max="100" step="0.1"> %</label>'+
   (hit.kind==='shake'?'<label>频率 <input type="number" aria-label="振动频率" id="rhythmHz" min="0.1" max="30" step="0.1" value="'+hit.frequency+'"> Hz</label>':'<span class="dim">黑色覆盖</span>')+'</div>'+
   '<div class="graph"><svg id="rhythmPlot" aria-label="音乐卡点强度曲线" xmlns="http://www.w3.org/2000/svg"></svg></div>'+
   '<div class="row sc-scale"><span>0f</span><span id="rhythmLocal"></span><span id="rhythmEnd"></span></div>'+
   '<div class="row sc-tools"><select id="rhythmMode" aria-label="卡点曲线插值">'+
    Object.entries(Curves.modes).map(([m,name])=>'<option value="'+m+'">'+name+'</option>').join('')+'</select>'+
    button('rhythmLink','Link2','联动或断开当前点两侧的手柄')+
    button('rhythmBack','ChevronLeft','上一个关键帧')+button('rhythmKey','Diamond','增删中间关键帧（K）')+
    button('rhythmForward','ChevronRight','下一个关键帧')+'</div>';
  for(const [id,dir] of [['rhythmBack',-1],['rhythmForward',1]])click(id,()=>{
   const p=neighbour(hit,dir);if(p){stop();go(frame(hit,p[0]))}
  });
  for(const id of ['rhythmAt','rhythmDuration','rhythmHz'])if($(id))$(id).disabled=locked;
  if(!locked){
   const bind=(id,change)=>{
    const el=$(id);
    let before;
    el.onfocus=()=>{stop();before=el.value};
    el.onchange=()=>{
     if(current()!==s)return;
     try{
      const value=el.valueAsNumber;
      if(!el.validity.valid||!Number.isFinite(value))throw Error('请输入 '+el.min+' 到 '+el.max+' 之间的有效数值');
      change(value)
     }catch(error){tell(error.message)}
     if(current()===s){el.value=el.defaultValue;el.blur();sync()}
    };
    el.onkeydown=e=>{
     if(e.key==='Enter'){e.preventDefault();e.stopPropagation();el.blur()}
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();el.value=before;el.blur();sync()}
    }
   };
   bind('rhythmAt',at=>commit({...hit,at},at));
   bind('rhythmDuration',d=>commit(R.resize(hit,d),frame(hit,clamp(local(hit),0,d))));
   if(hit.kind==='shake')bind('rhythmHz',frequency=>commit({...hit,frequency}));
   bind('rhythmValue',value=>commit(R.key(hit,local(hit),value)));
   click('rhythmKey',()=>{
    const t=local(hit);
    try{commit(R.key(hit,t,hit.points.some(p=>p[0]===t)?undefined:R.amount(hit,t)))}
    catch(error){tell(error.message)}
   });
   click('rhythmLink',()=>{
    const points=structuredClone(hit.points),p=points.find(q=>q[0]===local(hit));
    if(!p)return;
    (p[2]??={}).linked=!p[2]?.linked;
    commit({...hit,points})
   });
   $('rhythmMode').onchange=e=>{
    const points=structuredClone(hit.points),i=s.segment,m=e.target.value;
    if(m==='bezier')Curves.assign(points[i],points[i+1],Curves.controls(points[i],points[i+1],'linear',0,100));
    else Curves.set(points,i,m);
    commit({...hit,points})
   };
  }
  bindPlot(s);sync()
 }
 function neighbour(h,dir){
  const t=local(h);
  return dir<0?h.points.findLast(p=>p[0]<t&&h.at+p[0]<span(doc)):h.points.find(p=>p[0]>t&&h.at+p[0]<span(doc))
 }
 function sync(){
  const s=current();if(!s)return;
  const h=drag?.s===s&&drag.next||s.hit,t=local(h),d=R.duration(h),a=h.points;
  const inside=t>=0&&t<=d,pivot=Math.max(0,a.findLastIndex(p=>p[0]<=t)),key=a[pivot][0]===t;
  const segment=s.segment=Math.min(pivot,a.length-2);
  const number=$('rhythmValue');
  if(document.activeElement!==number)number.value=inside?+R.amount(h,t).toFixed(2):'';
  number.disabled=$('rhythmMode').disabled=s.locked||!inside;
  $('rhythmMode').value=a[segment][2]?.mode||'linear';
  $('rhythmKey').disabled=s.locked||!inside||t===0||t===d;
  $('rhythmLink').disabled=$('rhythmKey').disabled||!key;
  const linked=!!(key&&a[pivot][2]?.linked);
  $('rhythmLink').setAttribute('aria-pressed',String(linked));on($('rhythmLink'),linked);
  $('addKey').disabled=$('rhythmKey').disabled;
  on($('rhythmKey'),key);
  $('rhythmBack').disabled=!neighbour(h,-1);$('rhythmForward').disabled=!neighbour(h,1);
  set('rhythmLocal',inside?'第 '+t+' 帧':'拍点外');
  const el=$('rhythmPlot'),w=el.clientWidth,height=el.clientHeight;
  if(w<30||height<30)return;
  const end=viewEnd(s.hit),x=n=>13+n/end*(w-26),y=v=>height-13-v/100*(height-26);
  if(!s.plot||h!==s.plot.h||w!==s.plot.w||height!==s.plot.height||pivot!==s.plot.pivot){
   drawCurvePlot(el,a,x,y,{ease:'linear',min:0,max:100,unit:'%',value:0,
    active:{pivot,indices:[pivot],segment},cursor:'rhythmCursor',spacing:11});
   s.plot={h,w,height,pivot};
   set('rhythmEnd',end+'f')
  }
  const cursor=$('rhythmCursor');cursor.style.display=t>=0&&t<=end?'':'none';
  cursor.setAttribute('x1',x(t));cursor.setAttribute('x2',x(t))
 }
 function bindPlot(s){
  const el=$('rhythmPlot'),hit=s.hit;
  el.onpointerdown=e=>{
   if(e.button||blocked()||toolPanel.pending||!s.plot||current()!==s)return;
   e.preventDefault();stop();
   if(raw){raw=false;buttons();paint()}
   const {p,h:side,index,shift}=e.target.dataset;
   const box=el.getBoundingClientRect(),dx=viewEnd(hit)/(el.clientWidth-26),dy=100/(el.clientHeight-26);
   if(p==null&&!side)return go(frame(hit,clamp(Math.round((e.clientX-box.left-el.clientLeft-13)*dx),0,viewEnd(hit))));
   const i=+(p??index);
   if(s.locked)return go(frame(hit,hit.points[i][0]));
   drag={el,s,i,side,id:e.pointerId,x:e.clientX,y:e.clientY,dx,dy,box,shift:+shift||0,project:doc,frame:f};
   el.setPointerCapture(e.pointerId);
   if(!side){f=frame(hit,hit.points[i][0]);updateTime();paintDraft(doc)}
  };
  el.onpointermove=e=>{
   const g=drag;
   if(g?.s!==s||g.id!==e.pointerId||current()!==s)return;
   const {i,x,y,side,dx,dy,box}=g;
   if(!g.next&&Math.hypot(e.clientX-x,e.clientY-y)<2)return;
   let points;
   if(side){
    points=structuredClone(hit.points);
    Curves.handle(points,i,side,(e.clientX-box.left-el.clientLeft-13-g.shift)*dx,
     (box.bottom-el.clientTop-13-e.clientY)*dy,'linear',0,100)
   }else{
    points=Curves.move(hit.points,[i],i?(e.clientX-x)*dx:0,(y-e.clientY)*dy,viewEnd(hit)+1,0,100);
    f=frame(hit,points[i][0])
   }
   g.next={...hit,points};
   try{
    const preview=R.edit(doc,span(doc),hit,g.next);
    updateTime();paintDraft(preview)
   }catch(error){cancel();tell(error.message)}
  };
  el.onpointerup=e=>{if(drag?.s===s&&drag.id===e.pointerId)finish(true)};
  el.onpointercancel=el.onlostpointercapture=e=>{if(drag?.s===s&&drag.id===e.pointerId)cancel()}
 }
 function finish(write){
  if(!drag)return;
  const {s,el,id,project,frame:before,next}=drag,target=f;
  drag=null;
  if(el.hasPointerCapture(id))el.releasePointerCapture(id);
  if(project!==doc)return;
  f=before;
  if(write&&current()===s){
   if(next)return s.commit(next,target);
   return go(target)
  }
  updateTime();paint()
 }
 function cancel(){finish(false)}
 return {mount,sync,cancel,get dragging(){return !!drag}}
})();
