function motionLabel(c){
 const pts=c.keys[prop]||Object.values(c.keys)[0]||[];
 return '<i>fx</i>'+esc(c.fx)+pts.map(([t])=>'<em style="left:'+clamp(t/(c.d-1)*100,3,97)+'%"></em>').join('')
}
function stripHTML(c,w,total){
 const count=clamp(Math.round(w*c.d/total/76),1,24);
 return '<div class="strip" data-src="'+c.asset+'" data-start="'+(c.sourceIn||0)+'" data-duration="'+c.d+'">'+
  '<img draggable="false">'.repeat(count)+'</div>'
}
function timeline(){
 const total=span(doc),width=Math.max(1,$('viewport').clientWidth);
 const max=Math.max(4,Math.min(100,Math.ceil(total*6/width)));
 zoom=Math.min(zoom,max);
 $('zoom').max=max*100;$('zoom').value=zoom*100;rangePaint($('zoom'));
 const w=width*zoom,pct=d=>d/total*100+'%',style=(s,d)=>'left:'+pct(s)+';width:max(2px,calc('+pct(d)+' - 2px))';
 let lanes='<div id="timecode" class="timecode"></div>',lines='',period=15;
 while(w/total*period<72)period*=2;
 for(let j=0;j<total;j+=period/4){
  lines+='<i class="tick '+(j%period===0?'big':'')+'" style="left:'+pct(j)+'">'+(j%period===0?'<span style="'+(!j?'transform:none;left:7px':'')+'">'+tc(j).slice(3,8)+(period===15&&j%30?'.5':'')+'</span>':'')+'</i>'
 }
 const layer=trackUI.layers(total,w,pct,style);
 for(const effect of Layers.resolve(doc,Tracks.starts(doc).map)){
  layer.fx+='<i class="flash-range" title="背景闪色 · '+effect.d+' 帧" style="left:'+pct(effect.start)+';width:'+pct(effect.d)+';background:'+effect.color+'"></i>'
 }
 let shape='<div class="ruler">'+lines+layer.m+'</div>';
 let s=0;
 for(let c of doc.clips){
   let html=' data-id="'+c.id+'" style="'+style(s,c.d)+'"',piece=html+'>';
   if(!c.fx&&!Object.keys(c.keys).length&&proposal?.id===c.id){
    layer.fx+='<div class="clip fx"'+piece+motionLabel(live(c))+'</div>'
   }
   layer.v+='<div class="clip vid" draggable="true"'+piece+stripHTML(c,w,total)+waveHTML(c,w*c.d/total)+'<span class="vlabel">'+esc(pool[c.asset].name)+'</span><div class="handles"></div></div>';s+=c.d
 }
 const rows=[['t','文字','Type','#c3abf2'],['fx','运镜','Spline','#a5b9ff'],['v','画面','Film','#d7dce6'],['a','音乐','AudioLines','#68dfbf']];
 if(Layers.modern(doc)&&(doc.practice===false||pool.length>8||doc.parts?.some(p=>Tracks.isMedia(p.lane)))){
  rows.splice(2,0,['ov','叠画','Layers3','#ffc281']);
  if(doc.practice===false)rows.pop();
  if(doc.practice===false||pool.some(a=>a.audio))rows.push(['a1','音乐 1','Music2','#68dfbf']);
  if(doc.parts?.some(p=>Tracks.isAudio(p.lane)))rows.push(['a2','音乐 2','Music2','#68dfbf'])
 }
 const sizing={v:'minmax(40px,1.82fr)',fx:'minmax(29px,1.17fr)',t:'minmax(26px,1fr)'};
 $('arrange').style.setProperty('--rows','var(--ruler) '+rows.map(([lane])=>sizing[lane]||'minmax(32px,1.4fr)').join(' '));
 const minimum=40+rows.length*32;
 $('arrange').style.setProperty('--track-min',minimum+'px');
 const trackHeight=minimum+45+'px';
 if(main.style.getPropertyValue('--timeline-min')!==trackHeight){
  main.style.setProperty('--timeline-min',trackHeight);fit()
 }
 for(let [id,label,icon,color] of rows){
   let h=id==='a'?doc.mute:doc.hide[id];
   lanes+='<div class="lane"><div class="row"><i style="color:'+color+'">'+ico(icon)+'</i><span>'+label+'</span></div><button data-hide="'+id+'" title="切换'+label+'">'+ico((id==='a'||Tracks.isAudio(id))?(h?'VolumeX':'Volume2'):(h?'EyeOff':'Eye'))+'</button><button class="'+(doc.lock[id]?'on':'')+'" data-lock="'+id+'" title="锁定'+label+'">'+ico(doc.lock[id]?'LockKeyhole':'LockKeyholeOpen')+'</button></div>';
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
 all('[data-hide]').forEach(b=>b.onclick=()=>{let n=b.dataset.hide;mutate(()=>{if(n==='a')doc.mute=!doc.mute;else doc.hide[n]=!doc.hide[n]},n)});
 all('[data-lock]').forEach(b=>b.onclick=()=>{let n=b.dataset.lock;mutate(()=>doc.lock[n]=!doc.lock[n])});
 all('.tr').forEach(e=>e.onclick=ev=>{
  if(ev.target.closest('[data-part],.mask-pin'))return;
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
 for(const row of all('[data-lane="ov"],[data-lane="a1"],[data-lane="a2"]')){
  row.ondragover=e=>{if(drag?.asset!=null)e.preventDefault()};
  row.ondrop=e=>{if(drag?.asset==null)return;e.preventDefault();addLayer(drag.asset,row.dataset.lane,seekAt(e,true));drag=null}
 }
 for(let e of all('.ruler'))pointer(e,ev=>{trackUI.select(null);stop();go(seekAt(ev,true))},ev=>go(seekAt(ev,true)));
 trackUI.mount();Connections.mount();
 highlight();updateTime()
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
