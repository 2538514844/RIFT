// Corrections are a non-destructive draft. Only the preview has a private
// playhead. Commit all edited layers and source frames as one history step.
const AnchorFixUI=(()=>{
 const A=Anchor25,S=A.spatial,C=S.correction,R=AnchorRender;
 let session;
 function stop(){
  const old=session;session=null;
  if(old)old.dispose()
 }
 const button=(id,text,tip='')=>'<button class="subbtn" id="af'+id+'" title="'+tip+'">'+text+'</button>';
 function controls(s,peers,reason){
  const field=(key,label,lo,hi,unit)=>'<label>'+label+'<span><input type="number" id="af-'+key+
   '" min="'+lo+'" max="'+hi+'" step="'+(key==='radius'?1:'any')+'" required>'+unit+'</span></label>';
  return '<section id="fixDesk"><div class="fixMain"><div class="spStage">'+
   '<canvas tabindex="0" aria-label="拖动修正位置，方向键微调" id="afCanvas" width="1920" height="1080"></canvas></div>'+
   '<div class="fixLine"><strong id="afFrame"></strong><span id="afStatus" role="status"></span>'+
   button('Guides','辅助线')+button('Compare','看修正前','仅对比当前范围，其他修正保持不变')+
   button('Fit','全图','恢复画面显示比例')+'</div>'+
   '<div class="fixRail"><div id="afMarks"></div><input id="afSeek" type="range" min="0" step="1" aria-label="工程帧"></div>'+
   '<div class="fixLine">'+button('Prev','上一帧','逗号')+button('Next','下一帧','句号')+
   '<span id="afCount"></span>'+button('Back','上个修正')+button('Forward','下个修正')+'</div></div>'+
   '<aside><div class="fixScope">'+button('Local','仅此图层')+
   (peers.length?button('Lens','同机位 · '+peers.length+' 层','同原片、同相机且时间重叠的固定悬空图层'):'')+
   '</div><div id="afScope"></div><div class="fixFields">'+
   field('dx','水平',-4*s.width,4*s.width,'px')+field('dy','垂直',-4*s.height,4*s.height,'px')+
   field('scale','缩放',1,10000,'%')+field('roll','旋转',-360,360,'°')+'</div>'+
   '<div class="fixFields" id="afOptics" hidden>'+field('pitch','俯仰',-360,360,'°')+field('yaw','偏航',-360,360,'°')+'</div>'+
   '<div class="fixRadius">'+field('radius','前后各过渡',0,2*s.fps,'源帧')+
   '<div id="afRange"></div></div><div class="fixLine">'+button('Key','添加修正')+button('Zero','归零','写入零偏移，可作为过渡的复位点')+
   button('Delete','删除此帧')+'</div><div class="fixLine">'+button('Clear','清空当前范围','清空所选修正轨的全部源帧，应用后可撤销')+
   '<span id="afState"></span></div><div id="afInfo" role="status">'+reason+'</div></aside>'+
   '<footer class="fixLine"><span>拖动画面移位 · 方向键 1 px，Shift 10 px · 滚轮放大，右键平移</span>'+
   button('Cancel','取消')+'<button class="accent" id="afApply" disabled>应用修正</button></footer></section>'
 }
 const equal=(a,b)=>a===b||!!a&&!!b&&a.keys.length===b.keys.length&&
  a.keys.every((k,i)=>Object.keys(k).every(name=>k[name]===b.keys[i][name]));
 // A saved project may hold separate copies of one camera. Never match by
 // resolution, frame count or reference frame alone.
 function group(project,p,b,clip){
  if(b.mode!=='pin'||!b.air.card)return [];
  const cam=JSON.stringify(b.air.camera);
  return Tracks.items(project,false).filter(q=>{
   const other=R.binding(q);
   return other?.v===3&&other.mode==='pin'&&other.air.card&&other.asset===b.asset&&
    Tracks.overlaps(p,q)&&Tracks.overlaps(clip,q)&&JSON.stringify(other.air.camera)===cam
  })
 }
 function open(p,editable){
  if(session||!$('shade').hidden||!editable(p))return;
  const owner=doc,assets=pool,when=f,{c,start}=picture(),asset=assets[c.asset],file=asset.file;
  const b=R.binding(p),s=A.active(b).source,wall=b.mode==='plane',params=S.parameter(b);
  const frames=[];
  if(c.asset===b.asset&&!owner.hide.v){
   for(let t=Math.max(p.start,start);t<Math.min(p.start+p.d,start+c.d);t++){
    const n=TimeMap.frame(c,t-start,asset);
    if(n>=s.start&&n<s.end)frames.push({t,n})
   }
  }
  let at=frames.findIndex(x=>x.t===when);
  if(at<0)return tell('请显示主视频，并停在当前图层与锚点轨迹重叠的帧');
  const clip={start,d:c.d},peers=group(owner,p,b,clip);
  const locked=q=>owner.lock[q.lane]||owner.hide[q.lane];
  const reason=peers.some(locked)?'同机位含锁定或隐藏的图层，暂不能一起修正。':
   peers.some(q=>!equal(R.binding(q).air.lensFix,params.lensFix))?'同机位图层已有不同镜头修正，已保留各层设置。':'';
  const selected=[p],base=[params.fix,params.lensFix],tracks=base.slice(),radii=[0,0];
  const targets=peers.length?peers:selected;
  const entries=targets.map(q=>{
   const rect=R.bounds(g,q,assets);
   return {q,original:R.binding(q),aspect:rect.w/rect.h}
  });
  const title=p.source.title||assets[p.source.asset]?.name||'图层';
  const timing=()=>JSON.stringify([c.asset,c.sourceIn,c.time,c.d]);
  const before=timing();
  dialog('手动修正 · '+(wall?'贴墙':'悬空'),controls(s,peers,reason));
  const view=$('afCanvas'),ctx=view.getContext('2d',{alpha:false}),seek=$('afSeek');
  const buffer=new OffscreenCanvas(1920,1080).getContext('2d',{alpha:false});
  const reader=createFrameReader(false);
  let lens=0,compare=false,guides=true,zoom=1,x=0,y=0,drag;
  let reading=false,decoded,ready=false,raf=0,error='',shown=[],prev=-1,next=-1;
  const job=session={dispose(){
   cancelAnimationFrame(raf);document.removeEventListener('keydown',keydown,true);
   if(!reading)reader.close().catch(()=>{});
   if(view===$('afCanvas'))$('dialog').replaceChildren()
  }};
  const active=()=>session===job&&view===$('afCanvas')&&!$('shade').hidden;
  const field=k=>$('af-'+k);
  const changed=i=>!equal(base[i],tracks[i]);
  const value=(i=lens)=>C.at(tracks[i],frames[at].n,wall?b.base.tracks.breaks:null);
  const keyed=()=>value()?.frame===frames[at].n;
  const validInput=()=>[...C.names(lens),'radius'].every(k=>field(k).validity.valid);
  const round=n=>Number(n.toFixed(4));
  const pending=new Set();
  function refresh(skip){
   pending.clear();
   const {n,t}=frames[at],v=value(),key=keyed();
   for(const k of C.names(lens))if(k!==skip)field(k).value=round((v||C.zero(lens))[k]);
   if(skip!=='radius')field('radius').value=key?v.radius:radii[lens];
   set('afFrame','工程帧 '+t+'  ·  源帧 '+n);
   seek.value=at;rangePaint(seek);
   $('afPrev').disabled=at===0;$('afNext').disabled=at===frames.length-1;
   $('afClear').disabled=!tracks[lens];
   const marks=new Set(tracks[lens]?.keys.map(k=>k.frame)),points=[];
   prev=next=-1;
   for(let i=0;i<frames.length;i++){
    if(!marks.has(frames[i].n))continue;
    if(i<at&&frames[i].n!==n)prev=i;
    if(i>at&&frames[i].n!==n&&next<0)next=i;
    if(!i||frames[i-1].n!==frames[i].n)points.push(i)
   }
   $('afBack').disabled=prev<0;$('afForward').disabled=next<0;
   html('afMarks',points.map(i=>'<i style="left:'+i*100/Math.max(1,frames.length-1)+'%"></i>').join(''));
   set('afCount',marks.size+' 处修正');
   set('afState',key?'◆ 已设修正':v?'过渡中':'未修正');
   set('afClear',lens?'清空镜头修正':'清空单层修正');
   set('afLocal','仅此图层'+(tracks[0]?' ◆':''));
   if($('afLens'))set('afLens','同机位 · '+peers.length+' 层'+(tracks[1]?' ◆':''));
   set('afScope',lens?'镜头修正 · '+peers.map(q=>q.source.title||q.lane).join('、'):'单层修正 · '+title);
   $('afScope').title=$('afScope').textContent;
   on($('afLocal'),!lens);if($('afLens'))on($('afLens'),lens);
   toggle('afOptics',lens);status()
  }
  function status(){
   const valid=validInput(),radius=field('radius').valueAsNumber;
   set('afRange',!field('radius').validity.valid?'请输入 0 – '+2*s.fps+' 的整数':
    radius?'前后各 '+Number((radius/s.fps).toFixed(3))+' 秒，遇跟踪切断停止':'只改此源帧，重复使用它的帧同步变化');
   const edits=[changed(0)&&'单层',changed(1)&&'同机位 '+peers.length+' 层'].filter(Boolean);
   const hint=value(1-lens)?'本帧另有'+(lens?'单层':'同机位')+'修正。切换上方范围可查看和修改。':
    '拖动或输入自动加修正。切换帧保留草稿，应用后可一次撤销。';
   set('afInfo',error||(!valid?'请检查标红的数值。':edits.length?'待应用 · '+edits.join(' + '):reason||hint));
   $('afInfo').classList.toggle('warn',!!error||!valid||!!reason&&!edits.length);
   $('afApply').disabled=!!error||!valid||!ready||!edits.length||!!drag||!!raf;
   view.classList.toggle('loading',!ready);
   for(const k of [...C.names(lens),'radius'])field(k).disabled=!decoded;
   $('afKey').disabled=!decoded||!valid||keyed();
   $('afZero').disabled=!decoded||!field('radius').validity.valid;
   $('afDelete').disabled=!decoded||!keyed();
   set('afStatus',error?'预览失败':!ready?'正在读取…':compare?'修正前':keyed()?'◆ 修正帧':value()?'过渡中':'');
   on($('afCompare'),compare);on($('afGuides'),guides);
   set('afCompare',compare?'看修正后':'看修正前')
  }
  function draft(bypass=false){
   const updates=new Map(),poses=[];
   for(const {q,original,aspect} of entries){
    const own=q.source===p.source;
    let v=S.parameter(original);
    if(own&&(changed(0)||bypass&&!lens))v=C.replace(v,'fix',bypass&&!lens?undefined:tracks[0]);
    if(peers.length&&(changed(1)||bypass&&lens))v=C.replace(v,'lensFix',bypass&&lens?undefined:tracks[1]);
    const binding=v===S.parameter(original)?original:{...original,[wall?'wall':'air']:v};
    if(binding!==original)updates.set(q.source,{...q.source,anchor25:binding});
    if(own||lens)poses.push({q,binding,aspect,own})
   }
   const project={...owner};
   if(updates.size)for(const key of ['clips','parts'])if(owner[key])project[key]=owner[key].map(src=>updates.get(src)||src);
   return {project,poses,updates}
  }
  function display(){
   if(!ready)return;
   ctx.setTransform(1,0,0,1,0,0);
   ctx.drawImage(buffer.canvas,x,y,1920*zoom,1080*zoom);
   if(!guides)return;
   const {t}=frames[at],box=mainBox(owner,t,assets);
   for(const {q,binding,aspect,own} of shown){
    if(t<q.start||t>=q.start+q.d)continue;
    const pose=R.current(owner,t,assets,binding,aspect);
    if(!pose)continue;
    ctx.beginPath();
    for(const [i,pt] of pose.corners.entries()){
     const a=R.toScene(box,s,pt),u=(a.x+960)*zoom+x,v=(a.y+540)*zoom+y;
     if(i)ctx.lineTo(u,v);else ctx.moveTo(u,v)
    }
    ctx.closePath();
    ctx.lineWidth=4;ctx.strokeStyle='#0a111caa';ctx.stroke();
    ctx.lineWidth=2;ctx.strokeStyle=own?'#64ffd1':'#ffe796';ctx.stroke()
   }
  }
  function render(){
   cancelAnimationFrame(raf);raf=0;
   if(!active()||!decoded)return;
   try{
    const {project,poses}=draft(compare);
    drawFrame(buffer,project,frames[at].t,assets,null,false,decoded,!!drag&&!drag.pan);
    shown=poses;ready=true;error='';display();
    view.dataset.frame=frames[at].t;view.dataset.source=frames[at].n
   }catch(e){error=e.message;ready=false}
   status()
  }
  function queue(){
   cancelAnimationFrame(raf);raf=requestAnimationFrame(render);
   $('afApply').disabled=true
  }
  async function seekTo(i){
   if(drag||i<0||i>=frames.length)return;
   at=i;ready=false;decoded=null;error='';
   delete view.dataset.frame;delete view.dataset.source;
   refresh();
   if(reading)return;
   reading=true;
   try{
    while(active()){
     const current=at;
     const data=await reader.read(videoSources(owner,frames[current].t,assets));
     if(!active())return;
     if(current!==at)continue;
     decoded=data;render();break
    }
   }catch(e){
    if(active()){error=e.message;status()}
   }finally{
    reading=false;
    if(!active())reader.close().catch(()=>{})
   }
  }
  function update(next,skip){
   tracks[lens]=next;compare=false;refresh(skip);queue()
  }
  function write(changes,skip){
   const v=value()||C.zero(lens),key={radius:field('radius').valueAsNumber};
   for(const k of C.names(lens))key[k]=changes[k]??v[k];
   const track=C.put(tracks[lens],frames[at].n,key);
   if(C.valid(track,s,lens))update(track,skip)
  }
  for(const k of [...C.names(true),'radius']){
   field(k).oninput=()=>{
    pending.add(k);
    if(!validInput()){status();return}
    if(pending.delete('radius'))radii[lens]=field('radius').valueAsNumber;
    if(!pending.size&&!keyed()){status();return}
    // Keep all fields edited while another input was incomplete. Untouched
    // values still come from the unrounded key, never from the display.
    const changes={};
    for(const name of pending)changes[name]=field(name).valueAsNumber;
    write(changes,k)
   }
  }
  function scope(i){
   if(drag||i===lens||i&&reason)return;
   lens=i;compare=false;refresh();queue()
  }
  click('afLocal',()=>scope(0));
  if($('afLens')){$('afLens').disabled=!!reason;click('afLens',()=>scope(1))}
  click('afCancel',closeDlg);
  click('afDelete',()=>update(C.put(tracks[lens],frames[at].n,null)));
  click('afClear',()=>update(undefined));
  click('afKey',()=>write({}));
  click('afZero',()=>write(C.zero(lens)));
  click('afCompare',()=>{compare=!compare;status();queue()});
  click('afGuides',()=>{guides=!guides;status();display()});
  click('afFit',()=>{zoom=1;x=y=0;display()});
  click('afBack',()=>seekTo(prev));click('afForward',()=>seekTo(next));
  click('afPrev',()=>seekTo(at-1));click('afNext',()=>seekTo(at+1));
  seek.max=Math.max(1,frames.length-1);seek.disabled=frames.length===1;
  seek.oninput=()=>seekTo(seek.valueAsNumber);
  function screen(e){
   const rect=view.getBoundingClientRect();
   return [(e.clientX-rect.left)*1920/rect.width,(e.clientY-rect.top)*1080/rect.height]
  }
  function native([u,v]){
   return R.fromScene(mainBox(owner,frames[at].t,assets),s,(u-x)/zoom-960,(v-y)/zoom-540)
  }
  function pan(u,v){
   x=clamp(u,1920*(1-zoom),0);y=clamp(v,1080*(1-zoom),0);display()
  }
  view.oncontextmenu=e=>e.preventDefault();
  view.onwheel=e=>{
   e.preventDefault();if(drag)return;
   const [u,v]=screen(e),old=zoom;
   zoom=clamp(zoom*(e.deltaY>0?.8:1.25),1,16);
   pan(u-(u-x)*zoom/old,v-(v-y)*zoom/old)
  };
  function nudge(v,dx,dy){
   write({dx:clamp(round(v.dx+dx),-4*s.width,4*s.width),dy:clamp(round(v.dy+dy),-4*s.height,4*s.height)})
  }
  view.onpointerdown=e=>{
   if(!ready||drag||!validInput()||e.button!==0&&e.button!==2)return;
   e.preventDefault();view.focus();view.setPointerCapture(e.pointerId);
   const pos=screen(e);
   drag={id:e.pointerId,pos,pt:native(pos),x,y,pan:e.button===2,start:value()||C.zero(lens),track:tracks[lens]};
   status()
  };
  view.onpointermove=e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const pos=screen(e),[a,b]=drag.pos;
   if(drag.pan)return pan(drag.x+pos[0]-a,drag.y+pos[1]-b);
   const pt=native(pos);
   if(Math.hypot(pos[0]-a,pos[1]-b)<.1)return update(drag.track);
   nudge(drag.start,pt[0]-drag.pt[0],pt[1]-drag.pt[1])
  };
  view.onpointerup=view.onpointercancel=view.onlostpointercapture=e=>{
   if(drag?.id!==e.pointerId)return;
   if(e.type==='pointerup')view.onpointermove(e);
   else if(!drag.pan)update(drag.track);
   drag=null;render()
  };
  function keydown(e){
   if(!active()||!ready||drag||e.ctrlKey||e.metaKey||e.altKey||e.target.tagName==='INPUT')return;
   const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(d&&validInput()){
    const k=e.shiftKey?10:1;
    nudge(value()||C.zero(lens),d[0]*k,d[1]*k)
   }else if(e.key===','||e.key==='.')seekTo(at+(e.key===','?-1:1));
   else return;
   e.preventDefault();e.stopPropagation()
  }
  document.addEventListener('keydown',keydown,true);
  click('afApply',()=>{
   if(!active()||$('afApply').disabled)return;
   const all=changed(1),touched=all?peers:selected,lanes=[...new Set(touched.map(q=>q.lane))];
   const same=(q,r)=>r&&q.source===r.source&&q.lane===r.lane&&q.start===r.start&&q.d===r.d;
   const now=all&&group(owner,p,b,clip);
   if(owner!==doc||assets!==pool||when!==f||picture().c!==c||asset!==assets[c.asset]||asset.file!==file||
      timing()!==before||owner.hide.v||!editable(p)||blocked(...lanes)||touched.some(locked)||
      all&&(reason||now.length!==peers.length||peers.some((q,i)=>!same(q,now[i])))||
      entries.some(({q,original})=>(all||q.source===p.source)&&R.binding(q)!==original)){
    closeDlg();return tell('选区、素材或轨道状态已变化，未写入修正')
   }
   const {project,updates}=draft();
   if(!updates.size||[...updates.values()].some(src=>!A.valid(src.anchor25,asset))){
    error='修正数据无效，已保留原工程';status();return
   }
   closeDlg();mutate(()=>{doc=project;raw=false},...lanes)
  });
  seekTo(at)
 }
 return {open,stop}
})();
