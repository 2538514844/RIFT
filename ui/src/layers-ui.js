function registerMask(i,existing){
 if(blocked()||toolPanel.pending)return tell('请先处理当前预览');
 if(existing&&doc.flashes?.some(p=>p.maskId===existing.id))return tell('请先删除引用这张蒙版的闪色');
 closeDlg();
 mutate(()=>{
  if(existing)doc.masks=doc.masks.filter(m=>m.id!==existing.id);
  else doc=Layers.register(doc,i).doc
 });
 tell(existing?'已移出蒙版列表':'已加入蒙版列表 · 在「工具」里选背景闪色')
}
function overlayBlock(p){
 const labels={x:'水平',y:'垂直',size:'尺寸',opacity:'不透明度'};
 return '<div class="block pip-block"><div class="row bt"><h3>画中画</h3><button id="pipReset">重置</button></div>'+
  Object.entries(Layers.fields).map(([k,[lo,hi]])=>
   '<label class="row">'+labels[k]+'<input type="range" min="'+lo+'" max="'+hi+'" id="pip-'+k+'" value="'+Layers.box(p.source)[k]+'"><output></output></label>'
  ).join('')+'<p>拖动预览中的小画面可调整位置。</p></div>'
}
function bindOverlay(p){
 click('pipReset',()=>mutate(()=>delete p.source.box,'ov'));
 for(const k of Object.keys(Layers.fields)){
  const input=$('pip-'+k);
  const show=()=>{rangePaint(input);input.nextElementSibling.textContent=input.value+'%'};
  input.disabled=!!doc.lock.ov;
  show();
  input.oninput=()=>{
   show();
   if(blocked('ov'))return;
   stop();
   const part={...p.source,box:{...Layers.box(p.source),[k]:+input.value}};
   paint({...doc,parts:doc.parts.map(c=>c===p.source?part:c)})
  };
  input.onchange=()=>{
   if(!mutate(()=>{p.source.box={...Layers.box(p.source),[k]:+input.value}},'ov'))paint()
  };
  input.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();input.value=Layers.box(p.source)[k];show();paint()}
  }
 }
}
// The subject tool uses the same catalog, presets and commands, with a different selection.
function createSubjectPanel(host,body,header,tool,settings){
 const action=tool.action,duration=tool.parameters.find(p=>p.id===action.duration);
 const origin=host.subject(),clip=origin.c,project=origin.doc;
 let pending=false;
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
  '<div class="row subject-row"><label for="subjectColor">背景</label><input id="subjectColor" type="color"><span id="colorCode"></span><button id="black" class="subbtn">黑色</button></div>'+
  '<div class="tool-param"><label for="subjectLength">'+esc(duration.label)+'</label><input id="subjectLength" type="range">'+
  '<div class="field"><input type="number" aria-label="闪色帧数" id="subjectFrames">帧</div></div>'+
  '<div id="moveStatus" role="status"></div>'+
  '<div class="row tool-actions"><button id="resetTool">重置</button><button id="previewTool" class="subbtn">预览</button><button id="applyTool" class="accent">应用</button></div>'+
  '<div class="row preset-row"><select id="presetList" aria-label="参数预设"></select><button id="managePresets">'+ico('Save')+'另存预设</button></div>'+
  '<button class="remove-flash" id="removeFlash" hidden>删除这次闪色</button>'+
  '<p>白色保留主体，黑色换背景，灰色半透明。静态蒙版会按原画面比例拉伸，随运镜一起移动。</p></div>';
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
  return RiftTools.preview(project,selection(),0,tool,settings.get())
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
  toggle('removeFlash',!!current());
  $('subjectAdd').disabled=!!Tracks.active(project,'m',host.subject().frame)
 }
 function clear(){
  if(!pending)return;
  pending=false;host.layerPreview(null)
 }
 function discard(){clear();refresh()}
 function preview(){
  stop();
  const result=calculate();
  if(result.changed){
   const f=host.subject().frame;
   if(f<result.start||f>=result.start+result.count)go(result.start);
   if(!$('subjectMark')||$('subjectMark')!==mark)return;
   pending=true;host.layerPreview(result.doc)
  }else clear();
  refresh(result)
 }
 function apply(){
  const result=calculate();
  if(!result.changed)return refresh(result);
  clear();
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
function createPipUI(){
 let gesture=null;
 function hit(e){
  if(raw||mode==='compare'||proposal||doc.hide.ov||doc.lock.ov||toolPanel.pending)return;
  const p=Tracks.active(doc,'ov',f);
  if(!p)return;
  const r=canvas.getBoundingClientRect(),a=pool[p.source.asset];
  const b=Composite.bounds(r,a.img||a,p.source);
  const x=e.clientX-r.left-b.x,y=e.clientY-r.top-b.y;
  if(x>=0&&x<b.w&&y>=0&&y<b.h)return {p,b,r}
 }
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||gesture||blocked())return;
  const found=hit(e);if(!found)return;
  stop();e.preventDefault();
  trackUI.select(found.p);panel='controls';inspect();buttons();
  gesture={...found,x:e.clientX,y:e.clientY,id:e.pointerId};
  canvas.setPointerCapture(e.pointerId)
 });
 function move(e){
  if(!gesture){canvas.style.cursor=hit(e)?'grab':'';return}
  if(gesture.id!==e.pointerId)return;
  const {r,b,p,x,y}=gesture,box=Layers.box(p.source);
  const delta=(px,space)=>space<.5?0:Math.round(100*px/space);
  gesture.box={...box,x:clamp(box.x+delta(e.clientX-x,r.width-b.w),0,100),y:clamp(box.y+delta(e.clientY-y,r.height-b.h),0,100)};
  const replacement={...p.source,box:gesture.box};
  canvas.style.cursor='grabbing';
  for(const k of ['x','y']){
   const slider=$('pip-'+k);slider.value=gesture.box[k];rangePaint(slider);
   slider.nextElementSibling.textContent=slider.value+'%'
  }
  paint({...doc,parts:doc.parts.map(part=>part===p.source?replacement:part)})
 }
 function release(){
  const {id}=gesture;gesture=null;
  if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  canvas.style.cursor=''
 }
 function cancel(){if(gesture){release();inspect();paint()}}
 canvas.addEventListener('pointermove',move);
 canvas.addEventListener('pointerup',e=>{
  if(e.pointerId!==gesture?.id)return;
  move(e);
  const {p,box}=gesture,old=Layers.box(p.source);
  release();
  if(box.x!==old.x||box.y!==old.y)mutate(()=>{p.source.box=box},'ov')
 });
 canvas.addEventListener('pointercancel',cancel);
 canvas.addEventListener('lostpointercapture',cancel);
 window.addEventListener('blur',cancel);
 return {cancel,get dragging(){return !!gesture}}
}
