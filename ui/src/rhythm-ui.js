// Mode-local controls and a lightweight timeline row. Only committed taps
// live in the project. Bindings and the next tap's shape stay on this device.
const RhythmUI=(()=>{
 const R=Rhythm,kinds=Object.keys(R.names),storeKey='rift.rhythm/1';
 const defaults={shake:' ',black:'j'};
 let keys={...defaults},presets={},speed=1,choice=null,drag=null;
 const active=()=>mode==='rhythm';
 const locked=()=>doc.lock.rhythm||doc.hide.rhythm;
 const selected=()=>R.list(doc).find(h=>R.id(h)===choice);
 const label=k=>k===' '?'空格':k.toUpperCase();
 const allowed=k=>typeof k==='string'&&(k===' '||/^[a-z0-9\[\]]$/.test(k)&&!(k in editorKeys));
 const shortcut=e=>e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.isComposing?'':e.key.toLowerCase();
 const settings=kind=>presets[kind]||R.defaults[kind];
 function shape(hit){
  const d=R.duration(hit),path=plotPath(hit.points,t=>3+94*t/d,v=>32-.27*v,97,'linear',0,100,0);
  return '<svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><path d="'+path+'" stroke="currentColor" stroke-width="2" fill="none"/></svg>'
 }
 const card=kind=>shape(settings(kind))+R.names[kind];
 function init(){
  try{
   const stored=JSON.parse(localStorage.getItem(storeKey));
   if(kinds.every(k=>allowed(stored?.keys?.[k]))&&stored.keys.shake!==stored.keys.black)
    keys={shake:stored.keys.shake,black:stored.keys.black};
   for(const k of kinds)if(R.validPreset(k,stored?.presets?.[k]))presets[k]=stored.presets[k]
  }catch{}
  for(const b of all('[data-rate]'))b.onclick=()=>{
   if(!active()||blocked()||speed===+b.dataset.rate)return;
   speed=+b.dataset.rate;status();restartClock()
  };
  for(const b of all('[data-hit]'))b.onclick=e=>add(b.dataset.hit,e);
  click('rhythmBindings',configure);
  window.addEventListener('blur',cancel)
 }
 function save(message){
  try{localStorage.setItem(storeKey,JSON.stringify({keys,presets}));tell(message)}
  catch{tell('无法写入本机存储，设置仅本次有效')}
  status();if(tab==='fx')library()
 }
 function configure(){
  if(!active()||blocked())return;
  dialog('音乐剪辑 · 快捷键与预设',
   '<p>点按键，再按空格、字母、数字或方括号。回车始终控制播放。设置仅在本机生效。</p>'+
   kinds.map(k=>'<p class="row">'+R.names[k]+'<button class="subbtn binding" data-bind-hit="'+k+'">'+label(keys[k])+'</button></p>').join('')+
   '<button class="subbtn" id="rhythmResetKeys">恢复默认键位</button>'+
   '<p>调整曲线后点「用作预设」，下次按键就能复用。恢复内置预设会保留工程里已经添加的拍点。</p>'+
   kinds.map(k=>'<p class="row">'+R.names[k]+' · '+(presets[k]?'自定':'内置')+' · '+R.duration(settings(k))+' 帧'+
    '<button class="subbtn" data-reset-hit="'+k+'" '+(presets[k]?'':'disabled')+'>恢复内置</button></p>').join(''));
  function update(text){
   closeDlg();save(text);mount($('inspector'));$('rhythmBindings').focus()
  }
  click('rhythmResetKeys',()=>{keys={...defaults};update('已恢复空格振动、J 变黑')});
  for(const b of all('[data-reset-hit]'))b.onclick=()=>{
   delete presets[b.dataset.resetHit];update('已恢复内置预设')
  };
  for(const b of all('[data-bind-hit]')){
   const kind=b.dataset.bindHit;
   b.onblur=()=>{b.onkeydown=null;b.textContent=label(keys[kind])};
   b.onclick=()=>{
    b.focus();b.textContent='请按键…';
    b.onkeydown=e=>{
     if(e.key==='Escape'||e.key==='Tab')return;
     e.preventDefault();e.stopPropagation();
     if(e.repeat)return;
     const key=shortcut(e);
     if(!allowed(key)||kinds.some(k=>k!==kind&&keys[k]===key))
      return tell('此键已占用或不支持，请换一个键');
     keys[kind]=key;update(R.names[kind]+'已绑定到'+label(key))
    }
   }
  }
 }
 function keydown(e){
  if(e.target.matches('input,select,textarea')||e.isComposing)return false;
  const key=shortcut(e),kind=kinds.find(k=>keys[k]===key);
  if(!kind&&!['enter',' ','delete'].includes(key)){
   if(e.key!==' ')return false;
   e.preventDefault();return true
  }
  e.preventDefault();
  if(!e.repeat){
   if(kind)add(kind,e);
   else if(key==='delete')$('rhythmDelete')?.click();
   else play(false)
  }
  return true
 }
 function status(){
  const yes=active();
  toggle('prompt',!yes);toggle('rhythmBar',yes);
  main.classList.toggle('rhythm',yes);
  if(main.dataset.dock==='main'||!main.dataset.dock){
   document.querySelector('[data-dock="rhythm"]').classList.toggle('active',yes);
   document.querySelector('#mob [data-dock="main"]').classList.toggle('active',!yes)
  }
  const playLabel=yes?'播放 / 暂停（回车）':'播放 / 暂停（空格）';
  $('play').title=playLabel;$('play').setAttribute('aria-label',playLabel);
  $('addKey').disabled=yes&&(!R.list(doc).length||!!locked());
  if(!yes){speed=1;return}
  for(const k of kinds)set(k+'Key',label(keys[k]));
  for(const b of all('[data-hit]'))b.disabled=!!locked();
  for(const b of all('[data-rate]')){
   const onRate=+b.dataset.rate===speed;
   b.setAttribute('aria-pressed',String(onRate));on(b,onRate)
  }
  trackControls()
 }
 function trackControls(){
  if(!active())return;
  const del=$('cutDelete');
  del.disabled=!!locked()||!R.list(doc).length;
  del.title='删除所选拍点（Delete）';del.setAttribute('aria-label',del.title);
  set('hint','回车播放或暂停 · 横拖拍点调时间 · Alt 暂停吸附 · Esc 返回剪辑')
 }
 function playState(){
  if($('rhythmPlay'))html('rhythmPlay',playing?ico('Pause')+'暂停':ico('Play')+'试播')
 }
 function commit(old,hit,frame=f,record=false){
  if(!active()||blocked()||toolPanel.pending)return;
  if(old&&hit&&JSON.stringify(old)===JSON.stringify(hit))return go(frame);
  let next;
  try{next=R.edit(doc,span(doc),old,hit)}
  catch(error){tell(error.message);return false}
  if(!record)stop();
  checkpoint(true);
  doc=next;raw=false;choice=hit?R.id(hit):null;
  if(anchorPlayback)anchorPlayback.frame=null;
  status();on($('original'),false);
  if(frame!==f)go(frame);else paint();
  mount($('inspector'));lane(record?hit:null);
  return true
 }
 function add(kind,event){
  if(blocked()||toolPanel.pending||!$('shade').hidden)return;
  const frame=tapFrame(event);
  if(!active()){chooseMode('rhythm');dock('main')}
  if(!active())return;
  let hit;
  try{hit=R.create(kind,frame,settings(kind),span(doc))}
  catch(error){return tell(error.message)}
  if(!commit(null,hit,f,true))return;
  const b=document.querySelector('[data-hit="'+kind+'"]');
  b.animate([{filter:'brightness(1.9)'},{filter:'none'}],{duration:240});
  if(R.duration(hit)<R.duration(settings(kind)))tell('已缩短这一拍，让效果在片尾恢复')
  else if(hit.at+R.duration(hit)>=span(doc))tell('效果超出片尾，只播放工程内的部分')
 }
 function open(hit){
  if(blocked()||toolPanel.pending||!R.list(doc).includes(hit))return;
  stop();choice=R.id(hit);
  if(!active())chooseMode('rhythm');
  if(!active())return;
  go(hit.at);mount($('inspector'));highlight();
  LaneUI.reveal('rhythm')
 }
 function mount(body){
  const hits=R.list(doc);
  const hit=selected()||hits.findLast(h=>h.at<=f)||hits[0];
  choice=hit?R.id(hit):null;
  if(!hit){
   body.innerHTML='<div class="block rhythm-panel" id="rhythmIntro">'+
    '<div class="row bt"><h3>'+ico('AudioWaveform')+'跟着音乐打点</h3></div>'+
    '<p>按 <kbd>回车</kbd> 播放或暂停。听到节拍时按下效果键，也可以点击下方预设。</p>'+
    kinds.map(k=>'<button class="rhythm-example" data-example="'+k+'">'+card(k)+'<kbd id="'+k+'Hint">'+label(keys[k])+'</kbd></button>').join('')+
    '<p>'+(locked()?'请先显示并解锁音乐卡点轨。':'效果覆盖整幅画面。录入后，在这里拖动关键帧和手柄调整曲线。')+'</p>'+
    '<p class="dim">慢放只影响预览。点键盘图标可改键。</p></div>';
   for(const b of all('[data-example]')){b.disabled=!!locked();b.onclick=e=>add(b.dataset.example,e)}
   return
  }
  const i=hits.indexOf(hit);
  const button=(id,icon,label)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'">'+ico(icon)+'</button>';
  body.innerHTML='<div class="block rhythm-panel" id="rhythmPanel">'+
   '<div class="row bt"><h3>'+ico(hit.kind==='shake'?'Activity':'Moon')+R.names[hit.kind]+'</h3>'+
   '<div class="row">'+button('rhythmPrev','ChevronLeft','上一拍')+'<span class="dim">'+(i+1)+' / '+hits.length+'</span>'+button('rhythmNext','ChevronRight','下一拍')+'</div></div>'+
   '<div class="row rhythm-fields"><label>起始 <input type="number" id="rhythmAt" min="0" max="'+(span(doc)-1)+'" value="'+hit.at+'"> 帧</label>'+
   '<label>时长 <input type="number" id="rhythmDuration" min="'+(hit.points.length-1)+'" max="'+R.maxFrames+'" value="'+R.duration(hit)+'"> 帧</label></div>'+
   '<div id="rhythmEditor"></div>'+
   '<div class="row rhythm-actions"><button id="rhythmPlay" title="试播选中的这一拍，结束后返回"></button>'+
   '<button id="rhythmSave" title="下次触发时使用这条曲线">'+ico('Save')+'用作预设</button>'+
   button('rhythmDelete','Trash2','删除这一拍（Delete）')+'</div>'+
   '<p class="sc-note">'+(locked()?'请先显示并解锁音乐卡点轨':hit.at+R.duration(hit)>=span(doc)?'超出片尾的部分不会播放，可缩短时长或提前起始帧':'横拖点改时间，上下调强度，紫色手柄调缓动')+'</p></div>';
  $('rhythmPrev').disabled=i===0;$('rhythmNext').disabled=i===hits.length-1;
  click('rhythmPrev',()=>open(hits[i-1]));click('rhythmNext',()=>open(hits[i+1]));
  $('rhythmPlay').disabled=!!doc.hide.rhythm;
  playState();
  click('rhythmPlay',()=>{
   if(playing)return stop();
   if(blocked()||toolPanel.pending)return;
   raw=false;buttons();play(false,{start:Math.max(0,hit.at-5),end:Math.min(span(doc),hit.at+R.duration(hit)+6)})
  });
  $('rhythmDelete').disabled=$('rhythmSave').disabled=!!locked();
  click('rhythmDelete',()=>commit(hit,null));
  click('rhythmSave',()=>{
   presets[hit.kind]=R.preset(hit);save('已设为'+R.names[hit.kind]+'预设，下次打点生效')
  });
  RhythmCurveUI.mount(hit,!!locked(),(next,frame)=>commit(hit,next,frame))
 }
 function highlight(){
  const row=document.querySelector('[data-lane="rhythm"]');
  if(!row)return;
  row.querySelector('.chosen')?.classList.remove('chosen');
  if(active()&&choice)row.querySelector('[data-tap="'+choice+'"]')?.classList.add('chosen')
 }
 function lane(added){
  const row=document.querySelector('[data-lane="rhythm"]');if(!row)return;
  const total=span(doc),hits=R.list(doc);
  if(!added)row.replaceChildren();
  const width=$('tracks').clientWidth;
  // Keep the start of every overlapping hit clickable when overdubbing
  // earlier frames. A live tap still adds only one timeline element.
  const before=added?row.children[hits.indexOf(added)]||null:null;
  for(const h of added?[added]:hits){
   const b=document.createElement('button');
   b.dataset.tap=R.id(h);b.className='rhythm-hit '+h.kind;
   b.style.left=h.at/total*100+'%';b.style.width=(R.duration(h)+1)/total*100+'%';
   b.title=R.names[h.kind]+' · 第 '+h.at+' 帧 · 点击编辑曲线，拖动调整时间';
   b.setAttribute('aria-label',b.title);
   const size=(R.duration(h)+1)*width/total;
   if(size>9)b.innerHTML=shape(h)+(size>=80?R.names[h.kind]:'');
   b.onpointerdown=e=>begin(e,h,b);
   b.onclick=e=>{if(!e.detail||locked())open(h)};
   row.insertBefore(b,before)
  }
  highlight()
 }
 function begin(e,h,el){
  if(e.button||blocked()||toolPanel.pending||locked())return;
  e.preventDefault();stop();
  const id=e.pointerId,total=span(doc),ratio=total/$('tracks').getBoundingClientRect().width;
  const g=drag={el,id,hit:h,left:el.style.left,frame:f,project:doc};
  el.setPointerCapture(id);
  el.onpointermove=ev=>{
   if(g!==drag||ev.pointerId!==id)return;
   if(!g.moved&&Math.abs(ev.clientX-e.clientX)<3)return;
   g.moved=true;
   let at=h.at+Math.round((ev.clientX-e.clientX)*ratio);
   if(snap&&!ev.altKey&&at!==h.at)at=EditModel.snapTo(doc,at,Math.min(5*ratio,10));
   at=clamp(at,0,total-1);
   el.style.left=at/total*100+'%';g.next={...h,at};
   let preview;
   try{preview=R.edit(doc,total,h,g.next);g.error=null}
   catch(error){g.error=error.message}
   el.classList.toggle('invalid',!!g.error);
   f=at;updateTime();paintDraft(preview||doc)
  };
  el.onpointerup=ev=>{
   if(g!==drag||ev.pointerId!==id)return;
   release();
   if(g.project!==doc)return;
   if(!g.moved||g.next.at===h.at)return open(h);
   if(g.error){go(g.frame);return tell(g.error)}
   if(!active())chooseMode('rhythm');
   commit(h,g.next,g.next.at)
  };
  el.onpointercancel=el.onlostpointercapture=ev=>{if(g===drag&&ev.pointerId===id)cancel()}
 }
 function release(){
  const {el,id,frame,left}=drag;
  drag=null;f=frame;el.style.left=left;el.classList.remove('invalid');
  el.onpointermove=el.onpointerup=el.onpointercancel=el.onlostpointercapture=null;
  if(el.hasPointerCapture(id))el.releasePointerCapture(id)
 }
 function cancel(){
  RhythmCurveUI.cancel();
  if(drag){release();updateTime();paint()}
 }
 return {init,status,playState,keydown,add,card,mount,lane,trackControls,cancel,sync:()=>RhythmCurveUI.sync(),
  get dragging(){return !!drag||RhythmCurveUI.dragging},
  get rate(){return active()?speed:1},get selection(){return choice},set selection(value){choice=value}}
})();
