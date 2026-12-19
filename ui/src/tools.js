// Shared host controls for registered and imported tools.
function createToolPanel(host) {
 const axes=Object.fromEntries(ToolSpec.curves.map(k=>[k,ToolSpec.axes[k].name]));
 const available=t=>t.id!=='background-flash'||host.hasMedia();
 const box=createToolbox({choose,readValues:()=>values,loadValues,available,host});
 let tool=box.first(), values=tool?RiftTools.defaults(tool):{}, gesture=null, pending=null;
 let invalidRange=false,subject=null;
 let commands,keys,storageKey,showPresets,controls,steps;
 const grouped=()=>ToolGroup.is(tool);
 const moving=()=>tool.action?.type==='move';
 const anchored=()=>tool.selection==='playhead';
 function choose(next) {
  cancel();
  if (next!==tool) {
   tool=next;
   values=tool?RiftTools.defaults(tool):{};
  }
  host.remount();
 }
 function setupKeys() {
  const p=controls.find(p=>p.slot==='offset');
  const quick=moving() && p.min<=-1 && p.max>=1 && p.step===1;
  commands=quick?[
   {id:'earlier',label:'提前 1 帧',delta:-1,key:'['},
   {id:'later',label:'延后 1 帧',delta:1,key:']'}
  ]:[];
  commands.push({id:'previewTool',label:'切换预览',key:'p'},{id:'applyTool',label:'应用工具',key:'a'});
  storageKey='rift.'+tool.id+'.shortcuts';
  keys=loadKeys();
 }
 function showKeys() {
  commands.forEach(({id},i)=>{
   if ($(id+'Key')) set(id+'Key',keys[i].toUpperCase());
   $(id).title=commands[i].label+'（'+keys[i].toUpperCase()+'）';
  });
 }
 function allowed(key) {
  return typeof key==='string' && /^[a-z0-9\[\]]$/.test(key) && !(key in host.editorKeys);
 }
 function defaults() { return commands.map(cmd=>cmd.key) }
 function loadKeys() {
  try {
   const keys = JSON.parse(localStorage.getItem(storageKey));
   if (Array.isArray(keys) && keys.length===2 && commands.length===4) keys.push(...defaults().filter(k=>!keys.includes(k)).slice(0,2));
   if (Array.isArray(keys) && keys.length===commands.length && keys.every(allowed) && new Set(keys).size===keys.length) return keys;
  } catch {} // Some browsers disable storage for local files.
  return defaults();
 }
 function configure() {
  dialog('工具快捷键','<p>点击要更换的按键，再按字母、数字或方括号。快捷键仅在工具页生效。</p>'+
   commands.map(({label},i)=>'<p class="row">'+label+'<button class="subbtn binding">'+keys[i].toUpperCase()+'</button></p>').join('')+
   '<button id="resetBindings">恢复默认</button>');
  function save(next) {
   keys = next;
   try { localStorage.setItem(storageKey,JSON.stringify(keys)) }
   catch { tell('浏览器未开放本地存储，快捷键仅本次有效') }
   closeDlg();
   $('configureKeys').focus();
   showKeys();
  }
  click('resetBindings',()=>save(defaults()));
  all('.binding').forEach((button,i)=>{
   button.onblur=()=>{button.onkeydown=null;button.textContent=keys[i].toUpperCase()};
   button.onclick=()=>{
    button.focus();
    button.textContent='请按键…';
    button.onkeydown=e=>{
     if (['Escape','Tab'].includes(e.key)) return;
     e.preventDefault();
     e.stopPropagation();
     const key=shortcut(e);
     if (!allowed(key) || keys.some((k,j)=>k===key && i!==j)) return tell('此键已占用或不支持，请换一个键');
     save(keys.map((k,j)=>i===j?key:k));
    };
   };
  });
 }
 function shortcut(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return '';
  return ({BracketLeft:'[',BracketRight:']'})[e.code] || e.key.toLowerCase();
 }
 function keydown(e) {
  if (!$('toolSelect')?.offsetWidth) return false;
  const cmd=commands[keys.indexOf(shortcut(e))];
  if (!cmd) return false;
  e.preventDefault();
  if (!e.repeat && !$(cmd.id).disabled) $(cmd.id).click();
  return true;
 }

 // Start with the nearest interior keys around the playhead on each curve.
 function initialRange(c, local) {
  const times=[];
  const targets=RiftTools.axesOf(tool);
  for (const axis of targets) {
   const inner=(c.keys[axis]||[]).map(([t])=>t).filter(t=>t>0 && t<c.d-1);
   if (inner.length) times.push(inner.filter(t=>t<=local).pop() ?? inner[0],inner.find(t=>t>=local) ?? inner[inner.length-1]);
  }
  if (!times.length) times.push(0,c.d-1);
  return {clipId:c.id,start:Math.min(...times),end:Math.max(...times)+1,axes:targets};
 }
 function parameter(p) {
  const id='param-'+p.id;
  const label='<label for="'+id+'">'+esc(p.label)+'</label>';
  if (p.type==='color')return '<div class="row subject-row">'+label+'<input type="color" id="'+id+'"></div>';
  if (p.type==='boolean') return '<div class="tool-switch"><input type="checkbox" id="'+id+'">'+label+'</div>';
  const {unit}=p;
  const {c}=host.read();
  const span=p.slot==='offset' && p.step===1 && p.min<0 && p.max>0?c.d-1:null;
  const attrs=' min="'+(span?Math.max(-span,p.min):p.min)+'" max="'+(span?Math.min(span,p.max):p.max)+'" step="'+p.step+'"';
  return '<div class="tool-param">'+label+'<input type="range" id="'+id+'"'+attrs+'>'+
   '<div class="field"><input aria-label="'+esc(p.label)+'数值" id="value-'+p.id+'" type="number"'+attrs+'>'+unit+'</div></div>';
 }
 function toolFields(){
  if(!grouped())return controls.map(parameter).join('');
  return steps.map((step,i)=>
   '<div class="group-step"><button data-preview-step="'+i+'" title="预览到这一步">'+
   '<b>'+(i+1)+'</b><span>'+esc(step.name)+'</span><small>'+(i===steps.length-1?'完整预览':'看到这步')+'</small></button>'+
   controls.filter(p=>p.stepIndex===i).map(parameter).join('')+'</div>').join('')
 }
 function mount(body,who) {
  invalidRange=false;
  if(!tool||!available(tool)){tool=box.first();values=tool?RiftTools.defaults(tool):{}}
  const {c,local,selection}=host.read();
  const header='<div class="row tool-head">'+(tool?
   '<select id="toolSelect" aria-label="选择工具"></select><button id="favoriteTool" title="收藏工具" aria-label="收藏工具"></button>'+
   '<button id="configureKeys" aria-label="工具快捷键" title="工具快捷键">'+ico('Keyboard')+'</button>':'<span>工具已全部禁用</span>')+
   '<button id="composeTool" title="组合工具" aria-label="组合工具">＋组合</button>'+
   '<button id="importTool" aria-label="导入工具或参数预设" title="导入工具或参数预设">'+ico('Import')+'</button>'+
   '<input hidden type="file" id="toolFile" accept=".json">'+
   '<button id="manageTools" aria-label="管理与导出工具" title="管理与导出工具">'+ico('Settings2')+'</button></div>';
  if (!tool) {
   body.innerHTML=who+header;
   box.mount(null);
   return;
  }
  controls=RiftTools.controls(tool);
  steps=grouped()?ToolGroup.leaves(tool):[];
  setupKeys();
  if(LayerGroup.is(tool)){
   subject=createLayerPanel(host,body,header,tool,{get:()=>values,set:v=>values=v,sync:syncFields},parameter);
   showPresets=box.mount(tool);click('configureKeys',configure);showKeys();
   bindControls();syncFields();return
  }
  if(tool.selection==='subject'){
   subject=createSubjectPanel(host,body,header,tool,{get:()=>values,set:v=>values=v});
   showPresets=box.mount(tool);click('configureKeys',configure);showKeys();return
  }
  const allowedAxes=RiftTools.axesOf(tool);
  if (selection?.clipId!==c.id||moving()&&!selection.axes?.some(k=>allowedAxes.includes(k))) host.select(initialRange(c,local));
  const field=(id,label)=>'<label>'+label+'<input type="number" min="0" max="'+(c.d-1)+'" step="1" id="'+id+'"></label>';
  const fields=toolFields();
  const quick=commands.filter(cmd=>cmd.delta);
  const hint=grouped()?'点步骤名预览到这一步，点「应用」一次写入整组。Esc 取消。':anchored()?'按播放头位置插入 '+tool.action.points.length+' 个点。已有点不会被覆盖。':
   moving()?'拖刻度框选，拖框内移动，Esc 取消。':'虚线表示原曲线，Esc 取消预览。';
  body.innerHTML=who+header+`
   <div class="block move-tool">
    ${anchored()?'<div class="row anchor-info">'+ico('Crosshair')+'<select id="toolAnchor" aria-label="时间锚点"></select><b id="anchorFrame"></b></div>':
    '<div class="row frame-range">'+field('rangeStart','起始帧')+'<span>–</span>'+field('rangeEnd','结束帧')+'</div>'}
    <div class="axis-list">${allowedAxes.map(k=>
     '<label class="axis-'+k+'"><input type="checkbox" id="axis-'+k+'" '+(allowedAxes.length===1||grouped()?'hidden':'')+'>'+axes[k]+'<span id="frames-'+k+'"></span></label>').join('')}</div>
    <div id="keyLanes" class="${moving()?'move':anchored()?'insert':'scale'}" aria-label="关键帧曲线">
     <div class="key-plot" style="grid-template-rows:repeat(${allowedAxes.length},1fr) 22px;--rows:${allowedAxes.length}">
      ${allowedAxes.map(k=>'<div class="axis-'+k+'" id="lane-'+k+'"></div>').join('')}
      <div id="moveBand"><i data-edge="start"></i><i data-edge="end"></i></div><i id="toolCursor"></i>
      <div class="key-ruler"><span>0</span><span>${Math.floor(c.d/2)}</span><span>${c.d-1}</span></div>
     </div>
    </div>
    <div class="row move-summary"><span id="moveStatus" role="status"></span><span id="localFrame"></span></div>
    ${quick.length?'<div class="row move-actions">'+quick.map(({id,label})=>
     '<button class="subbtn" id="'+id+'">'+label+'<kbd id="'+id+'Key"></kbd></button>').join('')+'</div>':''}
    ${quick.length?'<details id="fineMove"><summary>按帧数预览与应用</summary>':''}
    <div class="tool-fields">${fields}</div>
    <div class="row tool-actions"><button id="resetTool" title="重置参数">${ico('RotateCcw')}重置</button>
     <button id="previewTool" class="subbtn">预览</button><button id="applyTool" class="accent">应用</button></div>
    ${quick.length?'</details>':''}
    <div class="row preset-row"><select id="presetList" aria-label="参数预设"></select><button id="managePresets">${ico('Save')}另存预设</button></div>
    <p>${!anchored() && !allowedAxes.some(k=>c.keys[k]?.length)?'请先用「效果」添加横向摇摆，或选择「定点摇摆」插入关键帧。':hint}</p>
   </div>`;
  if(grouped()){
   const review=body.querySelector('.move-summary');
   review.classList.add('group-review');
   review.after(body.querySelector('.tool-actions'));
  }
  showPresets=box.mount(tool);
  if(anchored()){
   const {doc,start}=host.read();
   html('toolAnchor',anchorChoices(doc,start,c.d));
   $('toolAnchor').onchange=()=>{
    clearDraft();
    const t=anchorTime();
    if($('toolAnchor').value!=='')go(start+t);
    if($('toolAnchor'))preview()
   }
  }
  click('configureKeys',configure);
  showKeys();
  quick.forEach(({id,delta})=>click(id,()=>step(delta)));
  click('resetTool',()=>{showPresets();loadValues(null)});
  click('previewTool',()=>pending&&pending.index===undefined?discard():preview());
  all('[data-preview-step]').forEach((el,i)=>el.onclick=()=>preview(i<steps.length-1?i:undefined));
  click('applyTool',apply);
  bindControls();
  if (!anchored()) {
   for (const id of ['rangeStart','rangeEnd']) {
    $(id).oninput=readFields;
    $(id).onkeydown=e=>{if(e.key==='Enter') e.target.blur()};
   }
   for (const k of allowedAxes) $('axis-'+k).onchange=readFields;
   const lanes=$('keyLanes');
   lanes.onpointerdown=begin;
   lanes.onpointermove=move;
   lanes.onpointerup=finish;
   lanes.onpointercancel=lanes.onlostpointercapture=cancel;
  }
  if(!host.hasMedia()&&box.has('background-flash')){
   body.insertAdjacentHTML('beforeend','<div class="block"><button id="enableFlash" class="subbtn">导入灰度图，启用背景闪色</button><input id="firstMask" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>');
   click('enableFlash',()=>$('firstMask').click());
   $('firstMask').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    discard();await importMedia([file],true);
    if(host.hasMedia()&&$('toolSelect'))choose(RiftTools.builtins.find(t=>t.id==='background-flash'))
   }
  }
  syncFields();refresh();syncTime();
 }
 function bindControls(){
  for (const p of controls) {
   const input=$('param-'+p.id), num=$('value-'+p.id);
   input.oninput=()=>edit(p,num?input.valueAsNumber:p.type==='color'?input.value:input.checked);
   if (num) {
    num.oninput=()=>edit(p,num.valueAsNumber);
    num.onkeydown=e=>{if(e.key==='Enter') num.blur()};
   }
  }
 }
 function syncFields() {
  for (const p of controls) {
   const input=$('param-'+p.id), num=$('value-'+p.id);
   if (!num) {if(p.type==='color')input.value=values[p.id];else input.checked=values[p.id];continue}
   input.value=values[p.id];rangePaint(input);
   if (num!==document.activeElement) num.value=values[p.id];
   if (p.when) num.parentElement.parentElement.hidden=!values[p.when];
  }
 }
 function edit(p,v) {
  values[p.id]=v;
  if (!v) for (const other of controls) {
   if (other.when===p.id && !ToolSpec.valueOK(other,values[other.id])) values[other.id]=other.default;
  }
  $('presetList').value='';
  syncFields();
  if(LayerGroup.is(tool))return subject.preview();
  preview();
 }
 function loadValues(preset) {
  values=preset?{...preset.values}:RiftTools.defaults(tool);
  if (preset) showPresets(preset);
  if(subject)return subject.loadPreset();
  syncFields();
  if (preset) preview();
  else discard();
 }
 function syncTime() {
  if(subject)return subject.sync();
  if (!$('toolCursor')) return;
  const {c,local}=host.read();
  $('toolCursor').style.left=local/(c.d-1)*100+'%';
  set('localFrame','第 '+local+' 帧');
  if (anchored()) {
   set('anchorFrame','第 '+(pending?.anchor??anchorTime())+' 帧');
   if (!pending) refresh();
  }
 }
 function checkedAxes() { return RiftTools.axesOf(tool).filter(k=>$('axis-'+k).checked) }
 function readFields() {
  const {c}=host.read();
  clearDraft();
  const start=$('rangeStart').valueAsNumber, end=$('rangeEnd').valueAsNumber+1;
  invalidRange=![start,end].every(Number.isInteger) || start<0 || end>c.d || start>=end;
  if (invalidRange) {
   set('previewTool','预览');on($('previewTool'),false);
   if(grouped())all('[data-preview-step]').forEach(el=>{el.disabled=true;el.setAttribute('aria-pressed','false')});
   status('请输入 0–'+(c.d-1)+' 内的起止帧',true);
   return;
  }
  const selected=checkedAxes();
  host.select({clipId:c.id,start,end,axes:selected});
  refresh();
 }
 function selectionForTool() {
  const {selection}=host.read(), allowed=RiftTools.axesOf(tool);
  if (anchored()) return selection;
  if (grouped()) {
   const frames=selection.frames&&Object.fromEntries(allowed.map(k=>[k,selection.frames[k]||
    (host.read().c.keys[k]||[]).filter(([f])=>f>=selection.start&&f<selection.end).map(([f])=>f)]));
   return {...selection,axes:allowed,frames};
  }
  if (allowed.length>1) return {...selection,axes:selection.axes.filter(k=>allowed.includes(k))};
  const axis=allowed[0];
  return {...selection,axes:allowed,frames:selection.frames?.[axis]?{[axis]:selection.frames[axis]}:undefined};
 }
 function anchorTime(){
  const mark=$('toolAnchor')?.value;
  return mark?Number(mark):host.read().local
 }
 function calculate(params=values,anchor=anchorTime()) {
  if (invalidRange) return {error:'请先修正起止帧'};
  return host.runtime.stage(host.read().doc,selectionForTool(),anchor,tool,params);
 }
 function clearDraft() {
  if (pending) {host.runtime.discard(pending.draft);pending=null;host.preview(null)}
 }
 function discard() {if(subject)return subject.discard();clearDraft();refresh()}
 function preview(index) {
  stop();
  const {c}=host.read(), anchor=pending?.anchor??anchorTime();
  if ($('fineMove')) $('fineMove').open=true;
  const result=calculate(values,anchor);
  if (result.changed) {
   if(pending)host.runtime.discard(pending.draft);
   pending={anchor,source:c,draft:result,index};
   host.preview(index===undefined?result.clip:result.steps[index].clip);
  } else clearDraft();
  refresh(index!==undefined&&result.changed?{...result,...result.steps[index]}:result);
 }
 function apply() {
  if (pending?.index!==undefined)return;
  const {c,local}=host.read();
  if (pending && c!==pending.source) return discard();
  const anchor=pending?.anchor??anchorTime();
  const result=pending?.draft||calculate(values,anchor);
  if (!result.changed) return refresh(result);
  pending=null;
  if(!host.apply(result,selectionForTool(),tool.action?.type==='scale')){host.preview(null);refresh();return}
  refresh();
  if (grouped()) set('moveStatus','已应用 '+steps.length+' 步 · '+result.count+' 个点');
  else if (anchored() && local===anchor) {
   set('moveStatus','已插入 '+result.count+' 个点 · 移动播放头可再次插入');
   $('moveStatus').classList.remove('warning');
  }
  else if (!moving() && !anchored()) set('moveStatus','已应用 · 峰值 '+Number(result.after.toFixed(2))+(' '+ToolSpec.axes[tool.action.axis].unit));
  tell('已应用 '+result.count+' 个关键帧 · Ctrl+Z 撤销');
 }
 function status(message,invalid) {
  set('moveStatus',message);
  $('moveStatus').classList.toggle('warning',!!invalid);
  for (const {id} of commands) $(id).disabled=!!invalid;
 }
 function refresh(result,delta=0) {
  if (invalidRange) return status('请先修正起止帧',true);
  const {doc,c,local}=host.read(),selection=selectionForTool();
  const base=moving()?doc.hide.fx?{error:'请先显示运镜轨'}:Keyframes.preview(doc,selection,0):result||calculate();
  const info=result||base;
  const view=result?.clip||c;
  const range=result?.selection||(grouped()&&!anchored()?selection:base.selection)||selection;
  const pct=t=>100*t/(c.d-1)+'%';
  const band=$('moveBand');
  band.hidden=anchored() && !!info.error;
  band.style.left='calc('+pct(range.start)+' - 6px)';
  band.style.right='calc('+pct(c.d-range.end)+' - 6px)';
  band.classList.toggle('invalid',!!info.error);
  if (!anchored()) {
   for (const [id,val] of [['rangeStart',range.start],['rangeEnd',range.end-1]]) {
    if ($(id)!==document.activeElement) $(id).value=val;
   }
  } else set('anchorFrame','第 '+(pending?.anchor??anchorTime())+' 帧');
  for (const k of RiftTools.axesOf(tool)) drawLane(view,k,range,pct);
  const action=delta ? (delta<0?'提前 ':'延后 ')+Math.abs(delta)+' 帧 · ' : '';
  const metric=n=>Number(n.toFixed(2));
  const partial=pending?.index!==undefined;
  const progress=partial?'预览到第 '+(pending.index+1)+' 步':steps.length+' 步';
  const summary=grouped()?progress+' · '+(info.changed?info.count+' 个点':'结果无变化'):moving()?action+'已选 '+info.count+' 个点':anchored()?'插入 '+info.count+' 个点':
   '峰值 '+metric(info.before||0)+' → '+metric(info.after||0)+(' '+ToolSpec.axes[tool.action.axis].unit);
  status(info.error||summary,info.error);
  if(grouped())all('[data-preview-step]').forEach((el,i)=>{
   el.disabled=!!info.error||!info.changed;
   el.setAttribute('aria-pressed',String(!!pending&&i===(pending.index??steps.length-1)))
  });
  set('previewTool',partial?'完整预览':pending?'取消预览':'预览');
  on($('previewTool'),pending);
  const candidate=moving()?pending?.draft||calculate():info;
  if (moving() && candidate.error && !info.error && !gesture && $('fineMove')?.open) {
   set('moveStatus',candidate.error);
   $('moveStatus').classList.add('warning');
  }
  $('applyTool').disabled=partial || !!info.error || !candidate.changed;
  $('previewTool').disabled=$('applyTool').disabled && !pending;
 }
 function drawLane(c,k,range,pct) {
  const lane=$('lane-'+k);
  const pts=c.keys[k] || [], checked=range.axes.includes(k);
  const times=range.frames?.[k] || (checked?pts.filter(([t])=>t>=range.start && t<range.end).map(([t])=>t):[]);
  showTimes(k,times,pts.length);
  // Proposed insertions appear on the curve only once preview starts.
  if (anchored() && !pending && lane.source===c) return;
  lane.source=pending?null:c;
  const chosen=new Set(anchored()&&!pending?[]:times), values=pts.map(p=>p[1]);
  const reference=host.read().c.keys[k]||[];
  const allValues=values.concat(reference.map(p=>p[1]));
  const lo=Math.min(...allValues), hi=Math.max(...allValues);
  const x=t=>100*t/(c.d-1), y=v=>hi===lo?16:26-20*(v-lo)/(hi-lo);
  $('axis-'+k).checked=checked;
  lane.classList.toggle('inactive',!anchored()&&!checked);
  const ghost=pending && reference.length?'<path class="before-curve" d="'+curvePath(host.read().c,k,x,y,100)+'"/>':'';
  lane.innerHTML=pts.length ? '<svg viewBox="0 0 100 32" preserveAspectRatio="none">'+ghost+'<path d="'+curvePath(c,k,x,y,100)+'"/></svg>'+
   pts.map(([t,v])=>'<i class="'+(chosen.has(t)?'chosen':'')+'" style="left:'+pct(t)+';top:'+y(v)/32*100+'%"></i>').join('') : '';
 }
 function showTimes(k,times,hasPoints=true) {
  const summary=$('frames-'+k);
  summary.textContent=times.length>3 ? times.length+' 个点' : times.join('、') || (hasPoints?'—':'无关键帧');
  summary.title=times.join('、');
 }
 function step(delta) {
  clearDraft();
  const result=calculate({[tool.action.offset]:delta});
  if (result.error) { host.preview(null); tell(result.error) }
  else host.apply(result,selectionForTool());
  refresh();
 }

 // Keep the source and the pointer origin fixed until release. Never accumulate deltas.
 function begin(e) {
  if (e.button!==0 || gesture) return;
  const {doc,c}=host.read(), selection=selectionForTool();
  const el=$('keyLanes'), rect=el.querySelector('.key-plot').getBoundingClientRect();
  const scale=(c.d-1)/rect.width;
  const frame=px=>clamp(Math.round((px-rect.left)*scale),0,c.d-1);
  const kind=e.shiftKey || !e.target.closest('#moveBand')?'select':e.target.dataset.edge || (moving()?'move':'select');
  if (kind==='move' && (invalidRange || $('earlier')?.disabled || !checkedAxes().length)) return;
  clearDraft();
  invalidRange=false;
  stop();
  e.preventDefault();
  document.activeElement.blur();
  el.setPointerCapture(e.pointerId);
  gesture={id:e.pointerId,kind,doc,c,selection,scale,frame,origin:e.clientX};
  move(e);
 }
 function move(e) {
  if (!gesture || e.pointerId!==gesture.id) return;
  const {kind,c,selection,frame,scale,origin}=gesture;
  const {start,end}=selection;
  const delta=Math.round((e.clientX-origin)*scale);
  if (delta===gesture.delta && kind!=='select') return;
  gesture.delta=delta;
  if (kind==='move') {
   const result=calculate({[tool.action.offset]:delta});
   host.preview(delta && !result.error ? result.clip : null);
   refresh(result,delta);
  } else {
   const a=kind==='start'?end-1:kind==='end'?start:frame(origin);
   const b=kind==='select'?frame(e.clientX):clamp((kind==='start'?start:end-1)+delta,0,c.d-1);
   const next={clipId:c.id,start:Math.min(a,b),end:Math.max(a,b)+1,axes:checkedAxes()};
   // Returning a handle to its origin must keep exact membership after a move.
   if (kind!=='select' && next.start===start && next.end===end && next.axes.join()===selection.axes.join()) {
    next.frames=selection.frames;
   }
   host.select(next);
   refresh();
  }
 }
 function finish(e) {
  if (!gesture || e.pointerId!==gesture.id) return;
  move(e);
  const {kind,delta,doc,c}=gesture;
  gesture=null;
  if (kind!=='move') return;
  const current=host.read();
  if (delta && c===current.c) return step(delta);
  host.preview(null);
  refresh();
 }
 function cancel() {
  if (!gesture) return;
  host.select(gesture.selection);
  gesture=null;
  host.preview(null);
  if ($('keyLanes')) refresh();
 }
 function reset() {
  subject?.clear();subject=null;
  cancel();
  clearDraft();
 }
 return {mount,syncTime,keydown,cancel,reset,discard,get pending(){return !!pending||!!subject?.pending},get dragging(){return !!gesture}};
}
