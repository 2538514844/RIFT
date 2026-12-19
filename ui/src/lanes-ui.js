// Host-only lane controls. Editing a layout or moving a part is one history entry.
const LaneUI=(()=>{
 const icons={video:'Film',audio:'Music2',text:'Type'};
 const layout=()=>Tracks.layout(doc,Layers.modern(doc)&&pool.length>8,pool.some(a=>a.audio));
 const label=id=>LaneModel.label(doc,id);
 const options=ids=>ids.map(id=>'<option value="'+id+'">'+esc(label(id))+'</option>').join('');
 const textLane=()=>Tracks.isTitle(trackUI.selection?.lane)?trackUI.selection.lane:'t';
 function rows(){
  const {video,audio,text}=layout();
  const line=(id,color)=>[id,label(id),icons[LaneModel.kind(id)],color];
  if(doc.stack){
   const rows=SceneFX.order(doc).slice().reverse().filter(id=>id==='v'||video.includes(id)||text.includes(id))
    .map(id=>id==='v'?['v','主画面','Film','#d7dce6']:line(id,Tracks.isTitle(id)?'#c3abf2':'#ffc281'));
   rows.splice(rows.findIndex(q=>q[0]==='v'),0,['fx','运镜','Spline','#a5b9ff']);
   return [...rows,...(doc.practice===false?[]:[['a','练习音乐','AudioLines','#68dfbf']]),...audio.map(id=>line(id,'#68dfbf'))]
  }
  return [...text.slice().reverse().map(id=>line(id,'#c3abf2')),['fx','运镜','Spline','#a5b9ff'],
   ...video.slice().reverse().map(id=>line(id,'#ffc281')),['v','主画面','Film','#d7dce6'],
   ...(doc.practice===false?[]:[['a','练习音乐','AudioLines','#68dfbf']]),...audio.map(id=>line(id,'#68dfbf'))]
 }
 function reveal(id){
  const area=$('arrange'),row=document.querySelector('[data-lane="'+id+'"]');
  if(!row)return;
  const r=row.getBoundingClientRect(),a=area.getBoundingClientRect(),min=a.top+$('timecode').clientHeight;
  if(r.top<min)area.scrollTop+=r.top-min;
  else if(r.bottom>a.bottom)area.scrollTop+=r.bottom-a.bottom+5
 }
 function apply(action,id,name){
  if(blocked()||toolPanel.pending)return tell('请先处理当前预览');
  const result=Tracks.manage(doc,layout(),action,id,name);
  if(result.error)return tell(result.error);
  closeDlg();
  if(result.doc===doc)return;
  if(mutate(()=>{doc=result.doc})){
   if(action!=='remove')reveal(result.id);
   if(action==='add'){
    if(id==='text')selectTextLane(result.id);
    tell('已添加'+label(result.id)+(id==='text'?' · 在左侧输入文字':' · 把素材拖入新轨道'))
   }
  }
 }
 function menu(){
  if(blocked()||toolPanel.pending)return tell('请先处理当前预览');
  dialog('添加轨道',entry('addVideoLane','Film','画面轨 · 视频和图片可叠放')+
   entry('addAudioLane','Music2','音乐轨 · 配乐、原声或音效')+
   entry('addTextLane','Type','文字轨 · 同时显示多行文字')+
   entry('newAdjustment','Layers3','调整层 · 处理下方画面')+entry('manageStack','Layers3','画面与文字层级')+
   '<p>上方画面盖住下方画面。拖动素材到对应轨道，或点左侧轨道名调整顺序、改名或移除空轨。主画面决定工程长度。</p>');
  click('newAdjustment',FXUI.adjustment);click('manageStack',FXUI.layerOrder);
  for(const [id,type] of [['addVideoLane','video'],['addAudioLane','audio'],['addTextLane','text']]){
   $(id).disabled=layout()[type].length>=LaneModel.ids[type].length;
   click(id,()=>apply('add',type))
  }
 }
 function selectTextLane(id){
  tab='text';trackUI.select(null);library();
  if($('titleLane'))$('titleLane').value=id;
  $('caption').value=Tracks.active(doc,id,f)?.source.title||'';
  dock('left');$('caption').focus()
 }
 function manage(id){
  if(blocked()||toolPanel.pending)return tell('请先处理当前预览');
  const type=LaneModel.kind(id),group=layout()[type],i=group.indexOf(id);
  const count=Tracks.items(doc,false).filter(p=>p.lane===id).length;
  const name=esc(label(id)),locked=!!doc.lock[id];
  dialog('管理轨道 · '+name,
   '<p>'+count+' 个元素'+(locked?' · 先解锁才能修改':'')+'</p>'+
   '<div class="row lane-name"><input id="laneName" aria-label="轨道名" maxlength="18" value="'+name+'"><button id="renameLane" class="subbtn">改名</button></div>'+
   (type==='text'?entry('newCaption','Type','在这条轨道添加文字'):'')+
   entry('laneUp','ArrowUp','上移一层')+entry('laneDown','ArrowUp','下移一层')+
   entry('removeLane','Trash2',count?'移除轨道 · 请先移走片段':'移除空轨道'));
  $('laneName').disabled=$('renameLane').disabled=locked;
  $('laneUp').disabled=locked||!group[i+(type==='audio'?-1:1)];
  $('laneDown').disabled=locked||!group[i+(type==='audio'?1:-1)];
  $('removeLane').disabled=locked||!!count||id==='t';
  if($('newCaption'))click('newCaption',()=>{closeDlg();selectTextLane(id)});
  click('renameLane',()=>apply('rename',id,$('laneName').value));
  $('laneName').onkeydown=e=>{if(e.key==='Enter')$('renameLane').click()};
  for(const [key,act] of [['laneUp','up'],['laneDown','down'],['removeLane','remove']])click(key,()=>apply(act,id))
 }
 function move(p,id){
  const result=Tracks.place(doc,p,p.start,p.bind,id);
  if(result.error){if($('partLane'))$('partLane').value=p.lane;return tell(result.error)}
  if(result.doc!==doc&&mutate(()=>{doc=result.doc;trackUI.selection=result.item},p.lane,id))reveal(id)
 }
 function picker(p){
  const group=layout()[LaneModel.kind(p.lane)];
  if(!group||group.length<2)return '';
  return '<label class="row lane-picker">所在轨道<select id="partLane" aria-label="移动到轨道">'+options(group)+'</select></label>'
 }
 function bindPicker(p){
  if(!$('partLane'))return;
  $('partLane').value=p.lane;$('partLane').disabled=!!doc.lock[p.lane];
  $('partLane').onchange=e=>move(p,e.target.value)
 }
 function assetButtons(asset,audio){
  const kind=audio?'audio':'video',ids=LaneModel.list(doc,kind);
  const entries=ids.map(id=>{
   const legacy={ov:'overlayAsset',a1:'audioOne',a2:'audioTwo'};
   const title=id==='ov'&&!doc.lanes?'在播放头添加叠画':'加入'+esc(label(id));
   return entry(legacy[id]||'addTo-'+id,icons[kind],title)
  }).join('');
  $('mediaActions').insertAdjacentHTML('beforeend',entries+entry('newLayer','Plus','新建'+LaneModel.titles[kind]+'轨并加入'));
  const buttons=Array.from($('mediaActions').querySelectorAll('button')).slice(-ids.length-1);
  ids.forEach((id,i)=>{
   buttons[i].disabled=!!doc.lock[id];buttons[i].onclick=()=>addLayer(asset,id)
  });
  click('newLayer',()=>{
   const next=Tracks.manage(doc,layout(),'add',kind);
   if(next.error)return tell(next.error);
   addLayer(asset,next.id,f,next.doc)
  })
 }
 function duplicate(){
  if(blocked()||toolPanel.pending)return;
  const ref=trackUI.selection||{lane:'v',id:picture().c.id};
  const result=EditModel.duplicate(doc,ref,layout());
  if(result.error)return tell(result.error);
  if(mutate(()=>{
   doc=result.doc;MaskUI.reset();trackUI.selection=result.item;
   panel='controls';mode='edit';raw=false
  },ref.lane)){
   reveal(result.item.lane);
   if(!Tracks.isAudio(result.item.lane))canvasUI.show(true);
   tell('已复制到'+label(result.item.lane)+(ref.lane==='v'?'，新画面默认静音':''))
  }
 }
 function mount(){
  for(const b of all('[data-manage]'))b.onclick=()=>manage(b.dataset.manage);
  $('arrange').onscroll=()=>{
   $('arrange').style.setProperty('--scroll-y',$('arrange').scrollTop+'px');
   Connections.refresh()
  };
  $('arrange').onscroll()
 }
 return {menu,mount,duplicate,layout,rows,reveal,picker,bindPicker,assetButtons,move,label,textLane,options}
})();
