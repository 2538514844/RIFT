// Timeline connections are a view of stable IDs. Lines never intercept hit testing.
const Connections=(()=>{
 let enabled=true,drag=null,svg,queued=false;
 const query=s=>$('tracks').querySelector(s);
 const video=id=>query('.vid[data-id="'+id+'"]');
 const part=(lane,id)=>query('[data-part="'+lane+'"][data-id="'+id+'"]');
 function render(){
  queued=false;
  if(!svg?.isConnected)return;
  svg.replaceChildren();
  if(!enabled&&!drag)return;
  const root=$('tracks').getBoundingClientRect();
  const centre=(el,side=0)=>{
   const r=el.getBoundingClientRect();
   return [r.left-root.left+r.width/2,r.top-root.top+r.height/2+side*Math.max(0,r.height/2-4)]
  };
  function path(a,b,type){
   const line=document.createElementNS('http://www.w3.org/2000/svg','path');
   const y=(a[1]+b[1])/2;
   line.setAttribute('d','M'+a+' C'+a[0]+','+y+' '+b[0]+','+y+' '+b);
   line.setAttribute('class',type);
   svg.append(line)
  }
  if(drag){
   path(centre(drag.pin),[drag.x-root.left,drag.y-root.top],'motion-wire');return
  }
  const ref=trackUI.selection,owner=picture().c.id;
  const focus=ref?part(ref.lane,ref.id):video(owner);
  if(!focus)return;
  const sources=ref?[focus]:$('tracks').querySelectorAll('[data-owner="'+owner+'"]');
  for(const el of sources){
   const base=video(+el.dataset.owner);
   if(!base||base.closest('.off')||el.closest('.off'))continue;
   const side=el.getBoundingClientRect().top<base.getBoundingClientRect().top?1:-1;
   path(centre(el,side),centre(base,-side),'owner-wire')
  }
  for(const pin of $('tracks').querySelectorAll('.mask-pin')){
   const origin=pin.closest('.clip'),motion=part('fx',+pin.dataset.follow);
   if(!motion||origin!==focus&&motion!==focus||motion.closest('.off')||origin.closest('.off'))continue;
   path(centre(pin),centre(motion,1),'motion-wire')
  }
 }
 function refresh(){
  if(!queued){queued=true;requestAnimationFrame(render)}
 }
 function cancel(){
  if(!drag)return;
  const {pin,id,over}=drag;drag=null;
  if(pin.hasPointerCapture(id))pin.releasePointerCapture(id);
  over?.classList.remove('wire-target');$('tracks').classList.remove('connecting');
  refresh()
 }
 function begin(e,p){
  e.preventDefault();e.stopPropagation();
  if(e.button!==0||blocked(p.lane)||toolPanel.pending)return;
  stop();
  const pin=e.currentTarget;
  drag={pin,p,id:e.pointerId,x:e.clientX,y:e.clientY,first:[e.clientX,e.clientY]};
  pin.setPointerCapture(e.pointerId)
 }
 function move(e){
  if(e.pointerId!==drag?.id)return;
  const d=drag;
  if(!d.moved&&Math.hypot(e.clientX-d.first[0],e.clientY-d.first[1])<4)return;
  d.moved=true;d.x=e.clientX;d.y=e.clientY;
  $('tracks').classList.add('connecting');
  d.over?.classList.remove('wire-target');
  d.over=document.elementFromPoint(d.x,d.y)?.closest('.clip.fx[data-part]');
  d.over?.classList.add('wire-target');refresh()
 }
 function finish(e){
  if(e.pointerId!==drag?.id)return;
  move(e);
  const {p,over,moved}=drag;cancel();
  if(!moved)return MaskUI.open(p,p.flash?.markId);
  if(!over)return tell('拖到运镜片段上连接，也可在属性里选择跟随目标');
  const id=+over.dataset.id;
  if(!MaskModel.references(doc).has(id))return;
  if(MaskUI.commit(p,MaskModel.follows(p.matte,id))){
   const q=EditModel.item(doc,p);
   MaskUI.open(q,p.flash?.markId);
   tell('蒙版已连接运镜，可在「跟随」中改为固定在画布')
  }
 }
 function mount(){
  const root=$('tracks');
  svg?.remove();for(const el of root.querySelectorAll('.mask-pin'))el.remove();
  svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.id='connections';svg.setAttribute('aria-hidden','true');root.append(svg);
  function add(p,flash){
   const origin=p.lane==='v'?video(p.id):part(p.lane,p.id);
   if(!origin)return;
   const matte=flash?flash.mask||MaskModel.create('image',flash.maskId):p.source.mask;
   const pin=document.createElement('button');
   pin.className='mask-pin';pin.draggable=false;
   pin.dataset.follow=matte.follow;
   pin.title=(flash?'闪色':'')+'蒙版 · 点击编辑，拖到运镜片段上连接';
   pin.setAttribute('aria-label',pin.title);
   if(flash)pin.classList.add('flash-pin');
   pin.onpointerdown=e=>begin(e,{...p,matte,flash});
   pin.onpointermove=move;pin.onpointerup=finish;
   pin.onpointercancel=pin.onlostpointercapture=cancel;
   pin.onclick=e=>{e.stopPropagation();if(e.detail===0)MaskUI.open(p,flash?.markId)};
   origin.append(pin)
  }
  for(const c of doc.clips)if(c.mask)add(EditModel.item(doc,{lane:'v',id:c.id}));
  for(const p of Tracks.items(doc,false))if(Tracks.isOverlay(p.lane)&&p.source.mask)add(p);
  const flash=MaskUI.active();
  if(flash?.flash)add(flash,flash.flash);
  refresh()
 }
 function bind(){
  click('wires',()=>{
   enabled=!enabled;on($('wires'),enabled);$('wires').setAttribute('aria-pressed',String(enabled));refresh()
  });
  window.addEventListener('blur',cancel)
 }
 return {mount,refresh,bind,cancel,get dragging(){return !!drag}}
})();
