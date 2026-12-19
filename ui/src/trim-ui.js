// Handles are delegated so re-rendering a track never retains stale selection state.
function createTrimUI(){
 let gesture=null;
 const tracks=$('tracks');
 const handles='<i class="grip in" title="拖动调整开头"></i><i class="grip out" title="拖动调整结尾"></i>';
 function apply(result,edge){
  if(result.error)return tell(result.error);
  if(result.doc===doc)return;
  const {item:p}=result;
  mutate(()=>{
   doc=result.doc;
   trackUI.selection=p.lane==='v'?null:p;
   keySelection=null;
   f=p.start+(edge==='in'?0:p.d-1)
  },p.lane)
 }
 function begin(e){
  const grip=e.target.closest('.grip');
  if(!grip||e.button!==0)return;
  e.stopPropagation();e.preventDefault();
  if(gesture||blocked()||toolPanel.pending)return;
  const el=grip.closest('.clip');
  const p=EditModel.item(doc,{id:+el.dataset.id,lane:el.dataset.part||'v'});
  if(!p||blocked(p.lane))return;
  stop();
  gesture={el,p,id:e.pointerId,x:e.clientX,scroll:$('viewport').scrollLeft,
   ratio:span(doc)/tracks.getBoundingClientRect().width,edge:grip.classList.contains('in')?'in':'out',
   left:el.style.left,width:el.style.width};
  tracks.setPointerCapture(e.pointerId)
 }
 function move(e){
  if(!gesture||gesture.id!==e.pointerId)return;
  const g=gesture,{el,p,ratio}=g,head=g.edge==='in',old=p.start+(head?0:p.d);
  const x=e.clientX-g.x+$('viewport').scrollLeft-g.scroll;
  const deltaFrames=Math.round(x*ratio);
  let pos=deltaFrames?clamp(old,0,span(doc))+deltaFrames:old;
  if(deltaFrames&&snap&&!e.altKey)pos=EditModel.snapTo(doc,pos,Math.min(5*ratio,10),p);
  const delta=pos-old;
  if(g.last===delta)return;
  g.last=delta;
  const result=g.result=EditModel.trim(doc,p,head?delta:0,head?0:delta,pool);
  const tip=$('partTip');
  tip.hidden=false;
  tip.classList.toggle('invalid',!!result.error);
  el.classList.toggle('part-error',!!result.error);
  set('partTip',result.error||(head?'开头':'结尾')+' '+(delta>=0?'+':'')+delta+' 帧 · 时长 '+result.item.d+' 帧');
  tip.style.left=clamp(e.clientX-tip.offsetWidth/2,4,innerWidth-tip.offsetWidth-4)+'px';
  tip.style.top=el.getBoundingClientRect().top-tip.offsetHeight-6+'px';
  if(result.error)return;
  const view=Tracks.visible(p.start+(head?delta:0),result.item.d,span(doc));
  el.style.left=100*view.start/span(doc)+'%';
  el.style.width='calc('+100*view.d/span(doc)+'% - 2px)';
  paint(result.doc,clamp(result.item.start+(head?0:result.item.d-1),0,span(result.doc)-1))
 }
 function cancel(){
  if(!gesture)return;
  const {el,id,left,width}=gesture;
  gesture=null;
  if(tracks.hasPointerCapture(id))tracks.releasePointerCapture(id);
  el.style.left=left;el.style.width=width;el.classList.remove('part-error');
  $('partTip').hidden=true;paint()
 }
 function end(e){
  if(!gesture||gesture.id!==e.pointerId)return;
  move(e);const {result,edge}=gesture;
  cancel();if(result)apply(result,edge)
 }
 tracks.addEventListener('pointerdown',begin,true);
 tracks.addEventListener('pointermove',move);
 tracks.addEventListener('pointerup',end);
 tracks.addEventListener('lostpointercapture',e=>{if(gesture?.id===e.pointerId)cancel()});
 tracks.addEventListener('pointercancel',cancel);
 window.addEventListener('blur',cancel);
 return {handles,apply,cancel,get dragging(){return !!gesture}}
}
function selectedMedia(){
 const ref=trackUI.selection;
 if(ref&&Tracks.isMedia(ref.lane))return EditModel.item(doc,ref);
 return EditModel.item(doc,{lane:'v',id:picture().c.id})
}
function trimBlock(p){
 const original=pool[p.source.asset]||{},start=p.source.sourceIn||0;
 const visible=Tracks.visible(p.start,p.d,span(doc));
 return TimeUI.block(p)+'<div class="block cut-block"><div class="row bt"><h3>'+Tracks.labels[p.lane]+'裁剪</h3>'+
  '<span class="dim">'+(p.source.time?TimeUI.label(p,original):original.frames?'源 '+start+' – '+(start+p.d-1)+' 帧':'时长 '+p.d+' 帧')+'</span></div>'+
  '<div class="row split-actions"><button class="subbtn" id="trimStart">从此帧开始</button>'+
  '<button class="subbtn" id="trimEnd">到此帧结束</button></div>'+
  (visible.d<p.d?'<p>有 '+(p.d-visible.d)+' 帧在画面范围外，拖回即可听到。</p>':'')+'</div>'
}
function bindTrim(p){
 TimeUI.bind(p);
 function trim(edge){
  const local=f-p.start;
  if(local<0||local>=p.d)return tell('请将播放头移入所选片段');
  if(blocked(p.lane))return;
  trimUI.apply(EditModel.trim(doc,p,edge==='in'?local:0,edge==='out'?local+1-p.d:0,pool),edge)
 }
 click('trimStart',()=>trim('in'));click('trimEnd',()=>trim('out'))
}
function addLayer(asset,lane,start=f,project=doc){
 const result=EditModel.add(project,pool,asset,lane,start);
 if(result.error)return tell(result.error);
 if(blocked(lane)||toolPanel.pending)return;
 closeDlg();
 if(mutate(()=>{
  doc=result.doc;trackUI.selection=result.item;f=start;panel='controls';keySelection=null
 },lane)){
  dock('main');LaneUI.reveal(lane);
  if(result.item.d<(pool[asset].frames||90))tell('已按轨道可用长度截取 '+result.item.d+' 帧')
 }
}
