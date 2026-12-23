// Layout fallback for old embedded Chromium builds.
(function checkFlexGap(){
 const test=document.createElement('div');
 test.style.cssText='display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
 test.append(document.createElement('div'),document.createElement('div'));document.body.append(test);
 if(test.scrollHeight<1)document.documentElement.classList.add('nogap');
 test.remove()
})();
const $=id=>document.getElementById(id),all=s=>[...document.querySelectorAll(s)],click=(id,fn)=>$(id).onclick=fn;
const ico=n=>'<svg viewBox="0 0 24 24" class="ic" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(glyphs[n]||'')+'</svg>';
const icon=(id,n)=>$(id).innerHTML=ico(n);
all('[data-i]').forEach(e=>{e.innerHTML=ico(e.dataset.i);if(e.title)e.setAttribute('aria-label',e.title)});
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const on=(el,v)=>el.classList.toggle('on',!!v),toggle=(id,v)=>$(id).hidden=!v,html=(id,v)=>$(id).innerHTML=v;
const set=(id,v)=>$(id).textContent=v;
let doc=seed(),f=270,mode='edit',prop='scale',tab='media',panel='controls',playing=false,loop=false,bpm=true,snap=true,zoom=1,raw=false,wipe=.5,proposal=null,draft=true;
const edits=createHistory();
let pool=[],notice,seqStart=0,seqEnd=0,ts=0,base=0,drag=null;
const main=$('app'), canvas=$('canvas'),g=canvas.getContext('2d',{alpha:false});
const picture=()=>locate(doc,f);
const current=()=>motionAt(doc,f),sel=()=>current().c;
const motionSources=()=>doc.clips.concat((doc.parts||[]).filter(p=>p.lane==='fx'));
const motionSource=id=>motionSources().find(c=>c.id===id);
const assetFor=c=>c.asset??locate(doc,Tracks.find(doc,{lane:'fx',id:c.id}).start).c.asset;
const trackUI=createTrackUI(),trimUI=createTrimUI(),canvasUI=createCanvasUI(),zoomUI=createZoomUI();
AnchorUI.init();
const editorKeys={' ':'play',arrowleft:'back',arrowright:'next',s:'split',delete:'cutDelete',l:'loop',m:'mute',d:'mark',n:'snap',b:'markers',f:'expand',o:'original',k:'addKey',v:'cursor'};
let keySelection=null, previewClip=null,previewProject=null;
const live=c=>CurveUI.clip?.id===c.id?CurveUI.clip:previewClip?.id===c.id?previewClip:draft?patched(c,proposal):c;
const toolRuntime=ToolRuntime.create({singlePreview:true,media:()=>ProjectFile.describe(pool)});
const toolPanel=createToolPanel({
 runtime:toolRuntime,
 editorKeys,
 remount(){stop();inspect();$('inspector').scrollTop=0},
 read:()=>({doc,...current(),selection:keySelection}),
 hasMedia:()=>Layers.modern(doc)||pool.length>8,
 subject:()=>({...picture(),doc,frame:f}),
 name:i=>pool[i].name,
 pictures:()=>pool.map(({name,kind,frames},asset)=>({name,kind,frames,asset})).filter(a=>a.kind!=='audio'),
 layerPreview(project){
  previewProject=project;
  if(project)raw=false;
  buttons();paint()
 },
 layerApply(project,clip,next,motion=true){
  if(doc!==project||picture().c!==clip||blocked('v',...(motion?['fx']:[])))return false;
  return mutate(()=>{doc=next},'v')
 },
 select(range){keySelection=range},
 preview(clip){
  previewClip=clip;
  if(clip)raw=false;
  on($('original'),raw);
  set('viewName',clip?'工具预览':mode==='compare'?'对比预览':'预览');
  const lane=document.querySelector('.clip.fx[data-id="'+sel().id+'"] .fx-content');
  if(lane)lane.innerHTML=motionLabel(live(sel()));
  paint()
 },
 apply(draft,selection,keepRange=false){
  if(selection.clipId!==sel().id||blocked('fx'))return false;
  const result=toolRuntime.commit(doc,selection,draft);
  if(result.error){tell(result.error);return false}
  stop();checkpoint();
  const {clip}=result;
  doc=result.doc;
  if(!keepRange)keySelection=result.selection;
  this.preview(null);
  if(clip.fx && !document.querySelector('.clip.fx[data-id="'+clip.id+'"]'))timeline()
  return true
 }
});
function tell(s){set('toast',s);toggle('toast',true);clearTimeout(notice);notice=setTimeout(()=>toggle('toast',false),2700)}
loadExamples();
const rangePaint=el=>el.style.setProperty('--pct',100*(el.value-el.min)/(el.max-el.min)+'%');
const volume=()=>doc.mute?0:Number($('gain').value)/100;
function blocked(...lanes){
 if(RhythmUI.dragging)return true;
 if(LayerPanel.dragging||AnchorUI.dragging)return true;
 if(CurveUI.dragging||SubjectCurveUI.dragging||trackUI.dragging||trimUI.dragging||canvasUI.dragging||Connections.dragging)return true;
 if(toolPanel.dragging){tell('请先松手或按 Esc 取消拖动');return true}
 if(proposal){tell('请先应用或放弃 AI 提案');return true}
 if(lanes.some(l=>doc.lock[l])){tell('相关轨道已锁定');return true}return false
}
function cannotRemoveMotion(id){
 if(!Tracks.lockedMask(doc,id))return false;
 tell('关联蒙版的轨道已锁定');return true
}
function cannotInsertKey(k){
 const {c,local}=current(),points=c.keys[k]||[];
 if(points.length<5000||points.some(([time])=>time===local))return false;
 tell('单条曲线最多 5000 个点');return true
}
function cannotAdd(lane){
 const {c,start}=picture();
 if(!doc.parts?.length || Tracks.active(doc,lane,f))return false;
 if(!Tracks.items(doc,false).some(p=>p.lane===lane && Tracks.overlaps(p,{start,d:c.d})))return false;
 tell('这段画面已部分覆盖'+Tracks.labels[lane]+'，请先移动已有元素或分割画面');
 return true
}
function snapshot(target){
 const state={pool:pool.slice(),f,keySelection,part:trackUI.selection,hit:RhythmUI.selection};
 // Tapping during playback must not serialize a whole video matte. Rhythm
 // edits only replace this immutable field and can upgrade a legacy schema.
 if(target?.rhythmOnly)return {...state,rhythmOnly:true,rhythm:doc.rhythm,schema:doc.schema};
 return {...state,doc:AnchorUI.snapshot(doc,copy(doc))}
}
function checkpoint(rhythmOnly=false){
 edits.push(snapshot({rhythmOnly}));
 set('saveState','未导出更改');buttons()
}
function mutate(action,...lanes){
 if(blocked(...lanes))return false;
 stop();checkpoint();action();f=clamp(f,0,span(doc)-1);
 if(lanes.includes('fx') && doc.parts)doc.parts=doc.parts.filter(p=>p.lane!=='fx'||p.fx||Object.keys(p.keys).length);
 if(lanes.includes('fx'))MaskModel.relink(doc);
 if(lanes.includes('fx')||keySelection?.clipId!==sel().id)keySelection=null;
 render();return true
}
function historyStep(back){
 if(blocked())return;
 if(toolPanel.pending){toolPanel.discard();tell('已取消工具预览');return}
 const v=edits.step(back,snapshot);if(!v)return;
 stop();
 if(v.rhythmOnly){
  doc={...doc,schema:v.schema,rhythm:v.rhythm};
  if(!v.rhythm)delete doc.rhythm
 }else doc=v.doc;
 pool=v.pool;f=v.f;keySelection=v.keySelection;trackUI.selection=v.part;RhythmUI.selection=v.hit;
 set('saveState','未导出更改');render()
}
function buttons(){
 $('undo').disabled=!edits.canUndo||!!proposal;$('redo').disabled=!edits.canRedo||!!proposal;
 $('cutDelete').disabled=!!proposal||trackUI.selection?.lane==='a'||(!trackUI.selection&&doc.clips.length===1&&!MaskUI.active());
 $('split').disabled=!!proposal;
 ['snap','markers','loop','original'].forEach((n,i)=>on($(n),[snap,bpm,loop,raw][i]));
 icon('mute',!volume()?'VolumeX':'Volume2');
 all('#modes button').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
 all('#insTabs button').forEach(b=>b.classList.toggle('active',b.dataset.panel===panel));
 document.querySelector('.notice').hidden=!proposal;
 main.classList.toggle('motion',mode==='motion');
 RhythmUI.status();
 set('viewName',previewClip||previewProject?'工具预览':mode==='compare'?'对比预览':proposal&&sel().id===proposal.id?(draft?'预览提案':'修改前'):'预览');
 if($('ab')){on($('ab'),mode==='compare');on($('before'),mode!=='compare'&&!draft);on($('listen'),mode!=='compare'&&draft)};
 set('target','@ '+pool[proposal?assetFor(motionSource(proposal.id)):picture().c.asset].name);
 $('ask').placeholder=proposal?'试听后可再输入一条指令':'告诉 AI 如何调整这个片段…';
 $('gain').disabled=doc.mute;Music.level(volume());rangePaint($('gain'));rangePaint($('zoom'))
}
function fit(){
 const w=$('monitor').clientWidth-(innerWidth<=880?12:28),h=$('monitor').clientHeight;
 const size=canvasUI.fitWidth(w,h);$('screen').style.width=Math.max(0,size)+'px';$('screen').style.height=Math.max(0,size*9/16)+'px';canvasUI.position();canvasUI.refresh()
}
const previewFrames=createPreviewQueue(error=>{
 fastPlayback=false;stop();set('frameError','无法读取视频帧 · '+error.message);toggle('frameError',true)
});
let draftTick=0,fastPlayback=false,anchorPlayback=null;
// Full-size compositing on a tracked cutout or a 3D band can consume
// the duration of a whole beat. Reuse the interactive renderer while
// playing those shots, never for still inspection, 1:1, raw or comparison.
function canPreviewPlayback(){
 return playing&&!raw&&mode!=='compare'&&$('stageZoom').value!=='native'
}
function playbackPreview(project,frame){
 if(!canPreviewPlayback())return false;
 if(mode==='rhythm')return true;
 const masked=p=>p?.mask&&(p.mask.track||p.mask.region||p.mask.strokes?.length||p.mask.expand||p.mask.feather);
 if(!project.hide.v&&masked(locate(project,frame).c))return true;
 for(const type of ['video','text'])for(const lane of LaneModel.list(project,type)){
  if(project.hide[lane])continue;
  const c=Tracks.active(project,lane,frame)?.source;
  if(c?.anchor25||(type==='video'?masked(c):c?.typography?.layout==='orbit'&&c.typography.orbit3D))return true
 }
 return false
}
// A title may start or end partway through the same continuous video.
// Changing readers there forces a seek back to a keyframe. Keep the
// decoder for the asset, and choose full-size vs draft independently.
function sessionFor(project,frame){
 return anchorPlayback&&project===doc&&canPreviewPlayback()&&
  anchorPlayback.assets.has(locate(project,frame).c.asset)?anchorPlayback:null
}
function paintDraft(project){
 const owner=doc,frame=f;
 cancelAnimationFrame(draftTick);
 draftTick=requestAnimationFrame(()=>{
  draftTick=0;
  if(doc===owner&&f===frame&&!playing)paint(project,frame,true)
 })
}
// Prepare at most one 360p picture between display deadlines. The slot
// belongs to one playback session and is discarded on pause or edit.
function nextAnchorFrame(token,project,frame){
 if(frame>=seqEnd||!playbackPreview(project,frame)||locate(project,frame-1).c!==locate(project,frame).c)return;
 const assets=pool;
 previewFrames.prefetch(videoSources(project,frame,assets),decoded=>{
  if(token!==anchorPlayback||project!==doc||assets!==pool)return;
  token.frame=null;
  const out=token.out??=new OffscreenCanvas(640,360).getContext('2d',{alpha:false,willReadFrequently:true});
  if(!out||out.isContextLost()){token.out=null;return}
  drawFrame(out,project,frame,assets,null,false,decoded,true);
  token.frame=frame
 })
}
function paint(project=previewProject||doc,frame=f,gesture=false){
 cancelAnimationFrame(draftTick);draftTick=0;
 const sources=videoSources(project,frame,pool);
 const live=fastPlayback=playbackPreview(project,frame);
 const token=sessionFor(project,frame);
 previewFrames.request(sources,decoded=>{
  toggle('frameError',false);
  const normal=token&&token===anchorPlayback&&project===doc&&frame===f&&(mode==='edit'||mode==='rhythm')&&
   !gesture&&!proposal&&!previewProject&&!previewClip&&!toolPanel.pending&&!raw;
  const prepared=normal&&live&&token.frame===frame&&!token.out.isContextLost()&&token.out.canvas;
  paintResolved(project,frame,decoded,gesture||live,prepared);
  canvas.dataset.frame=frame;
  if(project===doc&&frame===f)canvasUI.refresh();
  if(normal)nextAnchorFrame(token,project,frame+1)
 },playing,(gesture||live)&&mode!=='compare',!!token)
}
function paintResolved(project,frame,decoded,gesture=false,prepared=null){
 const {c:motion}=motionAt(project,frame),w=canvas.width,h=canvas.height;
 const peek=mode==='compare'&&!raw,comparePrev=proposal&&proposal.id===motion.id;
 const layer=(src,plain)=>prepared?presentScene(g,prepared,true):drawFrame(g,project,frame,pool,src,plain,decoded,gesture);
 const matte=!peek&&!raw&&!playing&&MaskUI.solo(g,project,frame,decoded,gesture);
 if(!matte)layer(peek&&comparePrev?patched(motion,proposal):live(motion),raw);
 if(peek){g.save();g.beginPath();g.rect(0,0,w*wipe,h);g.clip();if(previewProject&&project===previewProject)drawFrame(g,doc,frame,pool,motionAt(doc,frame).c,false,decoded);
  else layer(motion,!comparePrev&&!previewClip);g.restore()}
 const light=gesture&&playing;
 toggle('leftTag',peek||raw||!!matte||light);toggle('rightTag',peek);toggle('wipe',peek);toggle('nosrc',doc.hide.v&&!LaneModel.list(project,'video').some(lane=>!project.hide[lane]&&Tracks.active(project,lane,frame)));
 set('leftTag',light?'播放预览 · 360p':matte?'蒙版 · 白色保留':peek&&(comparePrev||previewClip||previewProject)?'修改前':'原片');set('rightTag',previewClip||previewProject?'工具预览':comparePrev?'AI 提案':'当前');$('wipe').style.left=wipe*100+'%'
}
function pointer(el,down,move,end){
 el.onpointerdown=e=>{
  if(e.button!==0||down(e)===false)return;
  e.preventDefault();el.setPointerCapture(e.pointerId);
  el.onpointermove=move;el.onpointerup=el.onpointercancel=ev=>{el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;if(end)end(ev)}
 }
}
pointer($('wipe'),()=>true,e=>{let r=canvas.getBoundingClientRect();wipe=clamp((e.clientX-r.left)/r.width,.03,.97);paint()});
function updateTime(){
 if($('orbitHint')&&!playing)OrbitUI.sync();
 if(panel==='layers')LayerPanel.sync();
 toolPanel.syncTime();FXUI.sync();SubjectCurveUI.sync();AnchorUI.sync();RhythmUI.sync();
 const jump=$('jumpFrame');
 jump.max=span(doc)-1;
 if(document.activeElement!==jump)jump.value=f;
 const code=tc(f);set('now',code);set('total',tc(span(doc)));set('timecode',code);
 const p=$('ph');if(p){p.style.left=f/span(doc)*100+'%';let v=$('viewport'),x=p.offsetLeft;
  if(x<v.scrollLeft||x>=v.scrollLeft+v.clientWidth)v.scrollLeft=Math.max(0,x-v.clientWidth*.25)
 }
}
function go(frame){
 toolPanel.cancel();
 const prev=sel().id,oldVideo=picture().c.id;f=clamp(Math.round(frame),0,span(doc)-1);
 if(sel().id!==prev){
  toolPanel.reset();
  keySelection=null;buttons();inspect();assetState();highlight()
 }else if(oldVideo!==picture().c.id){buttons();if(panel==='controls'||$('subjectMark'))inspect();assetState();highlight()}
 if($('caption') && document.activeElement!==$('caption'))$('caption').value=titleAt(doc,f,$('titleLane')?.value);
 if(!playing&&MaskUI.active()?.matte.frames)inspect();
 if(!playing&&$('contourState'))VideoMatteUI.sync(MaskUI.active());
 updateTime();paint();syncParams();if(!playing&&$('graph'))graph()
}
$('jumpFrame').onfocus=()=>stop();
$('jumpFrame').onkeydown=e=>{
 if(e.key==='Escape'){e.stopPropagation();e.target.value=f;e.target.blur()}
 if(e.key==='Enter')e.target.blur()
};
$('jumpFrame').onchange=e=>{
 const n=e.target.valueAsNumber;
 if(Number.isInteger(n)&&n>=0&&n<span(doc)){
  const p=Tracks.find(doc,trackUI.selection);
  if(!p||!(Tracks.isOverlay(p.lane)||Tracks.isTitle(p.lane))||n<p.start||n>=p.start+p.d)trackUI.select(null);
  go(n)
 }
 else tell('请输入 0 到 '+(span(doc)-1)+' 之间的整数帧');
 e.target.value=f
};
let animFrame,auditionFrame=null,clockRate=1,clockStarted=false;
function stop(){
 const restore=playing&&(fastPlayback||sessionFor(doc,f));
 anchorPlayback=null;
 playing=false;clockStarted=false;cancelAnimationFrame(animFrame);Music.stop();icon('play','Play');canvasUI.refresh();
 auditionFrame=null;SubjectCurveUI.playState();RhythmUI.playState();
 if(restore)paint()
}
function play(scope,range){
 if(playing){stop();return}
 if(span(doc)-1===f&&!loop&&!scope&&!toolPanel.pending&&!range)go(0);
 const p=scope||toolPanel.pending?current():loop?picture():null;
 seqStart=range?range.start:p?p.start:0;seqEnd=range?range.end:p?p.start+p.c.d:span(doc);
 if(range)auditionFrame=f;
 if(scope||range)go(seqStart);
 playing=true;SubjectCurveUI.playState();RhythmUI.playState();canvasUI.refresh();icon('play','Pause');
 startClock()
}
function restartClock(){
 if(!playing)return;
 cancelAnimationFrame(animFrame);Music.stop();startClock()
}
function startClock(frameRequested=false){
 clockStarted=false;clockRate=RhythmUI.rate;
 function begin(){
  base=f;
  if(!Music.play(f,volume(),doc,pool,seqEnd,clockRate))tell('当前无法播放声音，请检查浏览器音频权限');
  ts=performance.now();clockStarted=true;animFrame=requestAnimationFrame(animate)
 }
 // Include upcoming titles even when playback starts before the first
 // one. Do not cold-start an unrelated asset or run beyond a loop range.
 const assets=new Set(),first=loop?seqStart:f;
 if(canPreviewPlayback())for(const p of Tracks.items(doc,false)){
  if(doc.hide[p.lane]||p.start>=seqEnd||p.start+p.d<=first)continue;
  const b=AnchorRender.binding(p);
  if(b&&pool[b.asset]?.codec==='avc')assets.add(b.asset)
 }
 anchorPlayback=assets.size?{assets}:null;
 const token=sessionFor(doc,f);
 if(token){
  Music.prepare();
  if(!frameRequested)paint();
  previewFrames.ready().then(()=>{if(playing&&anchorPlayback===token)begin()})
 }else begin()
}
// Audio arrives in blocks. Sampling it at a frame boundary can alternate
// one and three refreshes per picture on a 60 Hz display. Use refresh
// time between blocks, correct persistent drift over ~250 ms and reset
// on a discontinuity. No playback or export timestamps are changed.
function anchorClock(session,time,clock){
 const prev=session.tick;
 let display=clock;
 if(prev&&time>prev.time&&clock>=prev.clock&&clock-prev.clock<2){
  const dt=time-prev.time,predicted=prev.display+dt*FPS/1000;
  const error=clock-predicted;
  if(Math.abs(error)<.75){
   // Ignore less than 1/5 frame of clock noise. A fast display may see
   // the same audio block twice. Never extrapolate beyond 1/3 frame.
   const drift=error-clamp(error,-.2,.2);
   display=Math.min(clock+1/3,predicted+drift*Math.min(1,dt/250))
  }
 }
 session.tick={time,clock,display};
 return display
}
function playbackClock(t){
 const seconds=Music.elapsed()??Math.max(0,t-ts)/1000;
 return base+seconds*FPS*clockRate
}
function tapFrame(event){
 if(!playing||!clockStarted)return f;
 const now=performance.now(),lag=event?.timeStamp>0?Math.max(0,now-event.timeStamp):0;
 return clamp(Math.floor(playbackClock(now)-lag*FPS*clockRate/1000),base,seqEnd-1)
}
function animate(t){
 if(!playing)return;
 const clock=playbackClock(t);
 let dst=Math.floor(clock);
 // Allow half a frame for display. A short hiccup can be repaid over
 // successive refreshes, with at most 100 ms of extra audio lead. Never
 // rewind when a suspended AudioContext resumes. Catch up on long stalls.
 const token=sessionFor(doc,f);
 // In music mode the playhead and the tap must use the same half-open
 // frame interval. A half-frame display lead at 0.1× would be 167 ms.
 if(token&&mode!=='rhythm'&&clock<seqEnd){
  if(!fastPlayback||clock<=base)token.tick=null;
  const display=fastPlayback&&clock>base?anchorClock(token,t,clock):clock;
  dst=Math.max(f,Math.min(seqEnd-1,Math.floor(display+(fastPlayback ? .500001 : 0))));
  if(dst>f+1&&clock-(f+1)<=FPS*.1)dst=f+1
 }
 if(dst>=seqEnd){
  if(auditionFrame!==null){const back=auditionFrame;stop();go(back);return}
  if(loop&&anchorPlayback){Music.stop();go(seqStart);startClock(true);return}
  if(loop){ts=t;base=dst=seqStart;Music.play(dst,volume(),doc,pool,seqEnd,clockRate)}
  else{stop();go(seqEnd-1);return}
 }
 if(dst!==f)go(dst);animFrame=requestAnimationFrame(animate)
}
function dock(id){
 if(id==='agent'&&mode==='rhythm')chooseMode('edit');
 main.dataset.dock=id==='agent'?'right':id;
 const item=id==='main'&&mode==='rhythm'?'rhythm':id;
 all('#mob button').forEach(b=>b.classList.toggle('active',b.dataset.dock===item));
 if(id==='right' && panel==='tools' && $('toolSelect'))return;
 if(id==='agent'||id==='right'){panel=id==='agent'?'agent':'controls';inspect();buttons()}
}
function chooseMode(m){
 const rhythmChange=(m==='rhythm')!==(mode==='rhythm');
 if(rhythmChange){
  if(blocked())return;
  if(toolPanel.pending)return tell('请先应用工具或按 Esc 取消预览');
  if(auditionFrame!==null)stop();
  MaskUI.reset();canvasUI.show(false);$('inspector').scrollTop=0
 }
 mode=m;raw=false;draft=true;if(mode==='motion'||mode==='rhythm')panel='controls';
 buttons();if(panel!=='tools')inspect();
 if(proposal||rhythmChange)timeline();
 if(rhythmChange&&mode==='rhythm')LaneUI.reveal('rhythm');
 if(rhythmChange&&playing&&clockRate!==RhythmUI.rate)restartClock();
 paint();fit()
}
function selectClip(id){
 stop();trackUI.select(null);
 const part=doc.parts?.find(p=>p.id===id && p.lane==='fx');
 if(part)return go(Tracks.find(doc,part).start+Math.floor(part.d*.42));
 let a=0;for(let c of doc.clips){if(c.id===id){go(a+Math.floor(c.d*.42));break}a+=c.d}
}
function render(){
 $('gain').value=doc.master??54;
 const name=doc.practice===false?pool[doc.clips[0].asset].name:'夏夜漫游';
 document.querySelector('#projectMenu b').textContent=name;
 document.title='RIFT · '+name;
 buttons();library();fit();inspect();timeline();paint()}
function changeZoom(v){zoomUI.change(v)}
function markFrame(){
 if(blocked('a')||toolPanel.pending)return;
 const mark=Tracks.active(doc,'m',f);
 if(mark&&doc.flashes?.some(e=>e.markId===doc.marks[mark.id]?.uid)&&blocked('v','fx'))return;
 checkpoint();
 if(mark)Layers.removeMark(doc,mark.id);
 else if(Layers.modern(doc)){
  const uid=Layers.markerId(doc);
  doc.marks.push({uid,start:f,bind:null})
 }else doc.marks.push(f);
 trackUI.select(null);if($('subjectMark')||$('toolAnchor'))inspect();timeline();paint()
}
function split(){
 const ref=trackUI.selection;
 if(ref&&['m','a','fx'].includes(ref.lane))return tell('请选中画面、文字或音视频片段再分割');
 if(ref&&(Tracks.isMedia(ref.lane)||Tracks.isTitle(ref.lane))){
  const result=EditModel.splitPart(doc,ref,f);
  if(result.error)return tell(result.error);
  return mutate(()=>{doc=result.doc;trackUI.selection=result.item},ref.lane)
 }
 if(doc.clips.length>=120)return tell('已达到 120 个片段的上限');
 const {c,local}=picture();if(local<3||c.d-local<3)return tell('切点两边各需保留至少 3 帧');
 if(blocked('v'))return;
 const issue=Tracks.splitIssue(doc,c,local);if(issue)return tell(issue);
 const next=copy(doc);
 if(!cutClip(next,f,Tracks.nextId(doc)))return tell('请避开闪色内部的帧再分割');
 mutate(()=>{doc=next;trackUI.selection=null;keySelection=null},'v')
}
function remove(){
 if(mode==='rhythm')return $('rhythmDelete')?.click();
 if(MaskUI.remove())return;
 if(trackUI.selection)return trackUI.removeSelected();
 const {c,start}=picture(),result=Tracks.removeVideo(doc,c.id);
 if(result.error)return tell(result.error);
 mutate(()=>{doc=result.doc;f=start;keySelection=null},'v','a')
}
click('duplicate',LaneUI.duplicate);click('addLane',LaneUI.menu);Connections.bind();bindProjectUI();
all('#assetTabs button').forEach(el=>el.onclick=()=>{tab=el.dataset.tab;$('filter').value='';library();$('library').scrollTop=0});
all('#insTabs button').forEach(el=>el.onclick=()=>{
 if(mode==='rhythm'&&el.dataset.panel!=='controls')chooseMode('edit');
 if(el.dataset.panel==='layers')return LayerPanel.open();
 if(panel==='tools'&&el.dataset.panel===panel)return;
 panel=el.dataset.panel;
 if(panel==='tools'){stop();raw=false;paint()}
 $('inspector').scrollTop=0;buttons();inspect();fit()
});
all('#modes button').forEach(el=>el.onclick=()=>chooseMode(el.dataset.mode));
all('#mob button').forEach(el=>el.onclick=()=>{
 const id=el.dataset.dock;
 if(id==='rhythm'||id==='main'&&mode==='rhythm'){
  chooseMode(id==='rhythm'?'rhythm':'edit');dock('main');return
 }
 dock(id)
});
click('list',()=>{let lib=$('library');lib.dataset.view=lib.dataset.view==='list'?'grid':'list';icon('list',lib.dataset.view==='list'?'LayoutGrid':'List');library()});
click('search',()=>{let input=$('filter');input.hidden=!input.hidden;if(input.hidden){input.value='';library()}else input.focus()});
$('filter').oninput=library;
click('plus',()=>$('files').click());click('help',help);
click('undo',()=>historyStep(true));click('redo',()=>historyStep(false));
click('cursor',()=>{chooseMode('edit');dock('main')});click('split',split);click('cutDelete',remove);
click('snap',()=>{snap=!snap;buttons();tell(snap?'吸附到标记、片段边缘和节拍':'已关闭吸附')});
click('markers',()=>{bpm=!bpm;buttons();timeline()});click('mark',markFrame);
click('original',()=>{raw=!raw;buttons();paint()});click('safe',()=>{toggle('guides',$('guides').hidden);on($('safe'),!$('guides').hidden)});
click('expand',()=>{main.classList.toggle('focus');icon('expand',main.classList.contains('focus')?'Minimize2':'Maximize2');fit()});
click('play',()=>play(false));click('next',()=>{stop();go(f+1)});click('back',()=>{stop();go(f-1)});
click('addKey',()=>{if(mode==='rhythm')$('rhythmKey')?.click();else if($('scKey'))$('scKey').click();else key(prop)});
click('loop',()=>{stop();loop=!loop;buttons();tell(loop?'循环选段 · 按'+(mode==='rhythm'?'回车':'空格')+'播放':'循环已关闭')});
click('mute',()=>{if(!blocked('a')){checkpoint();doc.mute=!doc.mute;buttons();timeline()}});
bindAudioControls();
$('prompt').onsubmit=e=>{e.preventDefault();const q=$('ask').value.trim();$('ask').blur();
 if(main.classList.contains('focus'))$('expand').click();
 if(!q){panel='agent';buttons();inspect();dock('agent')}else propose(q)
};
document.onkeydown=e=>{
 if(RhythmUI.dragging){e.preventDefault();if(e.key==='Escape')RhythmUI.cancel();return}
 if(AnchorUI.dragging||AnchorUI.picking&&e.key==='Escape'){
  e.preventDefault();if(e.key==='Escape')AnchorUI.cancel();return
 }
 if(OrbitUI.dragging){e.preventDefault();if(e.key==='Escape')OrbitUI.cancel();return}
 if(LayerPanel.dragging){e.preventDefault();if(e.key==='Escape')LayerPanel.cancel();return}
 if(CurveUI.dragging){e.preventDefault();if(e.key==='Escape')CurveUI.cancel();return}
 if(SubjectCurveUI.dragging){e.preventDefault();if(e.key==='Escape')SubjectCurveUI.cancel();return}
 if(zoomUI.resizing){e.preventDefault();if(e.key==='Escape')zoomUI.cancel();return}
 if(Connections.dragging){e.preventDefault();if(e.key==='Escape')Connections.cancel();return}
 if(canvasUI.dragging){e.preventDefault();if(e.key==='Escape')canvasUI.cancel();return}
 if(trimUI.dragging){e.preventDefault();if(e.key==='Escape')trimUI.cancel();return}
 if(trackUI.dragging){e.preventDefault();if(e.key==='Escape')trackUI.cancel();return}
 if(toolPanel.dragging){
  e.preventDefault();
  if(e.key==='Escape')toolPanel.cancel();
  return
 }
 if(e.key==='Escape'){
  if(!$('shade').hidden){closeDlg();return}
  if(toolPanel.pending){toolPanel.discard();return}
  if(MaskUI.active()){MaskUI.close();return}
  if(mode==='rhythm'&&!main.classList.contains('focus')){chooseMode('edit');dock('main');return}
  if(trackUI.selection){trackUI.select(null);return}
  if(canvasUI.shown){canvasUI.show(false);return}
  if(main.classList.contains('focus'))$('expand').click();dock('main');return
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
  e.preventDefault();
  if(!$('shade').hidden||e.isComposing||e.repeat)return;
  if(e.target.matches('input[type="number"]'))e.target.blur();
  return exportDoc()
 }
 if(!$('shade').hidden||e.isComposing)return;
 if(e.target.isContentEditable)return;
 if(e.target.matches('input:not([type="checkbox"]),select,textarea') && !e.target.matches('.move-tool input[type=range],#presetList'))return;
 if(mode==='rhythm'&&RhythmUI.keydown(e))return;
 if(panel==='tools'&&toolPanel.keydown(e))return;
 if(e.target.matches('#presetList') && !e.ctrlKey && !e.metaKey)return;
 if(e.target.matches('.move-tool input[type=range]') && e.key.startsWith('Arrow'))return;
 if(e.target.matches('input[type="checkbox"]')&&e.key===' ')return;
 if(e.ctrlKey||e.metaKey){
  if(e.key.toLowerCase()==='d'){e.preventDefault();if(!e.repeat)LaneUI.duplicate();return}
  if(e.key.toLowerCase()==='z'){e.preventDefault();historyStep(!e.shiftKey)}return
 }
 if(!e.altKey&&['+','=','-','\\'].includes(e.key)){
  e.preventDefault();$(e.key==='-'?'smaller':e.key==='\\'?'fit':'bigger').click();return
 }
 const id=editorKeys[e.key.toLowerCase()];
 if(id){e.preventDefault();$(id).click()}
};
window.onresize=()=>{RhythmUI.cancel();CurveUI.cancel();SubjectCurveUI.cancel();Connections.cancel();canvasUI.cancel();trimUI.cancel();trackUI.cancel();toolPanel.cancel();fit();timeline();graph();SubjectCurveUI.sync()};
window.addEventListener('blur',trackUI.cancel);
window.addEventListener('resize',AnchorUI.cancel);
window.addEventListener('blur',toolPanel.cancel);
document.addEventListener('visibilitychange',()=>{if(document.hidden){RhythmUI.cancel();CurveUI.cancel();SubjectCurveUI.cancel();canvasUI.cancel();trimUI.cancel();trackUI.cancel();toolPanel.cancel();stop()}});
RhythmUI.init();
render();
