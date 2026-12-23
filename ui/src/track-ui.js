// Pointer gestures edit a temporary layout. Only a valid release creates history.
function createTrackUI(){
 let selected=null,gesture=null;
 const ref=p=>p?{id:p.id,lane:p.lane}:null;
 const currentPart=()=>Tracks.find(doc,selected);
 const matches=(el,p)=>p && el.dataset.part===p.lane && +el.dataset.id===p.id;
 const laneOf=p=>p.lane==='m'?'a':p.lane;
 function layers(total,w,pct,style){
  const out=Object.fromEntries(Object.keys(Tracks.labels).map(id=>[id,'']));
  for(const p of Tracks.items(doc).sort((a,b)=>a.start-b.start)){
   const linked=p.bind!==null;
   const attrs=' data-part="'+p.lane+'" data-id="'+p.id+'"'+(linked?' data-owner="'+p.bind+'"':'')+
    ' title="'+Tracks.labels[p.lane]+' · '+(linked?'跟随画面，拖动后独立，按住 Shift 拖动保留绑定':'独立，拖动调整时间')+'"';
   const chain=linked?ico('Link2'):'';
   if(p.lane==='m'){
    out.m+='<i class="marker"'+attrs+' style="left:'+pct(p.start)+'"></i>';
   }else if(p.lane==='a'){
    const start=Math.max(0,p.start),duration=total-start;
    out.a='<div class="clip sound"'+attrs+' style="left:'+pct(start)+'">'+
     Music.wave(duration,w*duration/total,Math.max(0,-p.start))+
     '<span>'+chain+ico('Music2')+'Night Ride · 120 BPM'+(p.start<0?' · 提前 '+(-p.start)+' 帧':'')+'</span></div>';
   }else if(Tracks.isAudio(p.lane)){
    const view=Tracks.visible(p.start,p.d,total);
    out[p.lane]+='<div class="clip sound"'+attrs+' style="'+style(view.start,view.d)+'">'+
     waveHTML(p.source,w*view.d/total,view.skip,view.d)+'<span>'+chain+ico('Music2')+esc(pool[p.source.asset].name)+'</span></div>'
   }else if(Tracks.isOverlay(p.lane)){
    out[p.lane]+='<div class="clip overlay"'+attrs+' style="'+style(p.start,p.d)+'">'+
     (p.source.adjustment?'<span class="vlabel adjustment">'+chain+'调整层 · '+p.source.mix.effects.length+' 个特效</span>':stripHTML(p.source,w,total)+'<span class="vlabel">'+chain+(TimeMap.frozen(p.source)?'定格 · ':p.source.time?'变速 · ':'')+esc(pool[p.source.asset].name)+'</span>')+AnchorUI.markers(p)+'</div>';
   }else{
    const text=Tracks.isTitle(p.lane);
    const content=text?esc(p.source.title):'<span class="fx-content">'+motionLabel(live(p.source))+'</span>';
    out[p.lane]+='<div class="clip '+(text?'caption':'fx')+'"'+attrs+' style="'+style(p.start,p.d)+'">'+chain+content+AnchorUI.markers(p)+'</div>';
   }
  }
  return out;
 }
 function select(part){
  const prior=selected;
  selected=ref(part);
  const p=currentPart();
  if(!p)selected=null;
  $('bottom').classList.toggle('editing-part',!!p);
  toggle('partControls',!!p);
  const linked=p?.bind!=null;
  set('partLabel',p?LaneUI.label(p.lane)+' · '+p.start+' 帧':'选中元素可裁剪、移动或绑定画面');
  set('hint',p?'横拖独立移动 · 拖到画面上绑定 · Shift 拖动保留绑定':'文字、运镜、音乐和标记可横拖 · 拖到画面上即可绑定');
  $('cutDelete').disabled=!!proposal||p?.lane==='a'||(!p&&doc.clips.length===1&&!MaskUI.active());
  $('cutDelete').title=p?(p.lane==='a'?'练习音乐可静音（M）':'删除所选'+Tracks.labels[p.lane]):'删除选中片段并合拢（Delete）';
  if(MaskUI.active())$('cutDelete').title='移除选中的蒙版';
  $('cutDelete').setAttribute('aria-label',$('cutDelete').title);
  RhythmUI.trackControls();
  all('[data-part]').forEach(el=>{
   el.classList.toggle('picked',!!matches(el,p));
   el.querySelector('.part-handles')?.remove();
   if(matches(el,p)&&!['m','a'].includes(p.lane)&&!gesture)
    el.insertAdjacentHTML('beforeend','<div class="part-handles">'+trimUI.handles+'</div>');
   el.classList.toggle('related',linked && +el.dataset.owner===p.bind);
  });
  all('.vid').forEach(el=>el.classList.toggle('owner',linked && +el.dataset.id===p.bind));
  if(prior&&(!p||prior.lane!==p.lane)&&panel==='controls')inspect();
  canvasUI.refresh();Connections.refresh();
  if(!p)return;
  html('linkPart',ico(linked?'Unlink':'Link2')+(linked?'解绑':'绑定'));
  $('linkPart').title=linked?'解绑并保持当前时间':'绑定到播放头所在画面';
  html('linkTarget','<option value="">独立移动</option>'+doc.clips.map((c,i)=>
   '<option value="'+c.id+'">跟随 '+(i+1)+' · '+esc(pool[c.asset].name)+'</option>').join(''));
  $('linkTarget').value=p.bind??'';
  const lock=doc.lock[laneOf(p)];
  for(const id of ['partBack','partNext','linkPart','linkTarget'])$(id).disabled=!!(lock||proposal);
 }
 function commit(result,frame){
  if(result.error){tell(result.error);select(currentPart());return}
  if(result.doc===doc)return;
  const {item}=result;
  mutate(()=>{
   doc=result.doc;
   selected=ref(item);
   f=frame;
   keySelection=null;
  },laneOf(item));
 }
 function adjust(delta,bind){
  const p=currentPart();
  if(!p || blocked(laneOf(p)))return;
  if(toolPanel.pending){select(p);return tell('请先应用工具或取消预览')}
  commit(Tracks.place(doc,p,p.start+delta,bind===undefined?p.bind:bind),f+delta)
 }
 click('linkPart',()=>adjust(0,currentPart()?.bind==null?picture().c.id:null));
 $('linkTarget').onchange=e=>{const v=e.target.value;e.target.blur();adjust(0,v?+v:null)};
 click('partBack',()=>adjust(-1));
 click('partNext',()=>adjust(1));
 click('partClose',()=>select(null));
 function removeSelected(){
  const p=currentPart();
  if(!p)return;
  if(p.lane==='a'||p.lane==='fx'&&cannotRemoveMotion(p.id))return;
  if(p.lane==='m'&&doc.flashes?.some(e=>e.markId===doc.marks[p.id]?.uid)&&blocked('fx','v'))return;
  mutate(()=>{
   if(p.lane==='m')Layers.removeMark(doc,p.id);
   else if(!p.embedded)doc.parts=doc.parts.filter(q=>q.id!==p.id);
   else if(p.lane==='t'){p.source.title='';delete p.source.titlePose;delete p.source.titleMix;delete p.source.typography;delete p.source.anchor25}
   else {p.source.keys={};p.source.fx='';p.source.ease='smooth'}
   selected=null
  },laneOf(p));
 }
 function begin(e){
  e.stopPropagation();
  if(e.target.closest('.mask-pin'))return;
  if(e.button!==0 || gesture || proposal || toolPanel.dragging)return;
  if(toolPanel.pending)return tell('请先应用工具或按 Esc 取消预览');
  const el=e.currentTarget;
  const p=Tracks.find(doc,{lane:el.dataset.part,id:+el.dataset.id});
  if(!p)return;
  stop();e.preventDefault();MaskUI.reset();
  const frame=p.lane==='m'?p.start:clamp(seekAt(e,false),Math.max(0,p.start),Math.min(span(doc),p.start+p.d)-1);
  select(p);
  el.setPointerCapture(e.pointerId);
  gesture={el,p,frame,id:e.pointerId,x:e.clientX,y:e.clientY,ratio:span(doc)/$('tracks').getBoundingClientRect().width,
   left:el.style.left,width:el.style.width,scroll:$('viewport').scrollLeft};
 }
 function update(e){
  if(!gesture || e.pointerId!==gesture.id)return;
  const g=gesture,{p,el,ratio}=g,total=span(doc);
  const dx=e.clientX-g.x+$('viewport').scrollLeft-g.scroll;
  if(!g.moved && Math.hypot(dx,e.clientY-g.y)<clamp(.65/ratio,1,4))return;
  g.moved=true;
  const hit=document.elementFromPoint(e.clientX,e.clientY),target=hit?.closest('.vid');
  const lane=hit?.closest('.tr')?.dataset.lane;
  const destination=LaneModel.compatible(p.lane,lane)?lane:p.lane;
  if(g.target!==target){
   g.target?.classList.remove('bind-target');
   target?.classList.add('bind-target');
   g.target=target;
  }
  let start=p.start+Math.round(dx*ratio);
  if(target)start=Tracks.starts(doc).map.get(+target.dataset.id);
  else if(snap&&!e.altKey&&start!==p.start){
   start=EditModel.snapTo(doc,start,Math.min(5*ratio,10),p,['m','a'].includes(p.lane)?0:p.d);
  }
  const delta=start-p.start,bind=target?+target.dataset.id:e.shiftKey||delta===0?p.bind:null;
  g.result=Tracks.place(doc,p,start,bind,destination);
  if(g.row!==destination){
   if(g.row)document.querySelector('[data-lane="'+g.row+'"]')?.classList.remove('drop');
   g.row=destination;
   if(destination!==p.lane)document.querySelector('[data-lane="'+destination+'"]')?.classList.add('drop')
  }
  g.framePreview=target?start:clamp(g.frame+delta,0,total-1);
  el.style.left=100*(p.lane==='a'?Math.max(start,0):start)/total+'%';
  if(Tracks.isAudio(p.lane)){
   const view=Tracks.visible(start,p.d,total);
   el.style.left=100*view.start/total+'%';
   el.style.width=100*view.d/total+'%';
   if(view.d)el.querySelector('.wave').outerHTML=waveHTML(p.source,view.d/ratio,view.skip,view.d)
  }
  el.classList.add('part-moving');
  el.classList.toggle('part-error',!!g.result.error);
  if(p.lane==='a' && !g.result.error){
   const duration=total-Math.max(start,0);
   el.querySelector('.wave').outerHTML=Music.wave(duration,duration/ratio,Math.max(0,-start));
  }
  const message=g.result.error||(target?'绑定到「'+pool[locate(doc,start).c.asset].name+'」':
   LaneUI.label(destination)+' '+(delta>=0?'+':'')+delta+' 帧 · '+(bind===null?'独立':'保留绑定'));
  set('partLabel',message);
  set('partTip',message);
  const tip=$('partTip');
  tip.hidden=false;tip.classList.toggle('invalid',!!g.result.error);
  tip.style.left=clamp(e.clientX-tip.offsetWidth/2,4,innerWidth-tip.offsetWidth-4)+'px';
  tip.style.top=el.getBoundingClientRect().top-tip.offsetHeight-6+'px';
  paint(g.result.doc||doc,g.result.error?f:g.framePreview);
 }
 function end(e){
  if(!gesture||e.pointerId!==gesture.id)return;
  update(e);
  const {p,frame,result,framePreview,moved}=gesture;
  cancel();
  if(moved){
   if(result.error)return tell(result.error);
   if(result.doc!==doc)commit(result,framePreview);
   return;
  }
  go(frame);
  if(Tracks.isTitle(p.lane)){tab='text';library()}
  if(Tracks.isTitle(p.lane)||p.lane==='fx'||Tracks.isMedia(p.lane)){panel='controls';inspect();buttons()}
  if(Tracks.isOverlay(p.lane)&&p.source.mask)$('inspector').scrollTop=0;
  if(Tracks.isTitle(p.lane)||Tracks.isOverlay(p.lane))canvasUI.show(true)
  select(p);
 }
 function cancel(){
  if(!gesture)return;
  const {el,id,left,width,p,moved,target,row}=gesture;
  if(row)document.querySelector('[data-lane="'+row+'"]')?.classList.remove('drop');
  target?.classList.remove('bind-target');
  gesture=null;
  if(el.hasPointerCapture(id))el.releasePointerCapture(id);
  if(!moved)return;
  el.style.left=left;el.style.width=width;
  if(Tracks.isAudio(p.lane)){
   const view=Tracks.visible(p.start,p.d,span(doc));
   el.querySelector('.wave').outerHTML=waveHTML(p.source,$('tracks').clientWidth*view.d/span(doc),view.skip,view.d)
  }
  el.classList.remove('part-moving','part-error');
  $('partTip').hidden=true;
  if(p.lane==='a'){
   const duration=span(doc)-Math.max(p.start,0);
   el.querySelector('.wave').outerHTML=Music.wave(duration,$('tracks').clientWidth*duration/span(doc),Math.max(0,-p.start));
  }
  select(p);paint()
 }
 function mount(){
  all('[data-part]').forEach(el=>{
   el.onpointerdown=begin;
   el.onpointermove=update;
   el.onpointerup=end;
   el.onlostpointercapture=el.onpointercancel=cancel;
  });
  select(currentPart());
 }
 return {mount,select,layers,removeSelected,cancel,get dragging(){return !!gesture},
  get selection(){return selected},set selection(value){selected=ref(value)}};
}
