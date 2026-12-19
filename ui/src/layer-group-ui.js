// Capture committed visual elements only. The saved definition contains no live bindings.
function captureLayerGroup(host,options,save){
 const {doc,c,start,frame}=host.subject();
 const source=LayerGroup.sources(doc,true).filter(p=>Tracks.overlaps(p,{start,d:c.d}));
 const motion=host.read();
 const id='scene-'+Date.now().toString(36);
 const mark=anchorChoices(doc,start,c.d);
 const optional=subject=>'<option value="">不添加</option>'+options.map(({tool,name},i)=>
  (tool.selection==='subject')===subject?'<option value="'+i+'">'+esc(name)+'</option>':'').join('');
 const rows=source.map((p,i)=>{
  const checked=p.lane!=='v'&&p.start<=frame&&frame<p.start+p.d;
  const name=LaneModel.label(doc,p.lane);
  return '<label class="capture-row"><input type="checkbox" data-capture="'+i+'" '+
   (doc.hide[p.lane]||doc.lock[p.lane]?'disabled':checked?'checked':'')+'><span>'+(p.lane==='v'?'主画面作为新叠画':
   esc(name)+' · '+LayerGroup.kinds[LayerGroup.kindOf(p)])+'</span><small>'+p.start+' – '+(p.start+p.d-1)+' f</small></label>'
 }).join('');
 dialog('从时间轴保存组合',
  '<p>勾选与当前主片段相交的图层。特效、关键帧和层级一起保存，素材在应用时指定。</p>'+
  '<label class="row group-name">名称<input id="sceneName" maxlength="32" placeholder="例如，定格冲击"></label>'+
  '<label class="row subject-row">时间锚点<select id="captureAnchor">'+mark+'</select></label>'+
  '<div class="capture-list">'+(rows||'当前片段没有叠画、调整层或文字。请先在时间轴上添加。')+'</div>'+
  '<details><summary>附加运镜与背景动作</summary>'+
  '<label class="row subject-row">运镜<select id="captureMotion">'+optional(false)+
  (doc.lock.fx||doc.hide.fx?'':'<option value="curves">复制当前运镜关键帧</option>')+'</select></label>'+
  '<label class="row subject-row" id="curveBounds" hidden>片内帧<input type="number" min="0" value="0" id="captureFrom">至'+
  '<input type="number" min="0" value="'+(motion.c.d-1)+'" id="captureTo"></label>'+
  '<label class="row subject-row">背景<select id="captureFlash">'+optional(true)+'</select></label></details>'+
  '<div class="row subject-row"><select id="exposeChoice" aria-label="要开放的参数"></select>'+
  '<button class="subbtn" id="exposeAdd">＋ 开放参数</button></div><div id="exposedFields"></div>'+
  '<p id="captureInfo" role="status"></p><div class="row"><button id="captureCancel">取消</button>'+
  '<button class="accent" id="captureSave">保存到工具箱</button></div>');
 const anchor=$('captureAnchor'),fields=$('exposedFields'),choice=$('exposeChoice'),info=$('captureInfo');
 const action=k=>{
  const value=$(k).value;
  if(value==='')return null;
  if(value==='curves')return LayerGroup.captureKeys(motion.c,(anchor.value===''?frame:start+Number(anchor.value))-motion.start,
   $('captureFrom').valueAsNumber,$('captureTo').valueAsNumber+1);
  const {tool,preset}=options[+value];
  return preset?ToolGroup.withDefaults(tool,preset.values):tool
 };
 let layers=[],choices=[],exposed=[];
 function build(){
  const parameters=exposed.map((index,i)=>({...choices[index].ref,id:'p'+(i+1),label:$('expose-'+index).value.trim()}));
  return LayerGroup.create(id,$('sceneName').value.trim()||'新组合',layers,parameters,action('captureMotion'),action('captureFlash'))
 }
 function error(e){
  info.textContent=e.message;info.classList.add('warning');$('captureSave').disabled=true
 }
 function validateScene(){
  toggle('curveBounds',$('captureMotion').value==='curves');
  try{
   const t=build();
   info.textContent=t.layers.length+' 层 · '+RiftTools.controls(t).length+' 个可调参数 · '+LayerGroup.scope(t);
   info.classList.remove('warning');$('captureSave').disabled=false
  }catch(e){error(e)}
 }
 function publish(){
  choice.innerHTML=choices.map(({name},i)=>exposed.includes(i)?'':'<option value="'+i+'">'+esc(name)+'</option>').join('');
  $('exposeAdd').disabled=!choice.options.length||exposed.length>=ToolGroup.maxParams;
  validateScene()
 }
 function update(){
  const refs=all('[data-capture]:checked').map(el=>source[+el.dataset.capture]);
  fields.replaceChildren();exposed=[];choices=[];layers=[];
  if(!refs.length)return publish();
  try{
   layers=LayerGroup.capture(doc,anchor.value===''?frame:start+Number(anchor.value),refs);
   choices=LayerGroup.options(LayerGroup.create(id,'组合',layers));
   publish()
  }catch(e){choice.replaceChildren();$('exposeAdd').disabled=true;error(e)}
 }
 click('exposeAdd',()=>{
  const i=+choice.value;
  if(!choices[i]||exposed.includes(i))return;
  exposed.push(i);
  const name=choices[i].name;
  fields.insertAdjacentHTML('beforeend','<div class="row group-name"><span title="'+esc(name)+'">'+esc(name)+
   '</span><input aria-label="自定义参数名" id="expose-'+i+'" maxlength="32" value="'+esc(name.split(' ').at(-1))+
   '"><button title="移除参数">'+ico('Trash2')+'</button></div>');
  const row=fields.lastElementChild;
  row.querySelector('input').oninput=validateScene;
  row.querySelector('button').onclick=()=>{exposed=exposed.filter(v=>v!==i);row.remove();publish()};
  publish()
 });
 all('[data-capture]').forEach(el=>el.onchange=update);
 anchor.onchange=update;
 $('captureMotion').onchange=$('captureFlash').onchange=$('sceneName').oninput=validateScene;
 $('captureFrom').oninput=$('captureTo').oninput=validateScene;
 click('captureCancel',closeDlg);
 click('captureSave',()=>{
  if(!$('sceneName').value.trim())return $('sceneName').focus();
  try{save(build())}catch(e){error(e)}
 });
 update()
}

// Session bindings are read from the current host and discarded with the panel.
function createLayerPanel(host,body,header,t,settings,parameter){
 const {doc,c,start}=host.subject(),controls=RiftTools.controls(t);
 const pictures=host.pictures(),maskIds=doc.masks||[];
 const shapeRefs=[...doc.clips.map(q=>({source:q,lane:'v',id:q.id,start:Tracks.starts(doc).map.get(q.id)})),
  ...LayerGroup.sources(doc)].filter(p=>p.source.mask&&!doc.lock[p.lane]&&!doc.hide[p.lane]);
 const maskOptions=maskIds.map(m=>'<option value="image-'+m.id+'">灰度 · '+esc(host.name(m.asset))+'</option>').join('');
 const rows=t.layers.map(({kind,data,start:offset,d},i)=>{
  const label='<div class="row"><b>'+(i+1)+' · '+LayerGroup.kinds[kind]+'</b><small>'+(offset>0?'+':'')+offset+' f　'+d+' 帧</small></div>';
  if(kind==='title'||kind==='adjustment')return '<div class="binding-row">'+label+'</div>';
  const images=pictures.filter(a=>kind!=='freeze'||a.kind==='video');
  const media=images.map(a=>'<option value="'+a.asset+'">'+esc(a.name)+'</option>').join('');
  const masks=shapeRefs.map((q,j)=>'<option value="shape-'+j+'">'+esc(LaneModel.label(doc,q.lane))+' · '+q.start+' f · '+q.id+'</option>').join('');
  return '<div class="binding-row">'+label+
   '<label class="row subject-row">素材<select id="sceneMedia-'+i+'"><option value="">当前主画面 · 跟随源时间</option>'+media+'</select></label>'+
   '<label class="row subject-row" hidden>素材起始帧<input type="number" step="1" min="0" value="0" id="sceneFrame-'+i+'"></label>'+
   (data.mask?'<label class="row subject-row">主体<select id="sceneMask-'+i+'"><option value="">'+
   (data.mask.kind==='image'?'请选择灰度图或轮廓':'组合内的蒙版')+'</option>'+masks+maskOptions+'</select></label>':'')+'</div>'
 }).join('');
 body.innerHTML=header+'<div class="block move-tool layer-composition">'+
  '<div class="row anchor-info"><select id="toolAnchor" aria-label="时间锚点">'+anchorChoices(doc,start,c.d)+'</select><b id="anchorFrame"></b></div>'+
  '<div class="row tool-actions"><button id="resetTool" title="重置参数">'+ico('RotateCcw')+'重置</button><button class="subbtn" id="previewTool">预览</button>'+
  '<button class="accent" id="applyTool">应用整组</button></div><p id="moveStatus" role="status"></p>'+
  (t.flash?'<label class="row subject-row">背景蒙版<select id="sceneFlash">'+(maskOptions||'<option value="">先添加灰度图</option>')+'</select></label>':'')+
  (t.motion?.selection==='keys'?'<label class="row subject-row">片内选区<input type="number" id="sceneFrom" min="0" value="0">至'+
    '<input type="number" id="sceneTo" min="0" value="'+(c.d-1)+'"></label>':'')+
  '<div class="tool-fields">'+controls.map(parameter).join('')+'</div>'+rows+
  '<div class="row preset-row"><select id="presetList" aria-label="参数预设"></select><button id="managePresets">'+ico('Save')+'另存预设</button></div>'+
  '<p>从下到上添加新图层，素材和蒙版仅本次生效。播放头可以在预览期间移动。按 Esc 取消。</p></div>';
 const mark=$('toolAnchor'),area=body.querySelector('.layer-composition');
 let pending=null;
 function anchor(){
  return pending?.anchor??(mark.value===''?host.subject().frame:start+Number(mark.value))
 }
 function selection(){
  const bindings=LayerGroup.bindings(t);
  bindings.forEach((b,i)=>{
   if(!b)return;
   const asset=$('sceneMedia-'+i).value;
   b.asset=asset===''?null:Number(asset);
   const still=b.asset===null||pictures.find(a=>a.asset===b.asset)?.kind!=='video';
   const field=$('sceneFrame-'+i);
   field.parentElement.hidden=still;
   b.frame=still?0:field.valueAsNumber;
   const mask=$('sceneMask-'+i)?.value;
   if(mask){
    const [kind,key]=mask.split('-');
    if(kind==='image')b.mask={kind,id:Number(key)};
    else{
     const {lane,id}=shapeRefs[Number(key)];
     b.mask={kind,lane,id}
    }
   }
  });
  const result={clipId:c.id,bindings};
  if(t.flash)result.flashMask=Number($('sceneFlash').value.split('-')[1]);
  if($('sceneFrom')){result.start=$('sceneFrom').valueAsNumber;result.end=$('sceneTo').valueAsNumber+1}
  return result
 }
 function sync(){set('anchorFrame','锚点 '+anchor()+' f')}
 function clear(){
  if(!pending)return;
  host.runtime.discard(pending);pending=null;host.layerPreview(null)
 }
 function status(msg,error=false){
  set('moveStatus',msg);
  $('moveStatus').classList.toggle('warning',error);
  set('previewTool',pending?'取消预览':'预览');on($('previewTool'),!!pending);
  $('applyTool').disabled=error;sync()
 }
 function discard(){clear();status((t.flash?'先选标记 · ':'')+LayerGroup.scope(t))}
 function calculate(){return host.runtime.stage(doc,selection(),anchor(),t,settings.get())}
 function preview(){
  stop();
  const draft=calculate();
  if(draft.changed){
   if(pending)host.runtime.discard(pending);
   pending=draft;host.layerPreview(draft.doc);
   status('预览中 · '+draft.count+' 项 · '+LayerGroup.scope(t))
  }else{clear();status(draft.error||'没有变化',true)}
 }
 function apply(){
  const draft=pending||calculate();
  if(!draft.changed)return status(draft.error||'没有变化',true);
  const result=host.runtime.commit(host.subject().doc,selection(),draft);
  clear();
  if(result.error)return status(result.error,true);
  if(host.layerApply(doc,c,result.doc,!!(t.motion||t.flash)))tell('已应用整组 · Ctrl+Z 一次撤销')
 }
 mark.onchange=()=>{
  clear();mark.blur();
  if(mark.value!=='')go(anchor());
  if($('toolAnchor')===mark)preview()
 };
 area.querySelectorAll('.subject-row select,.subject-row input').forEach(el=>el.onchange=preview);
 click('resetTool',()=>{settings.set(RiftTools.defaults(t));settings.sync();$('presetList').value='';discard()});
 click('previewTool',()=>pending?discard():preview());
 click('applyTool',apply);
 selection();discard();
 return {get pending(){return pending},discard,clear,sync,preview,loadPreset(){settings.sync();preview()}}
}
