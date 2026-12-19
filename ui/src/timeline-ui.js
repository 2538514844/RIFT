function motionLabel(c){
 const pts=c.keys[prop]||Object.values(c.keys)[0]||[];
 return '<i>fx</i>'+esc(c.fx)+pts.map(([t])=>'<em style="left:'+clamp(t/(c.d-1)*100,3,97)+'%"></em>').join('')
}
function timeline(){
 const total=span(doc),w=$('viewport').clientWidth*zoom,pct=d=>d/total*100+'%',style=(s,d)=>'left:'+pct(s)+';width:calc('+pct(d)+' - 2px)';
 let lanes='<div id="timecode" class="timecode"></div>',lines='',period=15;
 while(w/total*period<72)period*=2;
 for(let j=0;j<total;j+=period/4){
  lines+='<i class="tick '+(j%period===0?'big':'')+'" style="left:'+pct(j)+'">'+(j%period===0?'<span style="'+(!j?'transform:none;left:7px':'')+'">'+tc(j).slice(3,8)+(period===15&&j%30?'.5':'')+'</span>':'')+'</i>'
 }
 const layer=trackUI.layers(total,w,pct,style);
 let shape='<div class="ruler">'+lines+layer.m+'</div>';
 let s=0;
 for(let c of doc.clips){
   let html=' data-id="'+c.id+'" style="'+style(s,c.d)+'"',piece=html+'>';
   if(!c.fx&&!Object.keys(c.keys).length&&proposal?.id===c.id){
    layer.fx+='<div class="clip fx"'+piece+motionLabel(live(c))+'</div>'
   }
   const count=clamp(Math.round(w*c.d/total/76),1,16);
   layer.v+='<div class="clip vid" draggable="true"'+piece+'<div class="strip" data-src="'+c.asset+'" data-start="'+(c.sourceIn||0)+'" data-duration="'+c.d+'">'+'<img draggable="false">'.repeat(count)+'</div><span class="vlabel">'+esc(pool[c.asset].name)+'</span><div class="handles"></div></div>';s+=c.d
 }
 for(let [id,label,icon,color] of [['t','文字','Type','#c3abf2'],['fx','运镜','Spline','#a5b9ff'],['v','画面','Film','#d7dce6'],['a','音乐','AudioLines','#68dfbf']]){
   let h=id==='a'?doc.mute:doc.hide[id];
   lanes+='<div class="lane"><div class="row"><i style="color:'+color+'">'+ico(icon)+'</i><span>'+label+'</span></div><button data-hide="'+id+'" title="切换'+label+'">'+ico(id==='a'?(h?'VolumeX':'Volume2'):(h?'EyeOff':'Eye'))+'</button><button class="'+(doc.lock[id]?'on':'')+'" data-lock="'+id+'" title="锁定'+label+'">'+ico(doc.lock[id]?'LockKeyhole':'LockKeyholeOpen')+'</button></div>';
   shape+='<div data-lane="'+id+'" class="tr '+(h?'off':'')+'">'+layer[id]+'</div>'
 }
 const audio=Tracks.audioStart(doc);
 if(bpm&&w*BEAT/total>5)for(let t=audio;t<total;t+=BEAT)if(t>0)shape+='<i class="beat '+((t-audio)%60===0?'strong':'')+'" style="left:'+pct(t)+'"></i>';
 shape+='<div class="playhead" id="ph"><b></b></div>';
 html('lanes',lanes);html('tracks',shape);$('tracks').style.width=zoom*100+'%';
 thumbnails.mount();
 all('[data-hide]').forEach(b=>b.onclick=()=>{let n=b.dataset.hide;mutate(()=>{if(n==='a')doc.mute=!doc.mute;else doc.hide[n]=!doc.hide[n]},n)});
 all('[data-lock]').forEach(b=>b.onclick=()=>{let n=b.dataset.lock;mutate(()=>doc.lock[n]=!doc.lock[n])});
 all('.tr').forEach(e=>e.onclick=ev=>{
  if(ev.target.closest('[data-part]'))return;
  trackUI.select(null);stop();go(seekAt(ev,false));
 });
 all('.vid').forEach(el=>{
   let id=Number(el.dataset.id);
   el.ondragstart=e=>{
    if(blocked('v')||toolPanel.pending){e.preventDefault();return}
    stop();drag={id};e.dataTransfer.setData('text/plain','clip'+id);
    all('[data-owner="'+id+'"]').forEach(part=>part.classList.add('related'))
   };
   el.ondragend=()=>{drag=null;trackUI.select(trackUI.selection)};
   el.ondragover=e=>{if(drag){e.preventDefault();el.classList.add('drop')}};
   el.ondragleave=()=>el.classList.remove('drop');
   el.ondrop=e=>{
     el.classList.remove('drop');if(!drag||drag.id===id)return;e.preventDefault();
     const result=drag.asset!=null?null:Tracks.reorder(doc,drag.id,id);
     if(result?.error){drag=null;return tell(result.error)}
     mutate(()=>{
      if(result)doc=result.doc;
      else {
       const c=doc.clips.find(c=>c.id===id);
       c.asset=drag.asset;
       delete c.sourceIn
      }
      f=result?result.start:Tracks.starts(doc).map.get(id);trackUI.selection=null;keySelection=null
     },'v');drag=null
   }
 });
 for(let e of all('.ruler'))pointer(e,ev=>{trackUI.select(null);stop();go(seekAt(ev,true))},ev=>go(seekAt(ev,true)));
 trackUI.mount();
 highlight();updateTime()
}
function filesFor(i){return pool[i].src}
function seekAt(e,magnetic){
 const r=$('tracks').getBoundingClientRect(),a=(e.clientX-r.left)/r.width*span(doc),audio=Tracks.audioStart(doc),near=audio+Math.round((a-audio)/BEAT)*BEAT;
 return snap&&magnetic&&near>=audio&&Math.abs(a-near)*r.width/span(doc)<5?near:Math.floor(a)
}
function highlight(){
 all('.vid').forEach(el=>{
  const yes=+el.dataset.id===picture().c.id;
  el.classList.toggle('selected',yes);
  el.querySelector('.handles').innerHTML=yes?'<i class="grip in"></i><i class="grip out"></i>':''
 })
}
