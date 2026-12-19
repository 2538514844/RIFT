function soundBlock(p){
 const c=p.source,a=pool[c.asset];
 if(!a.audio)return '';
 const gain=Mixer.gainOf(c);
 return '<div class="block sound-block"><div class="row bt"><h3>'+
  (Tracks.isAudio(p.lane)?'片段音量':'视频原声')+'</h3>'+
  (p.lane==='v'?'<button id="extractAudio" class="subbtn">分离原声</button>':Tracks.isAudio(p.lane)?'<button id="switchLane" class="subbtn">移到音乐 '+(p.lane==='a1'?'2':'1')+'</button>':'')+'</div>'+
  '<div class="row"><input type="range" id="clipGain" min="0" max="200" value="'+gain+'" aria-label="片段音量">'+
  '<output id="gainLabel" for="clipGain">'+gain+'%</output><button id="clipMute" title="切换片段静音">'+ico(gain?'Volume2':'VolumeX')+'</button></div></div>'
}
function bindSound(p){
 const slider=$('clipGain');
 if(!slider)return;
 slider.oninput=()=>{set('gainLabel',slider.value+'%');rangePaint(slider)};
 slider.oninput();
 const change=value=>{
  if(value===Mixer.gainOf(p.source))return;
  if(!mutate(()=>{p.source.gain=value},p.lane)){
   slider.value=Mixer.gainOf(p.source);slider.oninput()
  }
 };
 slider.onchange=()=>change(+slider.value);
 click('clipMute',()=>change(Mixer.gainOf(p.source)?0:100));
 if($('switchLane'))click('switchLane',()=>{
  const result=Tracks.place(doc,p,p.start,p.bind,p.lane==='a1'?'a2':'a1');
  if(result.error)return tell(result.error);
  mutate(()=>{doc=result.doc;trackUI.selection=result.item},p.lane)
 });
 if($('extractAudio'))click('extractAudio',()=>{
  const result=EditModel.extract(doc,pool,p.id);
  if(result.error)return tell(result.error);
  mutate(()=>{doc=result.doc;trackUI.selection=result.item},'v',result.item.lane)
 })
}
function bindAudioControls(){
 let changing=false;
 const master=$('gain');
 master.oninput=()=>{
  if(!changing){
   if(blocked()||toolPanel.pending){master.value=doc.master??54;return}
   checkpoint();changing=true
  }
  doc.schema=Layers.mediaSchema(doc);doc.master=+master.value;
  rangePaint(master);Music.level(volume())
 };
 master.onchange=()=>{changing=false;master.blur()};
 click('tempo',()=>{
  if(blocked()||toolPanel.pending)return;
  const grid=Tracks.grid(doc);
  dialog('节拍与练习音乐',
   '<p>播放时按 D 添加或删除当前帧的标记。节拍线可按自己听到的速度设置。</p>'+
   '<label class="row bpm-field">每分钟拍数<input id="bpmValue" type="number" min="30" max="300" step="1" value="'+(grid?.bpm||120)+'"></label>'+
   '<label class="row bpm-field">从当前帧开始<input id="bpmHere" type="checkbox"></label>'+
   '<label class="row bpm-field">启用练习音乐<input id="practiceAudio" type="checkbox" '+(doc.practice!==false?'checked':'')+'></label>'+
   '<label class="row bpm-field">锁定标记与练习音乐<input id="lockMarks" type="checkbox" '+(doc.lock.a?'checked':'')+'></label>'+
   entry('setTempo','AudioLines','应用节拍线')+entry('clearTempo','RotateCcw','恢复默认节拍'));
  function apply(reset){
   const value=+$('bpmValue').value,practice=$('practiceAudio').checked,lock=$('lockMarks').checked;
   if(!reset&&(!Number.isInteger(value)||value<30||value>300))return tell('请输入 30 到 300 的整数');
   if(doc.lock.a&&lock)return tell('请先取消锁定');
   mutate(()=>{
    doc.schema=Layers.mediaSchema(doc);doc.lock.a=lock;
    if(practice!== (doc.practice!==false))doc.practice=practice;
    if(reset)delete doc.tempo;
    else doc.tempo={bpm:value,start:$('bpmHere').checked?f:doc.tempo?.start||0}
   });
   bpm=true;buttons();timeline();closeDlg()
  }
  click('setTempo',()=>apply(false));click('clearTempo',()=>apply(true))
 })
}
function waveHTML(source,width,skip=0,d=source.d){
 const a=pool[source.asset];
 return a.audio?Mixer.wave(a.audio,(source.sourceIn||0)+skip,d,width,Mixer.gainOf(source)):''
}
