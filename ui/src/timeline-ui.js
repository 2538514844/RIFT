function motionLabel(c){
 const pts=c.keys[prop]||Object.values(c.keys)[0]||[];
 return '<i>fx</i>'+esc(c.fx)+pts.map(([t])=>'<em style="left:'+clamp(t/(c.d-1)*100,3,97)+'%"></em>').join('')
}
function stripHTML(c,w,total){
 const count=clamp(Math.round(w*c.d/total/76),1,24);
 const a=pool[c.asset],frames=a.kind==='video'?Array.from({length:count},(_,i)=>TimeMap.frame(c,Math.floor(c.d*i/count),a)):[];
 return '<div class="strip" data-frames="'+frames.join(',')+'" data-src="'+c.asset+'" data-start="'+(c.sourceIn||0)+'" data-duration="'+c.d+'">'+
  '<img draggable="false">'.repeat(count)+'</div>'
}
function timeline(){
 const total=span(doc),width=Math.max(1,$('viewport').clientWidth);
 zoomUI.sync(total,width);
 const w=width*zoom,pct=d=>d/total*100+'%',style=(s,d)=>'left:'+pct(s)+';width:max(2px,calc('+pct(d)+' - 2px))';
 let lanes='<div id="timecode" class="timecode"></div>';
 const layer=trackUI.layers(total,w,pct,style);
 for(const effect of Layers.resolve(doc,Tracks.starts(doc).map)){
  layer.fx+='<i class="flash-range" title="背景闪色 · '+effect.d+' 帧" style="left:'+pct(effect.start)+';width:'+pct(effect.d)+';background:'+effect.color+'"></i>'
 }
 let shape='<div class="ruler"><div id="tickList"></div>'+layer.m+'</div>';
 let s=0;
 for(let c of doc.clips){
   let html=' data-id="'+c.id+'" style="'+style(s,c.d)+'"',piece=html+'>';
   if(!c.fx&&!Object.keys(c.keys).length&&proposal?.id===c.id){
    layer.fx+='<div class="clip fx"'+piece+motionLabel(live(c))+'</div>'
   }
   layer.v+='<div class="clip vid" draggable="true"'+piece+stripHTML(c,w,total)+waveHTML(c,w*c.d/total)+'<span class="vlabel">'+esc(pool[c.asset].name)+'</span><div class="handles"></div></div>';s+=c.d
 }
 const rows=LaneUI.rows();
 if(mode==='rhythm'||doc.rhythm||doc.lock.rhythm||doc.hide.rhythm)
  rows.unshift(['rhythm',Tracks.labels.rhythm,'Music2','#68efcb']);
 const sizing={v:'minmax(40px,1.82fr)',fx:'minmax(29px,1.17fr)',t:'minmax(26px,1fr)'};
 $('arrange').style.setProperty('--rows','var(--ruler) '+rows.map(([lane])=>sizing[lane]||'minmax(32px,1.4fr)').join(' '));
 const minimum=40+rows.length*32;
 $('arrange').style.setProperty('--track-min',minimum+'px');
 const trackHeight=Math.min(232,minimum)+45+'px';
 if(main.style.getPropertyValue('--timeline-min')!==trackHeight){
  main.style.setProperty('--timeline-min',trackHeight);fit()
 }
 for(let [id,label,icon,color] of rows){
   let h=id==='a'?doc.mute:doc.hide[id];
   const link=LaneModel.kind(id)?' data-manage="'+id+'" title="管理轨道 · '+esc(label)+'"':'';
   const head=link?'button':'div';
   lanes+='<div class="lane"><'+head+' class="row lane-title"'+link+'><i style="color:'+color+'">'+ico(icon)+'</i><span>'+esc(label)+'</span></'+head+'>'+
    '<button data-hide="'+id+'" title="切换'+esc(label)+'">'+ico((id==='a'||Tracks.isAudio(id))?(h?'VolumeX':'Volume2'):(h?'EyeOff':'Eye'))+'</button>'+
    '<button class="'+(doc.lock[id]?'on':'')+'" data-lock="'+id+'" title="锁定'+esc(label)+'">'+ico(doc.lock[id]?'LockKeyhole':'LockKeyholeOpen')+'</button></div>';
   shape+='<div data-lane="'+id+'" class="tr '+(h?'off':'')+'">'+layer[id]+'</div>'
 }
 const grid=Tracks.grid(doc);
 set('tempo',grid?grid.bpm+' BPM':'手动节拍');
 if(grid&&bpm&&w*grid.step/total>5){
  for(let i=0;grid.start+i*grid.step<total;i++){
   const t=Math.round(grid.start+i*grid.step);
   if(t>0&&t<total)shape+='<i class="beat '+(i%4===0?'strong':'')+'" style="left:'+pct(t)+'"></i>'
  }
 }
 shape+='<div class="playhead" id="ph"><b></b></div>';
 html('lanes',lanes);html('tracks',shape);$('tracks').style.width=zoom*100+'%';
 thumbnails.mount();
 function toggleLane(key,n){
  mutate(()=>{
   if(n==='rhythm')doc.schema=Layers.version;
   if(key==='hide'&&n==='a')doc.mute=!doc.mute;
   else doc[key][n]=!doc[key][n]
  },...(key==='hide'?[n]:[]))
 }
 all('[data-hide]').forEach(b=>b.onclick=()=>toggleLane('hide',b.dataset.hide));
 all('[data-lock]').forEach(b=>b.onclick=()=>toggleLane('lock',b.dataset.lock));
 all('.tr').forEach(e=>e.onclick=ev=>{
  if(ev.target.closest('[data-part],.mask-pin,[data-tap]'))return;
  if(MaskUI.active())MaskUI.close();
  trackUI.select(null);stop();go(seekAt(ev,false));
 });
 all('.vid').forEach(el=>{
   let id=Number(el.dataset.id);
   el.ondragstart=e=>{
    if(trimUI.dragging||blocked('v')||toolPanel.pending){e.preventDefault();return}
    stop();drag={id};e.dataTransfer.setData('text/plain','clip'+id);
    all('[data-owner="'+id+'"]').forEach(part=>part.classList.add('related'))
   };
   el.ondragend=()=>{drag=null;trackUI.select(trackUI.selection)};
   el.ondragover=e=>{if(drag){e.preventDefault();el.classList.add('drop')}};
   el.ondragleave=()=>el.classList.remove('drop');
   el.ondrop=e=>{
     el.classList.remove('drop');if(!drag||drag.id===id)return;e.preventDefault();
     const result=drag.asset!=null?EditModel.replace(doc,id,drag.asset,pool):Tracks.reorder(doc,drag.id,id);
     if(result?.error){drag=null;return tell(result.error)}
     mutate(()=>{
      doc=result.doc;
      f=result.start??Tracks.starts(doc).map.get(id);trackUI.selection=null;keySelection=null
     },'v');drag=null
   }
 });
 for(const row of all('.tr').filter(el=>Tracks.isMedia(el.dataset.lane))){
  row.ondragover=e=>{if(drag?.asset!=null)e.preventDefault()};
  row.ondrop=e=>{if(drag?.asset==null)return;e.preventDefault();addLayer(drag.asset,row.dataset.lane,seekAt(e,true));drag=null}
 }
 for(let e of all('.ruler'))pointer(e,ev=>{
  const p=Tracks.find(doc,trackUI.selection),n=seekAt(ev,true);
  if(!p||!AnchorRender.binding(p)||n<p.start||n>=p.start+p.d)trackUI.select(null);
  stop();go(n)
 },ev=>go(seekAt(ev,true)));
 trackUI.mount();Connections.mount();LaneUI.mount();RhythmUI.lane();
 highlight();updateTime();zoomUI.ticks()
}
function filesFor(i){return pool[i].src}
function seekAt(e,magnetic){
 const r=$('tracks').getBoundingClientRect(),a=(e.clientX-r.left)/r.width*span(doc);
 return Math.floor(snap&&magnetic&&!e.altKey?EditModel.snapTo(doc,a,Math.min(5*span(doc)/r.width,10)):a)
}
function highlight(){
 Connections.refresh();
 all('.vid').forEach(el=>{
  const yes=+el.dataset.id===picture().c.id;
  el.classList.toggle('selected',yes);
  el.querySelector('.handles').innerHTML=yes?trimUI.handles:''
 })
}
