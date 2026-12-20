// One inspector for the existing timeline lanes, compositing order and mix.
// The list is displayed front to back. SceneFX stores it back to front.
const LayerPanel=(()=>{
 let drag=null,stamp='';
 const label=id=>id==='v'?'主画面':LaneUI.label(id);
 const current=id=>id==='v'?EditModel.item(doc,{lane:id,id:picture().c.id}):Tracks.active(doc,id,f);
 function selected(){
  const ref=trackUI.selection;
  return ref&&SceneFX.order(doc).includes(ref.lane)&&current(ref.lane)?.id===ref.id?ref.lane:'v'
 }
 const key=()=>selected()+'|'+SceneFX.order(doc).map(id=>id+':'+(current(id)?.id||'')).join(',');
 function open(){
  if(blocked()||toolPanel.pending)return tell('请先处理预览');
  if(!$('shade').hidden)closeDlg();
  stop();MaskUI.reset();panel='layers';mode='edit';raw=false;
  $('inspector').scrollTop=0;buttons();inspect();paint();fit()
 }
 function sync(){
  if(!drag&&$('layerList')&&key()!==stamp)mount($('inspector'))
 }
 function pick(id,properties=false){
  if(blocked()||toolPanel.pending)return;
  stop();
  let q=current(id);
  if(!q){
   q=Tracks.items(doc,false).filter(p=>p.lane===id).sort((a,b)=>Math.abs(a.start-f)-Math.abs(b.start-f))[0];
   if(!q)return tell('这条轨道还没有内容');
   go(q.start)
  }
  trackUI.select(id==='v'?null:q);
  if(properties){panel='controls';$('inspector').scrollTop=0}
  inspect();buttons();fit();LaneUI.reveal(id)
 }
 function move(id,index){
  if(blocked()||toolPanel.pending)return;
  const result=SceneFX.moveTo(doc,id,index);
  if(result.error)return tell(result.error);
  if(result.doc!==doc&&mutate(()=>{doc=result.doc},id))LaneUI.reveal(id)
 }
 function cancel(){
  const g=drag;drag=null;
  if(g?.handle.hasPointerCapture(g.pointer))g.handle.releasePointerCapture(g.pointer);
  for(const el of all('#layerList .layer-item'))el.classList.remove('moving','before','after')
 }
 function bindGrip(handle,stack){
  handle.onpointerdown=e=>{
   if(e.button||blocked()||toolPanel.pending)return;
   stop();e.preventDefault();
   const lane=handle.dataset.grip,src=stack.indexOf(lane);
   drag={handle,pointer:e.pointerId,src,dest:src,lane,doc};
   handle.setPointerCapture(e.pointerId);handle.closest('.layer-item').classList.add('moving')
  };
  handle.onpointermove=e=>{
   if(e.pointerId!==drag?.pointer)return;
   const box=$('inspector').getBoundingClientRect();
   if(e.clientY<box.top+25)$('inspector').scrollTop-=18;
   if(e.clientY>box.bottom-25)$('inspector').scrollTop+=18;
   let closest=Infinity,target;
   for(const node of all('#layerList .layer-item')){
    node.classList.remove('before','after');
    const r=node.getBoundingClientRect(),distance=Math.abs(e.clientY-(r.top+r.bottom)/2);
    if(distance<closest){closest=distance;target=node}
   }
   if(!target)return;
   drag.dest=stack.indexOf(target.dataset.layer);
   if(drag.dest!==drag.src)target.classList.add(drag.dest>drag.src?'before':'after')
  };
  handle.onpointerup=e=>{
   if(e.pointerId!==drag?.pointer)return;
   const {src,dest,lane,doc:owner}=drag;cancel();
   if(src!==dest&&doc===owner)move(lane,dest)
  };
  handle.onlostpointercapture=handle.onpointercancel=cancel
 }
 function mount(body){
  const stack=SceneFX.order(doc),lane=selected(),p=current(lane),mix=SceneFX.read(p);
  stamp=key();
  const index=stack.indexOf(lane),locked=doc.lock[lane],opacity=mix.opacity??100;
  const btn=(name,symbol,attrs,disabled=false)=>'<button type="button" aria-label="'+esc(name)+'" title="'+esc(name)+'" '+
   attrs+(disabled?' disabled':'')+'>'+symbol+'</button>';
  function row(id){
   const q=current(id),s=q?.source,i=stack.indexOf(id),hide=doc.hide[id],lock=doc.lock[id],text=Tracks.isTitle(id);
   const name=label(id),badge=!s?'当前帧无内容':s.adjustment?'调整层 · '+s.mix.effects.length+' 个特效':
    text?s.title:s.mask?(s.mask.track?'跟踪主体':'蒙版')+' · '+pool[s.asset].name:
    (TimeMap.frozen(s)?'定格 · ':'')+pool[s.asset].name;
   const linked=text&&s?.typography?.layout==='orbit'&&s.typography.subject;
   const icon=text?'Type':s?.adjustment?'Layers3':s?.mask?'Blend':'Film';
   const description=linked?'环绕 '+label(linked)+' · '+badge:badge;
   return '<div class="layer-item'+(id===lane?' selected':'')+(hide?' hidden-layer':'')+'" data-layer="'+id+'">'+
    btn('拖动'+name+'改变层级','⠿','class="layer-grip" data-grip="'+id+'"',lock)+
    btn(name+' · '+description,ico(icon)+'<span>'+esc(name)+'<small>'+esc(description)+'</small></span>',
     'class="layer-name" data-pick-layer="'+id+'" aria-pressed="'+(lane===id)+'"')+
    btn((hide?'显示':'隐藏')+name,ico(hide?'EyeOff':'Eye'),'data-visible="'+id+'"',lock)+
    btn((lock?'解锁':'锁定')+name,ico(lock?'LockKeyhole':'LockKeyholeOpen'),'data-protect="'+id+'" class="'+(lock?'on':'')+'"')+
    '<div class="layer-steps">'+[1,-1].map(dir=>btn((dir>0?'上移':'下移')+name,dir>0?'▴':'▾',
     'data-stack="'+id+'" data-dir="'+dir+'"',lock||!stack[i+dir]||doc.lock[stack[i+dir]])).join('')+'</div></div>'
  }
  const front=stack.length-1;
  body.innerHTML='<div class="block layer-controls"><div class="row bt"><h3>图层调整</h3>'+
   '<button class="subbtn" id="panelAdjustment">＋ 调整层</button><button class="subbtn" id="orderDone">返回属性</button></div>'+
   '<div class="row layer-target"><b>'+esc(label(lane))+'</b>'+
   btn('移到最上层','置顶','id="stackTop"',index===front||stack.slice(index).some(q=>doc.lock[q]))+
   btn('移到最下层','置底','id="stackBottom"',!index||stack.slice(0,index+1).some(q=>doc.lock[q]))+
   (p.source.mask&&!Tracks.isTitle(lane)?'<button class="subbtn" id="layerMask">编辑蒙版</button>':'')+'</div>'+
   '<div class="row layer-mix"><select aria-label="图层混合模式" id="layerBlend" '+(locked?'disabled':'')+'>'+
    Object.entries(SceneFX.blends).map(([v,s])=>'<option value="'+v+'" '+(v===mix.blend?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select>'+
    '<input aria-label="图层不透明度" class="fill" id="layerOpacity" type="range" min="0" max="100" step="0.1" value="'+opacity+'" '+(locked?'disabled':'')+'>'+
    '<output id="layerAlpha">'+opacity+'%</output></div></div>'+
    '<div id="layerList">'+stack.slice().reverse().map(row).join('')+'</div>'+
    '<p class="layer-caption">拖动左侧手柄调整整轨顺序。上层遮住下层，调整层影响下方画面。混合与透明度只改当前片段。'+
    (stack.some(id=>Tracks.isTitle(id)&&current(id)?.source.typography?.subject)?'绑定的环绕文字按主体前后分层。':'')+'</p>';
  click('panelAdjustment',FXUI.adjustment);click('orderDone',()=>pick(lane,true));
  if($('layerMask'))click('layerMask',()=>MaskUI.open(p));
  click('stackTop',()=>move(lane,front));click('stackBottom',()=>move(lane,0));
  for(const el of all('#layerList [data-pick-layer]'))el.onclick=()=>pick(el.dataset.pickLayer);
  for(const el of all('#layerList [data-stack]'))el.onclick=()=>move(el.dataset.stack,stack.indexOf(el.dataset.stack)+Number(el.dataset.dir));
  for(const el of all('#layerList [data-grip]'))bindGrip(el,stack);
  for(const [attr,field] of [['visible','hide'],['protect','lock']]){
   for(const el of all('#layerList [data-'+attr+']'))el.onclick=()=>{
    if(toolPanel.pending)return;
    const id=el.dataset[attr];
    mutate(()=>{doc={...doc,[field]:{...doc[field],[id]:!doc[field][id]}}},...(field==='hide'?[id]:[]))
   }
  }
  function apply(patch,preview){
   if(blocked(lane)||toolPanel.pending||current(lane)?.source!==p.source)return;
   const result=EditModel.compose(doc,p,{...mix,...patch});
   if(result.error)return tell(result.error);
   if(preview)paintDraft(result.doc);
   else if(Object.entries(patch).every(([k,v])=>v===(mix[k]??(k==='opacity'?100:'source-over'))))paint();
   else mutate(()=>{doc=result.doc},lane)
  }
  const range=$('layerOpacity');rangePaint(range);
  $('layerBlend').onchange=e=>apply({blend:e.target.value});
  range.onfocus=()=>stop();
  range.oninput=()=>{rangePaint(range);set('layerAlpha',range.value+'%');apply({opacity:+range.value},true)};
  range.onchange=()=>apply({opacity:+range.value});
  range.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();range.value=opacity;rangePaint(range);set('layerAlpha',opacity+'%');paint()}
  }
 }
 window.addEventListener('blur',cancel);
 return {open,mount,sync,cancel,get dragging(){return !!drag}}
})();
