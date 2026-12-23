// One gesture owns one draft. Preview guides are DOM elements, never part of a frame.
function createCanvasUI(){
 const outline=$('selectionBox'),monitor=$('monitor');
 let shown=false,drag,pan,offset={x:0,y:0};
 const native=()=>$('stageZoom').value==='native';
 function position(){
  const screen=$('screen'),one=native();
  if(!one)offset={x:0,y:0};
  for(const [k,d] of [['x','clientWidth'],['y','clientHeight']]){
   const gap=Math.max(0,(screen[d]-monitor[d])/2);
   offset[k]=Math.max(-gap,Math.min(offset[k],gap))
  }
  monitor.classList.toggle('native',one);
  screen.style.transform=one?'translate('+offset.x+'px,'+offset.y+'px)':'';
  monitor.title=one?'原尺寸 · 拖动查看细节，选择「适应」返回':''
 }
 function available(){
  return !native()&&!raw&&mode!=='compare'&&mode!=='rhythm'&&!playing&&!proposal&&panel==='controls'&&!toolPanel.pending&&$('shade').hidden
 }
 function active(){
  const mask=MaskUI.active();if(mask)return mask;
  const ref=trackUI.selection;
  if(!ref||ref.lane==='fx')return EditModel.item(doc,{lane:'v',id:picture().c.id});
  if(!Tracks.isTitle(ref.lane)&&!Tracks.isOverlay(ref.lane))return;
  const p=Tracks.active(doc,ref.lane,f);
  if(p?.id===ref.id&&!p.source.adjustment)return p
 }
 function fitWidth(w,h){
  if(native())return 1920/devicePixelRatio;
  const max=Math.min(w,h*16/9),zoom=Number($('stageZoom').value);
  if(zoom)return max*zoom/100;
  const p=shown&&active();
  if(p&&AnchorRender.binding(p))return max;
  if(!p||doc.hide[p.lane]||raw||mode==='compare'||panel!=='controls')return max;
  const b=Placement.box(doc,p,f),corners=Geometry.corners(b);
  const x=Math.max(960,...corners.map(pt=>Math.abs(pt.x)));
  const y=Math.max(540,...corners.map(pt=>Math.abs(pt.y)));
  return Math.max(max*.07,Math.min(max,(w-20)*960/x,(h-20)*960/y))
 }
 function show(value){
  if(value&&!shown&&$('stageZoom').value==='100')$('stageZoom').value='0';
  if(!value&&$('stageZoom').value==='0')$('stageZoom').value='100';
  shown=value;on($('showBox'),shown);$('showBox').setAttribute('aria-pressed',String(shown));
  if(!drag)fit()
 }
 function display(p,b){
  const k=canvas.getBoundingClientRect().width/1920;
  outline.hidden=false;
  outline.dataset.lane=Placement.type(p);
  outline.dataset.mask=p.matte?.kind||'';
  outline.classList.toggle('locked',!!doc.lock[p.lane]);
  outline.style.width=b.w*k+'px';outline.style.height=b.h*k+'px';
  outline.style.left='calc(50% + '+b.x*k+'px)';
  outline.style.top='calc(50% + '+b.y*k+'px)';
  outline.style.transform='translate(-50%,-50%) rotate('+b.rot+'deg)';
  const rot=Geometry.point({...b,flipY:false},0,-b.h/2-24/k);
  outline.classList.toggle('inside',Math.abs(rot.y*k)>monitor.clientHeight/2-10||Math.abs(rot.x*k)>monitor.clientWidth/2-10)
 }
 function refresh(){
  if(drag)return;
  outline.hidden=true;
  if(AnchorUI.refresh())return;
  if(!shown||!available())return;
  const p=active();
  if(p&&!doc.hide[p.lane])display(p,Placement.box(doc,p,f))
 }
 function preview(project,p,value){
  if(AnchorRender.binding(p))return;
  if(!shown||!available()||doc.hide[p.lane])return;
  if(p.matte)return display({...p,matte:value},maskBox(project,f,pool,p,value));
  const source={...p.source,[Placement.key(p)]:value};
  display(p,Placement.box(project,{...p,source},f))
 }
 function hit(point){
  const focused=shown&&active();
  if(focused&&!AnchorRender.binding(focused)&&!doc.hide[focused.lane]&&!doc.lock[focused.lane]&&Geometry.contains(Placement.box(doc,focused,f),point))return focused;
  for(const lane of SceneFX.order(doc).slice().reverse()){
   if(doc.hide[lane]||doc.lock[lane])continue;
   const p=lane==='v'?EditModel.item(doc,{lane,id:picture().c.id}):Tracks.active(doc,lane,f);
   if(p&&!p.source.adjustment&&!AnchorRender.binding(p)&&Geometry.contains(Placement.box(doc,p,f),point))return p
  }
 }
 function begin(e){
  if(native()&&e.button===0&&e.target===canvas){
   e.preventDefault();pan={id:e.pointerId,x:e.clientX-offset.x,y:e.clientY-offset.y};
   monitor.setPointerCapture(e.pointerId);return
  }
  if(e.button!==0||drag||blocked()||!available())return;
  const handle=e.target.dataset.grab;
  if(!handle&&e.target!==canvas)return;
  const r=canvas.getBoundingClientRect(),k=1920/r.width;
  const point={x:(e.clientX-r.left-r.width/2)*k,y:(e.clientY-r.top-r.height/2)*k};
  const focused=MaskUI.active();
  const p=focused||(handle?active():hit(point));
  if(!p)return;
  if(p.flash&&doc.lock.fx)return tell('运镜轨已锁定');
  if(doc.lock[p.lane])return tell(Tracks.labels[p.lane]+'轨已锁定');
  e.preventDefault();stop();
  trackUI.select(p.lane==='v'?null:p);
  inspect();buttons();
  const b=Placement.box(doc,p,f);
  drag={wasShown:shown,zoom:$('stageZoom').value,id:e.pointerId,x:e.clientX,y:e.clientY,k,p,b,handle,point,old:p.matte||Geometry.pose(p.source,Placement.type(p))};
  show(true);display(p,b);
  monitor.setPointerCapture(e.pointerId);
  monitor.classList.add('placing')
 }
 function move(e){
  if(pan?.id===e.pointerId){offset={x:e.clientX-pan.x,y:e.clientY-pan.y};position();return}
  if(!drag||drag.id!==e.pointerId)return;
  const {p,b,point,k,old,handle}=drag;
  const dx=(e.clientX-drag.x)*k,dy=(e.clientY-drag.y)*k;
  if(!drag.changed&&Math.hypot(dx,dy)<k)return;
  drag.changed=true;
  let next={...old};
  const overlay=Placement.type(p)==='ov',spec=overlay?Geometry.pipLimits:Geometry.limits;
  const setValue=(key,value)=>next[key]=Geometry.clamp(Geometry.round(value),spec[key]);
  if(handle){
   const factor=overlay?old.size/100:(old.scale||100)/100*
    (p.lane==='v'&&!doc.hide.fx?motionValues(sel(),current().local).scale/100:1);
   const pivot=p.matte?b:Geometry.point(b,(old.anchorX||0)*factor,(old.anchorY||0)*factor);
   const x=point.x-pivot.x,y=point.y-pivot.y;
   if(handle==='rotate'){
    let a=(old.rot||0)+(b.sign||1)*(Math.atan2(y+dy,x+dx)-Math.atan2(y,x))*180/Math.PI;
    if(e.shiftKey)a=15*Math.round(a/15);
    next.rot=Geometry.angle(a)
   }else{
    const key=overlay?'size':'scale';
    const ratio=1+(x*dx+y*dy)/Math.max(1,x*x+y*y);
    if(p.matte)next=MaskModel.resize(old,ratio);
    else setValue(key,old[key]*ratio);
    if(!p.matte&&overlay){
     for(const [axis,dim,base] of [['x','w',1920],['y','h',1080]]){
      const size=b[dim]*next.size/old.size;
      if(base-size>1)setValue(axis,50+(old[axis]-50)*(base-b[dim])/(base-size))
     }
    }
   }
  }else{
   if(p.matte)next=MaskModel.translate(old,b,dx,dy);
   else for(const [axis,delta,dim,base] of [['x',dx,'w',1920],['y',dy,'h',1080]]){
    const snapHere=!e.altKey&&Math.abs(b[axis]+delta)<k*5;
    const change=snapHere?-b[axis]:delta;
    toggle(axis==='x'?'alignX':'alignY',snapHere);
    if(overlay&&base-b[dim]<1)continue;
    setValue(axis,old[axis]+(overlay?change*100/(base-b[dim]):change))
   }
  }
  drag.next=next;
  const api=p.matte?MaskUI:Placement,project=api.update(doc,p,next,true);
  api.sync(p,next);preview(project,p,next);paintDraft(project)
 }
 function end(e){
  if(pan?.id===e.pointerId){pan=null;return}
  if(!drag||e.pointerId!==drag.id)return;
  move(e);
  const {p,next}=drag;
  release();
  if(!next||!(p.matte?MaskUI:Placement).commit(p,next))fit()
 }
 function release(){
  const {id}=drag;drag=null;
  if(monitor.hasPointerCapture(id))monitor.releasePointerCapture(id);
  monitor.classList.remove('placing');
  toggle('alignX',false);toggle('alignY',false)
 }
 function cancel(){
  pan=null;
  if(!drag)return;
  const {p,old,wasShown,zoom}=drag;
  release();(p.matte?MaskUI:Placement).sync(p,old);show(wasShown);$('stageZoom').value=zoom;paint();fit()
 }
 monitor.addEventListener('pointerdown',begin);
 monitor.addEventListener('pointermove',move);
 monitor.addEventListener('pointerup',end);
 monitor.addEventListener('lostpointercapture',e=>{if(drag?.id===e.pointerId||pan?.id===e.pointerId)cancel()});
 monitor.addEventListener('pointercancel',cancel);
 window.addEventListener('blur',cancel);
 click('showBox',()=>{
  if(toolPanel.pending||proposal)return tell('请先处理预览或提案');
  if(native())$('stageZoom').value='0';
  else if(shown&&available()&&active())return show(false);
  stop();panel='controls';mode='edit';raw=false;
  if(!active())trackUI.select(null);
  inspect();buttons();paint();show(true)
 });
 $('stageZoom').onchange=e=>{
  e.target.blur();
  if(native()){stop();show(false);tell('原尺寸预览 · 拖动查看细节，选「适应」返回')}
  if(e.target.value==='0'&&!shown)$('showBox').click();
  fit()
 };
 return {position,fitWidth,refresh,preview,show,cancel,get dragging(){return !!drag},get shown(){return shown}}
}
