function registerMask(i,existing){
 if(blocked()||toolPanel.pending)return tell('请先处理当前预览');
 if(existing&&(doc.flashes?.some(p=>p.maskId===existing.id)||[...doc.clips,...(doc.parts||[])].some(c=>c.mask?.maskId===existing.id)))
  return tell('请先移除使用这张蒙版的效果');
 closeDlg();
 mutate(()=>{
  if(existing)doc.masks=doc.masks.filter(m=>m.id!==existing.id);
  else doc=Layers.register(doc,i).doc
 });
 tell(existing?'已移出蒙版列表':'已加入蒙版列表 · 在「工具」里选背景闪色')
}
// The subject tool uses the same catalog, presets and commands, with a different selection.
function createSubjectPanel(host,body,header,tool,settings){
 const action=tool.action,controls=RiftTools.controls(tool);
 const duration=controls.find(p=>p.slot==='duration'),color=controls.find(p=>p.slot==='color');
 const origin=host.subject(),clip=origin.c,project=origin.doc;
 let pending=null;
 const marks=Tracks.items(project).filter(p=>p.lane==='m'&&p.start>=origin.start&&p.start<origin.start+clip.d)
  .sort((a,b)=>a.start-b.start);
 const masks=project.masks||[];
 const options=(list,label)=>list.map(p=>'<option value="'+p.id+'">'+esc(label(p))+'</option>').join('');
 const choices=marks.map(p=>({id:project.marks[p.id].uid||0,start:p.start}));
 const nearest=choices.slice().sort((a,b)=>Math.abs(a.start-origin.frame)-Math.abs(b.start-origin.frame))[0];
 const title=host.name(clip.asset);
 body.innerHTML='<div class="row who"><b>'+esc(title)+'</b><span class="dim">画面 '+clip.id+'</span></div>'+header+
  '<div class="block move-tool subject-tool">'+
  '<div class="row subject-row"><label for="subjectMark">标记</label><select id="subjectMark">'+
  (options(choices,p=>'第 '+p.start+' 帧')||'<option value="0">先按 D 打标记</option>')+'</select><button id="subjectAdd" class="subbtn">标记此帧</button></div>'+
  '<div class="row subject-row"><label for="subjectMask">蒙版</label><select id="subjectMask">'+
  (options(masks,m=>host.name(m.asset))||'<option value="0">请选择灰度图</option>')+'</select><button id="subjectImport" class="subbtn">导入蒙版</button>'+
  '<input type="file" id="maskFile" accept="image/png,image/webp,image/jpeg" hidden></div>'+
  '<div class="row subject-row"><label for="subjectColor">'+esc(color.label)+'</label><input id="subjectColor" type="color"><span id="colorCode"></span><button id="black" class="subbtn">黑色</button></div>'+
  '<div class="tool-param"><label for="subjectLength">'+esc(duration.label)+'</label><input id="subjectLength" type="range">'+
  '<div class="field"><input type="number" aria-label="'+esc(duration.label)+'帧数" id="subjectFrames">'+duration.unit+'</div></div>'+
  '<div id="moveStatus" role="status"></div>'+
  '<div class="row tool-actions"><button id="resetTool">重置</button><button id="previewTool" class="subbtn">预览</button><button id="applyTool" class="accent">应用</button></div>'+
  '<div class="row preset-row"><select id="presetList" aria-label="参数预设"></select><button id="managePresets">'+ico('Save')+'另存预设</button></div>'+
  '<button class="remove-flash" id="adjustFlash" hidden>调整闪色蒙版与运镜</button>'+
  '<button class="remove-flash" id="removeFlash" hidden>删除这次闪色</button>'+
  '<p>白色保留主体，黑色换背景，灰色半透明。应用后可单独调节蒙版的位置、大小、旋转与运镜。</p></div>';
 for(const id of ['subjectLength','subjectFrames']){
  const input=$(id);
  input.min=duration.min;input.max=duration.max;input.step=duration.step
 }
 const mark=$('subjectMark'),mask=$('subjectMask');
 if(nearest)mark.value=nearest.id;
 if(masks.length)mask.value=masks.at(-1).id;
 const current=()=>project.flashes?.find(p=>p.markId===+mark.value);
 const selection=()=>({clipId:clip.id,markId:+mark.value,maskId:+mask.value});
 function calculate(){
  const now=host.subject();
  if(now.c!==clip||now.doc!==project)return {error:'选区已变化，请重新选择片段'};
  if(project.hide.v||project.hide.fx)return {error:'请先显示画面和运镜轨'};
  return host.runtime.stage(project,selection(),0,tool,settings.get())
 }
 function fields(){
  const v=settings.get(),d=v[action.duration];
  $('subjectLength').value=d;rangePaint($('subjectLength'));
  if($('subjectFrames')!==document.activeElement)$('subjectFrames').value=d;
  $('subjectColor').value=v[action.color];set('colorCode',v[action.color])
 }
 function refresh(result=calculate()){
  const info=$('moveStatus');
  info.textContent=result.error||('第 '+result.start+' – '+(result.start+result.count-1)+' 帧 · '+(result.changed?'仅改变背景':'已应用'));
  info.classList.toggle('warning',!!result.error);
  $('applyTool').disabled=!result.changed;
  $('previewTool').disabled=!result.changed&&!pending;
  set('previewTool',pending?'取消预览':'预览');on($('previewTool'),pending);
  toggle('removeFlash',!!current());toggle('adjustFlash',!!current());
  $('subjectAdd').disabled=!!Tracks.active(project,'m',host.subject().frame)
 }
 function clear(){
  if(!pending)return;
  host.runtime.discard(pending);pending=null;host.layerPreview(null)
 }
 function discard(){clear();refresh()}
 function preview(){
  stop();
  const result=calculate();
  if(result.changed){
   const f=host.subject().frame;
   if(f<result.start||f>=result.start+result.count)go(result.start);
   if(!$('subjectMark')||$('subjectMark')!==mark)return;
   if(pending)host.runtime.discard(pending);
   pending=result;host.layerPreview(result.doc)
  }else clear();
  refresh(result)
 }
 function apply(){
  const draft=pending||calculate();
  if(!draft.changed)return refresh(draft);
  const result=host.runtime.commit(host.subject().doc,selection(),draft);
  clear();
  if(result.error)return refresh(result);
  if(host.layerApply(project,clip,result.doc))tell('已应用 '+result.count+' 帧背景闪色 · 可撤销')
 }
 function loadEffect(){
  const effect=current();
  if(effect){
   mask.value=effect.maskId;
   const v={[action.duration]:effect.d,[action.color]:effect.color};
   try{RiftTools.checkValues(tool,v);settings.set(v)}catch{settings.set(RiftTools.defaults(tool))}
  }
  fields();refresh()
 }
 function edit(k,v){
  settings.set({...settings.get(),[k]:v});
  $('presetList').value='';fields();preview()
 }
 mark.onchange=()=>{clear();mark.blur();loadEffect();const p=choices.find(p=>p.id===+mark.value);if(p)go(p.start)};
 mask.onchange=()=>{mask.blur();preview()};
 $('subjectLength').oninput=e=>edit(action.duration,e.target.valueAsNumber);
 $('subjectFrames').oninput=e=>edit(action.duration,e.target.valueAsNumber);
 $('subjectColor').oninput=e=>edit(action.color,e.target.value);
 click('black',()=>edit(action.color,'#000000'));
 click('subjectAdd',()=>{clear();if(!Tracks.active(project,'m',host.subject().frame))markFrame()});
 click('subjectImport',()=>{clear();$('maskFile').click()});
 $('maskFile').onchange=e=>{const file=e.target.files[0];if(file)importMedia([file],true)};
 click('resetTool',()=>{clear();settings.set(RiftTools.defaults(tool));$('presetList').value='';fields();refresh()});
 click('previewTool',()=>pending?discard():preview());
 click('applyTool',apply);
 click('adjustFlash',()=>{
  clear();
  if(current())MaskUI.open(EditModel.item(project,{lane:'v',id:clip.id}),current().markId)
 });
 click('removeFlash',()=>{
  clear();
  if(current())host.layerApply(project,clip,{...project,flashes:project.flashes.filter(p=>p!==current())})
 });
 loadEffect();
 return {get pending(){return pending},discard,clear,loadPreset(){fields();preview()},sync(){
  const f=host.subject().frame;
  $('subjectAdd').disabled=!!Tracks.active(project,'m',f);
  if(!playing&&!pending){
   const p=choices.find(p=>p.start===f&&p.id);
   if(p&&p.id!==+mark.value){mark.value=p.id;loadEffect()}
  }
 }}
}
