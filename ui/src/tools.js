// Tool controls share the editor's selection, preview and history.
function createToolPanel(host) {
 const commands = [
  {id:'earlier', label:'提前 1 帧', delta:-1, key:'['},
  {id:'later', label:'延后 1 帧', delta:1, key:']'}
 ];
 const storageKey = 'rift.move-keys.shortcuts';
 const axes = {x:'横移', scale:'缩放'};
 let gesture = null;

 function allowed(key) {
  return typeof key==='string' && /^[a-z0-9\[\]]$/.test(key) && !(key in host.editorKeys);
 }
 function defaults() { return commands.map(cmd=>cmd.key) }
 function loadKeys() {
  try {
   const keys = JSON.parse(localStorage.getItem(storageKey));
   if (Array.isArray(keys) && keys.length===commands.length && keys.every(allowed) && new Set(keys).size===keys.length) return keys;
  } catch {} // Some browsers disable storage for local files.
  return defaults();
 }
 let keys = loadKeys();
 function configure() {
  dialog('移动快捷键','<p>点击要更换的按键，再按字母、数字或方括号。快捷键仅在工具页生效。</p>'+
   commands.map(({label},i)=>'<p class="row">'+label+'<button class="subbtn binding">'+keys[i].toUpperCase()+'</button></p>').join('')+
   '<button id="resetBindings">恢复默认</button>');
  function save(next) {
   keys = next;
   try { localStorage.setItem(storageKey,JSON.stringify(keys)) }
   catch { tell('浏览器未开放本地存储，快捷键仅本次有效') }
   closeDlg();
   $('configureKeys').focus();
   commands.forEach(({id},i)=>set(id+'Key',keys[i].toUpperCase()));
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
  const cmd=commands[keys.indexOf(shortcut(e))];
  if (!cmd || !$('keyLanes')?.offsetWidth) return false;
  e.preventDefault();
  if (!e.repeat && !$(cmd.id).disabled) step(cmd.delta);
  return true;
 }

 // Start with the nearest interior keys around the playhead on each curve.
 function initialRange(c, local) {
  const times=[];
  for (const axis of Object.keys(axes)) {
   const inner=(c.keys[axis]||[]).map(([t])=>t).filter(t=>t>0 && t<c.d-1);
   if (inner.length) times.push(inner.filter(t=>t<=local).pop() ?? inner[0],inner.find(t=>t>=local) ?? inner[inner.length-1]);
  }
  if (!times.length) times.push(0,c.d-1);
  return {clipId:c.id,start:Math.min(...times),end:Math.max(...times)+1,axes:Object.keys(axes)};
 }
 function mount(body,who) {
  const {c,local,selection}=host.read();
  if (selection?.clipId!==c.id) host.select(initialRange(c,local));
  const field=(id,label)=>'<label>'+label+'<input type="number" min="0" max="'+(c.d-1)+'" step="1" id="'+id+'"></label>';
  body.innerHTML=who+`
   <div class="block move-tool">
    <div class="bt row"><h3>整组挪动关键帧</h3><button id="configureKeys" title="设置移动快捷键" aria-label="设置移动快捷键">${ico('Keyboard')}</button></div>
    <div class="row frame-range">${field('rangeStart','起始帧')}<span>–</span>${field('rangeEnd','结束帧')}</div>
    <div class="axis-list">${Object.entries(axes).map(([k,label])=>
     '<label class="axis-'+k+'"><input type="checkbox" id="axis-'+k+'">'+label+'<span id="frames-'+k+'"></span></label>').join('')}</div>
    <div id="keyLanes" aria-label="拖动空白处框选关键帧，拖动选区移动">
     <div class="key-plot">
      <div class="axis-x" id="lane-x"></div><div class="axis-scale" id="lane-scale"></div>
      <div id="moveBand"><i data-edge="start"></i><i data-edge="end"></i></div><i id="toolCursor"></i>
      <div class="key-ruler"><span>0</span><span>${Math.floor(c.d/2)}</span><span>${c.d-1}</span></div>
     </div>
    </div>
    <div class="row move-summary"><span id="moveStatus" role="status"></span><span id="localFrame"></span></div>
    <div class="row move-actions">${commands.map(({id,label},i)=>
     '<button class="subbtn" id="'+id+'">'+label+'<kbd id="'+id+'Key">'+keys[i].toUpperCase()+'</kbd></button>').join('')}</div>
    <p>${c.keys.x?.length || c.keys.scale?.length
      ? '拖动底部刻度框选，包含起止帧。拖动框内预览，松手应用，Esc 取消。'
      : '当前片段没有横移或缩放关键帧。可在左侧「效果」里点「横向摇摆」添加。'}</p>
   </div>`;
  click('configureKeys',configure);
  commands.forEach(({id,delta})=>click(id,()=>step(delta)));
  for (const id of ['rangeStart','rangeEnd']) {
   $(id).oninput=readFields;
   $(id).onkeydown=e=>{ if (e.key==='Enter') e.target.blur() };
  }
  for (const k of Object.keys(axes)) $('axis-'+k).onchange=readFields;
  const lanes=$('keyLanes');
  lanes.onpointerdown=begin;
  lanes.onpointermove=move;
  lanes.onpointerup=finish;
  lanes.onpointercancel=lanes.onlostpointercapture=cancel;
  refresh();
  syncTime();
 }
 function syncTime() {
  if (!$('toolCursor')) return;
  const {c,local}=host.read();
  $('toolCursor').style.left=local/(c.d-1)*100+'%';
  set('localFrame','第 '+local+' 帧');
 }
 function checkedAxes() { return Object.keys(axes).filter(k=>$('axis-'+k).checked) }
 function readFields() {
  const {c}=host.read();
  const start=$('rangeStart').valueAsNumber, end=$('rangeEnd').valueAsNumber+1;
  if (![start,end].every(Number.isInteger) || start<0 || end>c.d || start>=end) {
   status('请输入 0–'+(c.d-1)+' 内的起止帧',true);
   return;
  }
  host.select({clipId:c.id,start,end,axes:checkedAxes()});
  refresh();
 }
 function status(message,invalid) {
  set('moveStatus',message);
  $('moveStatus').classList.toggle('warning',!!invalid);
  for (const {id} of commands) $(id).disabled=!!invalid;
 }
 function refresh(result,delta=0) {
  const {doc,c,selection}=host.read();
  result=result || Keyframes.preview(doc,selection,0);
  const view=result.clip || c, range=result.selection || selection;
  const pct=t=>100*t/(c.d-1)+'%';
  const band=$('moveBand');
  band.style.left='calc('+pct(range.start)+' - 6px)';
  band.style.right='calc('+pct(c.d-range.end)+' - 6px)';
  band.classList.toggle('invalid',!!result.error);
  for (const [id,val] of [['rangeStart',range.start],['rangeEnd',range.end-1]]) {
   if ($(id)!==document.activeElement) $(id).value=val;
  }
  for (const k of Object.keys(axes)) drawLane(view,k,range,pct);
  const action=delta ? (delta<0?'提前 ':'延后 ')+Math.abs(delta)+' 帧 · ' : '';
  status(result.error || action+'已选 '+result.count+' 个点',result.error);
 }
 function drawLane(c,k,range,pct) {
  const pts=c.keys[k] || [], checked=range.axes.includes(k);
  const times=range.frames?.[k] || (checked?pts.filter(([t])=>t>=range.start && t<range.end).map(([t])=>t):[]);
  const chosen=new Set(times), values=pts.map(p=>p[1]);
  const lo=Math.min(...values), hi=Math.max(...values);
  const x=t=>100*t/(c.d-1), y=v=>hi===lo?16:26-20*(v-lo)/(hi-lo);
  const lane=$('lane-'+k);
  $('axis-'+k).checked=checked;
  lane.classList.toggle('inactive',!checked);
  const summary=$('frames-'+k);
  summary.textContent=times.length>3 ? times.length+' 个点' : times.join('、') || (pts.length?'—':'无关键帧');
  summary.title=times.join('、');
  lane.innerHTML=pts.length ? '<svg viewBox="0 0 100 32" preserveAspectRatio="none"><path d="'+curvePath(c,k,x,y,100)+'"/></svg>'+
   pts.map(([t,v])=>'<i class="'+(chosen.has(t)?'chosen':'')+'" style="left:'+pct(t)+';top:'+y(v)/32*100+'%"></i>').join('') : '';
 }
 function step(delta) {
  const {doc,selection}=host.read();
  const result=Keyframes.preview(doc,selection,delta);
  if (result.error) { host.preview(null); tell(result.error) }
  else host.apply(result);
  refresh();
 }

 // Keep the source and the pointer origin fixed until release. Never accumulate deltas.
 function begin(e) {
  if (e.button!==0 || gesture) return;
  const {doc,c,selection}=host.read();
  const el=$('keyLanes'), rect=el.querySelector('.key-plot').getBoundingClientRect();
  const scale=(c.d-1)/rect.width;
  const frame=px=>clamp(Math.round((px-rect.left)*scale),0,c.d-1);
  const kind=e.shiftKey || !e.target.closest('#moveBand')?'select':e.target.dataset.edge || 'move';
  if (kind==='move' && $('earlier').disabled) return;
  stop();
  e.preventDefault();
  document.activeElement.blur();
  el.setPointerCapture(e.pointerId);
  gesture={id:e.pointerId,kind,doc,c,selection,scale,frame,origin:e.clientX};
  move(e);
 }
 function move(e) {
  if (!gesture || e.pointerId!==gesture.id) return;
  const {kind,doc,c,selection,frame,scale,origin}=gesture;
  const {start,end}=selection;
  const delta=Math.round((e.clientX-origin)*scale);
  if (delta===gesture.delta && kind!=='select') return;
  gesture.delta=delta;
  if (kind==='move') {
   const result=Keyframes.preview(doc,selection,delta);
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
  if (delta && doc===current.doc && c===current.c) return step(delta);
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
 return {mount,syncTime,keydown,cancel,get dragging(){return !!gesture}};
}
