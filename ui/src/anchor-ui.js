const AnchorUI=(()=>{
 const A=Anchor25,R=AnchorRender,S=A.spatial;
 let armed=null,drag=null,job=null;
 const placing=new WeakSet(),pendingMode=new WeakMap();
 // Transient editing scope follows an undo snapshot but is never serialized.
 function snapshot(project,clone){
  for(const list of ['clips','parts'])project[list]?.forEach((c,i)=>{
   if(placing.has(c.anchor25))placing.add(clone[list][i].anchor25);
   if(pendingMode.has(c))pendingMode.set(clone[list][i],pendingMode.get(c))
  });
  return clone
 }
 const selected=()=>Tracks.find(doc,trackUI.selection);
 const same=(p,q)=>!!p&&!!q&&p.id===q.id&&p.lane===q.lane&&p.source===q.source&&p.start===q.start&&p.d===q.d;
 const editable=p=>same(p,selected())&&!toolPanel.pending&&!doc.hide[p.lane]&&!blocked(p.lane);
 const aspectOf=p=>{const r=R.bounds(g,p,pool);return r.w/r.h};
 const current=(p,b=p.source.anchor25)=>b&&f>=p.start&&f<p.start+p.d&&R.current(doc,f,pool,b,b.v===3?aspectOf(p):undefined);
 const btn=(id,title)=>'<button class="subbtn" id="'+id+'">'+title+'</button>';
 function reusable(p,mode='pin'){
  // A card can be edge-on or behind the camera. Its solve is still usable.
  const {c,local}=picture(),asset=pool[c.asset];
  if(asset?.kind!=='video')return;
  const n=TimeMap.frame(c,local,asset);
  let fallback;
  for(const q of Tracks.items(doc,false)){
   const b=R.binding(q);
   if(!b||q.source===p.source||b.asset!==c.asset||f<q.start||f>=q.start+q.d)continue;
   const {source}=A.active(b);
   if(n<source.start||n>=source.end)continue;
   if(b.v===3&&(mode==='pin'?b.air:b.wall))return b;
   if(!fallback&&R.current(doc,f,pool,b))fallback=b
  }
  return fallback
 }
 function block(p){
  const video=pool[picture().c.asset]?.kind==='video';
  const shortcut=video&&(p.lane==='v'||Tracks.isOverlay(p.lane)&&p.source.mask?.track?.v===3&&!p.source.anchor25)?
   '<div class="anchor-shortcut">'+btn('anchorAdd','＋ 空间字')+'<span>2.5D · 跟随背景</span></div>':'';
  if(p.lane==='v'||p.source.adjustment)return shortcut;
  const b=p.source.anchor25;
  if(!b&&(!video||p.source.typography?.layout==='orbit'))return shortcut;
  const title=Tracks.isTitle(p.lane),reuse=!b&&reusable(p),sp=b?.v===3;
  return shortcut+'<details class="block fx-block" id="anchorBlock" '+(b||title?'open':'')+'>'+
   '<summary>2.5D 锚点 <span>'+(sp?b.mode==='plane'?'标定平面':'相机投影':b?A.active(b).engine==='lk'?'光流':'CoTracker3':'')+'</span></summary>'+
   '<div class="row anchor-modes">'+btn('anchorPin','悬空')+btn('anchorPlane','贴墙')+'</div>'+
   (title?'<div class="row anchor-copy"><input id="anchorText" aria-label="空间文字" maxlength="80" value="'+esc(p.source.title)+'">'+
    btn('anchorGlow','发光')+'</div>':'')+
   '<p class="fx-help" id="anchorState"></p>'+
   '<div class="row sp-tools">'+
    (S.base(b)?btn('anchorCalibrate','标定墙面'):'')+
    (PrecisionBridge.local||b?.air?btn('anchorCamera',b?.air?'三维摆放':'解算相机'):'')+
    (sp?btn('anchorCover','补遮挡'):'')+'</div>'+
   (sp?'<div class="row anchor-actions">'+btn('anchorCorrect','手动修正')+btn('anchorMove','整段移位')+btn('anchorNext','下处预警')+'</div>'+
    (b.base?'<div class="row anchor-actions">'+btn('anchorLegacy','还原旧轨迹')+'</div>':'')+
    '<div class="row anchor-review">'+btn('anchorReviewOpen','逐帧试播')+
    (b.air?btn('anchorSaveCamera','导出原始相机'):'')+'</div>':
    b?'<div class="row anchor-scope">'+btn('anchorWhole','整段摆放')+btn('anchorFine','局部修偏')+'</div>'+
    '<div class="row anchor-options">'+(b.mode==='pin'?btn('anchorLevel','保持水平')+btn('anchorFixed','锁定大小'):btn('anchorFit','按原比例铺开'))+
    btn('anchorReset','重置摆放')+'</div>'+
    '<div class="row anchor-actions">'+btn('anchorMove','点选移位')+btn('anchorNext','下处预警')+btn('anchorUndo','清除此帧')+'</div>'+
    '<div class="row anchor-review">'+btn('anchorReviewOpen','逐帧试播')+'<span>预载最多 6 秒 · 静音</span></div>':'')+
   (reuse?'<div class="row anchor-reuse">'+btn('anchorReuse','复用本镜头跟踪')+'</div>':'')+
   '<div class="row anchor-engines">'+(PrecisionBridge.local?
    '<select id="anchorEngine" aria-label="跟踪引擎"><option value="cotracker3">CoTracker3</option><option value="lk">光流</option></select>'+
    (b?'':btn('anchorSpot','跟随背景'))+'<button class="accent" id="anchorTrack">框选参照</button>':
    '<span>新跟踪请用 RIFT-Local.exe，可导入相机或轨迹。</span>')+'</div>'+
   '<p id="anchorTip" class="fx-help"></p>'+
   '<div class="row anchor-files">'+btn('anchorImport','导入 JSON')+
   (b?btn('anchorExport','导出 JSON')+btn('anchorClear','解除锚点'):'')+'</div>'+
   '<input id="anchorFile" type="file" accept=".json,application/json" hidden></details>'
 }
 function addTitle(){
  if(toolPanel.pending||blocked())return;
  const {c,start}=picture();
  if(doc.hide.v||pool[c.asset].kind!=='video')return tell('请先显示主视频');
  const items=Tracks.items(doc,false);
  let next=doc,lane=LaneModel.list(doc,'text').find(id=>!doc.hide[id]&&!doc.lock[id]&&
   !items.some(p=>p.lane===id&&Tracks.overlaps(p,{start,d:c.d})));
  if(!lane){
   const added=Tracks.manage(doc,LaneUI.layout(),'add','text');
   if(added.error)return tell(added.error);
   next=added.doc;lane=added.id
  }
  const made=EditModel.addText(next,lane,start,'RIFT');
  if(made.error)return tell(made.error);
  const part={...made.item.source,bind:c.id,start:0,d:c.d};
  next={...made.doc,parts:made.doc.parts.map(q=>q===made.item.source?part:q)};
  const error=Tracks.conflict(next);
  if(error)return tell(error);
  if(mutate(()=>{
   doc=next;trackUI.selection=part;mode='edit';panel='controls';raw=false;tab='text'
  },lane)){
   LaneUI.reveal(lane);$('inspector').scrollTop=0;
   $('anchorText').focus();$('anchorText').select()
  }
 }
 function changed(project,p,b){
  const list=p.embedded?'clips':'parts',source={...p.source};
  if(b)source.anchor25=b;else delete source.anchor25;
  return {...project,schema:Layers.version,[list]:project[list].map(c=>c===p.source?source:c)}
 }
 function apply(p,b,whole=placing.has(p.source.anchor25)){
  if(!editable(p))return tell('所选图层已变化、锁定或隐藏');
  if(b&&!A.valid(b,pool[b.asset]))return tell('轨迹与原片不符或四角无效，已保留原工程');
  armed=null;
  if(b&&whole)placing.add(b);
  const next=changed(doc,p,b);
  return mutate(()=>{doc=next;raw=false},p.lane)
 }
 function foreground(p){
  const {c,local}=picture(),a=pool[c.asset];
  if(a.kind!=='video')return;
  const n=TimeMap.frame(c,local,a);
  for(const lane of SceneFX.order(doc)){
   if(!Tracks.isOverlay(lane)||doc.hide[lane]||p.lane===lane)continue;
   const q=Tracks.active(doc,lane,f);
   if(q&&R.subject(q,c,n,pool,f)&&q.source.mask.track.v===3)return q.source.mask.track
  }
 }
 function scope(b,whole){
  if(whole)placing.add(b);else placing.delete(b);
  sync();refresh()
 }
 function glow(p){
  if(!editable(p))return;
  const mix=SceneFX.read(p),effects=mix.effects.slice(),i=effects.findIndex(e=>e.kind==='outer');
  if(i>=0)effects[i]={...effects[i],enabled:!effects[i].enabled};
  else{
   const e=SceneFX.create('outer');
   effects.push({...e,params:{...e.params,color:'#47eaff',radius:16,amount:95}})
  }
  const result=EditModel.compose(doc,p,{...mix,effects});
  if(result.error)return tell(result.error);
  const next=Tracks.find(result.doc,p);
  if(next&&pendingMode.has(p.source))pendingMode.set(next.source,pendingMode.get(p.source));
  mutate(()=>{doc=result.doc},p.lane)
 }
 function aspect(p,b,pose){
  const rect=R.bounds(g,p,pool),corners=pose.corners;
  // Resize symmetrically in the tracked plane, preserving its perspective.
  const len=(i,j)=>Math.hypot(...corners[i].map((v,k)=>v-corners[j][k]));
  const h=(len(0,1)+len(3,2))/(len(0,3)+len(1,2))*rect.h/Math.max(1,rect.w);
  const resized=[[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>A.project(pose.matrix,u,.5+(v-.5)*h));
  return A.place(b,pose.frame,{corners:resized})
 }
 function bind(p){
  if($('anchorAdd'))click('anchorAdd',addTitle);
  const root=$('anchorBlock');if(!root)return;
  const b=p.source.anchor25;
  root.anchorPart=p;
  root.mode=b?.mode||pendingMode.get(p.source)?.mode||'pin';
  if($('anchorText')){
   on($('anchorGlow'),!!SceneFX.read(p).effects.find(e=>e.kind==='outer')?.enabled);
   click('anchorGlow',()=>glow(p));
   const text=$('anchorText');
   text.onfocus=()=>stop();
   text.onkeydown=e=>{
    if(e.key==='Enter')text.blur();
    if(e.key==='Escape'){e.stopPropagation();text.value=p.source.title;text.blur()}
   };
   text.onchange=()=>{
    const title=text.value.trim();
    if(!title||!editable(p)||title===p.source.title){text.value=p.source.title;return}
    // Keep the next button under the pointer when blur commits the text.
    stop();checkpoint();p.source.title=title;text.value=title;
    const name=document.querySelector('#inspector .who b');
    if(name)name.textContent=title;
    if($('caption'))$('caption').value=title;
    timeline();paint()
   }
  }
  const edit=(binding,kind)=>{cancel();if(editable(p))SpatialUI.open(p,binding,kind,apply,editable)};
  const solve=()=>{
   if(!editable(p))return;
   cancel();
   SpatialUI.settings(options=>{
    if(editable(p))analyze(p,null,null,options).catch(e=>tell(e.message))
   })
  };
  if($('anchorCalibrate'))click('anchorCalibrate',()=>edit({...b,mode:'plane'},'wall'));
  const camera=()=>{
   if(b?.air)return edit({...b,mode:'pin'},'air');
   if(!PrecisionBridge.local)return tell('用本机版解算相机，或导入相机 JSON');
   solve()
  };
  if($('anchorCamera'))click('anchorCamera',camera);
  for(const mode of ['pin','plane'])click(mode==='pin'?'anchorPin':'anchorPlane',()=>{
   if(armed)cancel();
   if(root.mode===mode)return;
   if(b?.v===3){
    if(mode==='pin'&&!b.air)return camera();
    if(mode==='plane'&&!b.wall){
     if(b.base)return $('anchorCalibrate').click();
     if(!PrecisionBridge.local)return tell('请导入同源平面轨迹，或用本机版框选墙面');
     return arm(p,'wall')
    }
   }
   if(b)return apply(p,{...b,mode});
   root.mode=mode;pendingMode.set(p.source,{...pendingMode.get(p.source),mode});sync()
  });
  if($('anchorTrack')){
   $('anchorEngine').value=S.base(b)?A.active(S.base(b)).engine:pendingMode.get(p.source)?.engine||'cotracker3';
   $('anchorEngine').onchange=e=>pendingMode.set(p.source,{mode:root.mode,engine:e.target.value});
   click('anchorTrack',()=>arm(p,'box'));
   if($('anchorSpot'))click('anchorSpot',()=>arm(p,'spot'))
  }
  if($('anchorReuse'))click('anchorReuse',()=>{
   const source=reusable(p,root.mode);
   if(!source)return tell('没有覆盖这一帧的同源跟踪');
   if(source.v===3){
    const mode=root.mode==='plane'&&source.wall?'plane':root.mode==='pin'&&source.air?'pin':source.mode;
    const next={...source,mode};
    // Reuse the solve and its shared correction, never another layer's nudges.
    for(const name of ['wall','air'])if(next[name])next[name]=S.correction.replace(next[name],'fix');
    if(mode==='pin'&&next.air.facing)next.air=S.card.fixed(next.air);
    return edit(next,mode==='plane'?'wall':'air')
   }
   apply(p,A.reuse(source,root.mode),true)
  });
  click('anchorImport',()=>$('anchorFile').click());
  $('anchorFile').onchange=e=>load(p,e.target.files[0]);
  if(b){
   click('anchorClear',()=>apply(p,null));
   click('anchorReviewOpen',()=>{cancel();AnchorReview.open(p)});
   if(b.v===3){
    click('anchorCover',()=>edit(b,'cover'));
    click('anchorCorrect',()=>{
     cancel();
     if(editable(p))AnchorFixUI.open(p,editable)
    });
    if($('anchorLegacy'))click('anchorLegacy',()=>apply(p,b.base,true));
    if(b.air)click('anchorSaveCamera',()=>{
     const url=URL.createObjectURL(new Blob([JSON.stringify(b.air.camera)],{type:'application/json'}));
     download(url,'RIFT-camera-'+b.air.camera.reference+'.json');
     setTimeout(()=>URL.revokeObjectURL(url),30000)
    })
   }else{
   click('anchorWhole',()=>scope(b,true));
   click('anchorFine',()=>scope(b,false));
   const replace=next=>next?apply(p,next,true):tell('摆放跨过透视边界，已保留原位置');
   click('anchorReset',()=>replace(A.resetPlacement(b)));
   if(b.mode==='pin'){
    for(const [id,option] of [['anchorLevel','level'],['anchorFixed','fixed']]){
     const value=b.layout?.pin?.[option]||false;
     on($(id),value);
     click(id,()=>{
      const pose=current(p);
      if(!pose)return;
      const key={...pose};
      if(option==='level'&&!value)key.rotation=b.layout?.pin.rotation||0;
      replace(A.place(b,pose.frame,key,{[option]:!value}))
     })
    }
   }else click('anchorFit',()=>{
    const pose=current(p);
    if(pose)replace(aspect(p,b,pose))
   });
   click('anchorUndo',()=>{
    const pose=current(p);
    if(pose?.edited)apply(p,A.setKey(b,pose.frame,null))
   });
   }
   click('anchorMove',()=>arm(p,'move'));
   click('anchorExport',()=>{
    const data=b.v===3?S.withParams(b,{aspect:aspectOf(p)}):b;
    if(!A.valid(data,pool[b.asset]))return tell('当前字面超出投影范围，请调整大小');
    const track=A.exported(data);
    if(!track)return tell('旧版四角轨迹不能记录背面、侧边或不可见帧。请保存完整工程。');
    const url=URL.createObjectURL(new Blob([JSON.stringify(track)],{type:'application/json'}));
    download(url,'RIFT-'+b.mode+'-'+A.active(b).reference+'.json');
    setTimeout(()=>URL.revokeObjectURL(url),30000)
   });
   click('anchorNext',()=>{
    const checks=ranges(p).checks;
    if(!checks.length)return tell('本段没有预警');
    if(b.v!==3)scope(b,false);stop();go((checks.find(q=>q.frame>f)||checks[0]).frame)
   })
  }
  if(b){
   const count=ranges(p).checks.length;
   if(count)set('anchorNext','下处预警 · '+count)
  }
  if(doc.lock[p.lane]||doc.hide[p.lane]||proposal)
   for(const el of root.querySelectorAll('button,select,input'))if(!['anchorExport','anchorNext','anchorReviewOpen'].includes(el.id))el.disabled=true;
  sync()
 }
 function sync(){
  const root=$('anchorBlock'),p=root?.anchorPart;
  if(!p||!same(p,selected()))return;
  const b=p.source.anchor25,pose=current(p),mode=root.mode;
  on($('anchorPin'),mode==='pin');on($('anchorPlane'),mode==='plane');
  const whole=placing.has(b);
  if($('anchorSpot'))$('anchorSpot').hidden=mode!=='pin';
  if(b&&b.v!==3){on($('anchorWhole'),whole);on($('anchorFine'),!whole)}
  let status='';
  if(pose){
   const t=A.active(b),points=b.tracks?.support?.[pose.frame-t.source.start];
   status='源帧 '+pose.frame+' · '+Math.round(100*pose.confidence)+'%'+(points?' · '+points[0]+' 点':'')+
    (pose.edited?' · 已手调':pose.corrected?' · 修正过渡':'')+(pose.reason?' · '+pose.reason:'')
  }else if(b)status=b.mode==='pin'&&b.air?.card?'本帧不可见，请用三维摆放调整或换帧':'当前帧不在同源轨迹内，锚点层已隐藏';
  else status=mode==='pin'?'解算相机可调远近，跟随背景只做二维移动':'先框同面纹理，再用已知比例矩形标定墙面';
  if(b?.v===3&&pose&&S.parameter(b).blur)status+=' · 动态模糊 '+S.parameter(b).blur+'%';
  set('anchorState',status);
  $('anchorState').classList.toggle('warn',!!b&&(!pose||!!pose.reason));
  if(b){
   if($('anchorUndo'))$('anchorUndo').disabled=!pose?.edited||!!doc.lock[p.lane]||!!doc.hide[p.lane];
   $('anchorMove').disabled=!pose||!!doc.lock[p.lane]||!!doc.hide[p.lane]
  }
  const picking=armed&&same(armed.p,p),box=picking&&['box','wall'].includes(armed.action),spot=picking&&armed.action==='spot';
  if($('anchorTrack'))set('anchorTrack',box?'取消框选':b?'重新框选':mode==='plane'?'框选墙面':'框选参照');
  if($('anchorSpot'))set('anchorSpot',spot?'取消点放':'跟随背景');
  const help=picking?(box?'只框一块同面的纹理，松手跟踪。Esc 取消。':spot?'点击文字中心，自动寻找附近的背景。Esc 取消。':'在预览里点击新位置。Esc 取消。'):
   b?.v===3?(mode==='plane'?'已标定 · 拖中心沿墙移动。'+(pose?.extrapolated?'字面超出取点区，请复核。':''):
    b.air.camera.model==='rotation'?'仅转动 · 无距离解算。':
    '相对深度 '+Number(b.air.depth.toFixed(2))+' · '+(b.air.facing?'正对镜头':'固定朝向')+'。'):
   b?(whole?'整段生效。'+(mode==='pin'?'拖中心摆字，拉圆柄调大小和角度。':'拖角定透视，拖中心移动。尽量靠近取点区。'):
    '只修当前位置，向前后各渐变 0.3 秒。'):(mode==='pin'?'解算不需要在落点找到纹理。二维跟随会采用附近背景。':'避开台阶、屋檐和活动物体。');
  const mask=foreground(p),{c,local}=picture();
  const tip=!mask?' 无同源主体，文字不被遮挡。':
   VideoMatte.at(mask,TimeMap.frame(c,local,pool[c.asset]))?.[3]?' 已用同源 V1 主体遮挡。':' 本帧没有可见的 V1 前景。';
  const note=box&&b?'重新跟踪成功后会重置两种摆放和局部修偏，可撤销。':
   b&&b.v!==3&&!b.refined&&!picking?'沿用旧跟踪。请先另存工程，再用本机版重新框选以更新。':'';
  set('anchorTip',note+help+tip)
 }
 function ranges(p){
  const b=p.source.anchor25,red=[],keys=[],checks=[];
  if(!b)return {red,keys,checks};
  const ratio=b.v===3?aspectOf(p):undefined;
  for(let t=p.start;t<p.start+p.d;t++){
   const pose=R.current(doc,t,pool,b,ratio);
   if(pose?.edited)keys.push(t);
   else if(!pose&&b.v===3){
    const {c,local}=locate(doc,t);
    if(c.asset===b.asset){
     const n=TimeMap.frame(c,local,pool[c.asset]);
     if(S.fixes(b,n).some(k=>k?.frame===n))keys.push(t)
    }
   }
   if(!pose||pose.reason){
    if(red.at(-1)?.[1]===t)red.at(-1)[1]++;
    else red.push([t,t+1]);
    // Keep every red interval visible. For navigation, nearby warnings
    // form a single stop at the least reliable frame of the group.
    const risk=!pose?3:pose.hold?2:1-pose.confidence;
    const prev=checks.at(-1);
    if(!prev||t-prev.last>1+Math.round(FPS*.13))checks.push({frame:t,last:t,risk});
    else{
     prev.last=t;
     if(risk>prev.risk)Object.assign(prev,{frame:t,risk})
    }
   }
  }
  return {red,keys,checks}
 }
 function markers(p){
  if(!R.binding(p))return '';
  const {red,keys}=ranges(p),left=t=>(t-p.start)*100/p.d+'%';
  return red.map(([a,z])=>'<i class="anchor-alert" style="left:'+left(a)+';width:'+((z-a)*100/p.d)+'%"></i>').join('')+
   keys.map(n=>'<i class="anchor-key" style="left:'+left(n)+'"></i>').join('')
 }
 async function load(p,file){
  if(!file||!editable(p))return;
  const owner=doc,{c}=picture(),asset=pool[c.asset],when=f,media=asset.file;
  try{
   if(file.size>24*1024**2)throw Error('轨迹文件过大');
   const t=JSON.parse(await file.text());
   if(owner!==doc||when!==f||picture().c!==c||asset!==pool[c.asset]||media!==asset.file||!editable(p))throw Error('目标已更改');
   if(t?.version==='rift.camera/1'){
    if(!S.validCamera(t,asset))throw Error('相机文件或原片尺寸、帧号无效');
    return openAir(p,c.asset,t)
   }
   if(!A.validTrack(t,asset))throw Error('轨迹 JSON 无效，请核对版本、原片尺寸、帧号和四角');
   const rect=R.bounds(g,p,pool),scale=asset.width/Geometry.base(asset,false).w;
   const b=A.fromFile(t,c.asset,rect.w*scale,rect.h*scale);
   if(!current(p,b))throw Error('请将播放头停在轨迹覆盖的原片帧再导入');
   const old=p.source.anchor25;
   if(old?.v===3&&old.air&&t.mode==='plane'){
    if(old.asset!==c.asset||!S.sameSource(t.source,old.air.camera.source))throw Error('平面和相机的原片或帧范围不同，请新建图层');
    return SpatialUI.open(p,{...old,mode:'plane',base:b,wall:null},'wall',apply,editable)
   }
   apply(p,b)
  }catch(e){tell(e instanceof SyntaxError?'无法解析轨迹 JSON':e.message)}
 }
 function arm(p,action){
  if(!editable(p))return;
  if(armed?.action===action){cancel();return}
  const {c}=picture();
  if(doc.hide.v||pool[c.asset].kind!=='video'||f<p.start||f>=p.start+p.d)
   return tell('请停在图层与主视频重叠的帧，并显示主视频');
  stop();mode='edit';raw=false;buttons();canvasUI.show(false);
  armed={p,action,frame:f};
  sync();refresh();paint()
 }
 function abort(){
  AnchorReview.stop();SpatialUI.stop();AnchorFixUI.stop();
  if(!job)return;
  job.controller.abort();job=null
 }
 function openAir(p,id,camera){
  const old=p.source.anchor25;
  if(old&&(old.asset!==id||!S.sameSource(A.active(old).source,camera.source)))throw Error('相机与当前轨迹范围不同，请新建图层');
  const rect=R.bounds(g,p,pool),s=camera.source;
  if(p.start>f||p.start+p.d<=f||doc.hide.v)throw Error('请停在图层与主视频重叠处');
  const b=S.air(old,id,camera,[s.width/2,s.height/2],rect.h*s.width/Geometry.base(pool[id],false).w,rect.w/rect.h);
  SpatialUI.open(p,b,'air',apply,editable,true)
 }
 async function analyze(p,region,spot,camera=null,forceWall=false){
  const {c,start,local}=picture(),a=pool[c.asset],origin=TimeMap.frame(c,local,a);
  const left=Math.max(start,p.start)-start,right=Math.min(start+c.d,p.start+p.d)-start;
  const clip={...c,d:right-left,...TimeMap.offset(c,left,right-left)};
  const {first,last}=Precision.range(clip,a,origin);
  const source={width:a.width,height:a.height,fps:a.fps,start:first,end:last+1};
  const mask=foreground(p),alpha=[];
  let bytes=0,count=0;
  if(mask&&(mask.w!==a.width||mask.h!==a.height))return tell('前景尺寸与原片不符');
  for(let n=first;n<=last;n++){
   const code=mask&&VideoMatte.at(mask,n)?.[3]||'';
   if(code)count++;
   if((bytes+=code.length)>38*1024**2)return tell('前景数据过大，请先缩短片段');
   alpha.push([n,code])
  }
  const mode=forceWall?'plane':$('anchorBlock').mode,engine=camera?'camera':$('anchorEngine').value;
  if(camera&&alpha.length>600)return tell('请将镜头裁到 600 个原片帧以内再解算');
  if(!a||a.kind!=='video'||p.start>f||p.start+p.d<=f||doc.hide.v)return tell('请停在图层与主视频重叠处');
  const controller=new AbortController(),owner=doc;
  const timing=()=>JSON.stringify([c.asset,c.d,c.sourceIn,c.time,p.source.start,p.source.d,p.source.bind]);
  const before=timing(),file=a.file;
  const req=job={controller};
  dialog('2.5D · 跟踪背景','<p>'+ (camera?'相机解算':engine==='lk'?'OpenCV 光流':'CoTracker3')+' · '+alpha.length+' 个源帧 · '+count+
   ' 帧有前景</p><p id="anchorProgress">正在准备原片…</p>'+entry('anchorCancel','X','取消跟踪'));
  click('anchorCancel',closeDlg);
  try{
   const {tracks,report}=await PrecisionBridge.anchor(a,{engine,source,reference:origin,alpha,...(camera||{region,...(spot?{spot}:{})})},
    e=>{if(job===req&&e.message)set('anchorProgress',e.message)},controller.signal);
   if(job!==req)return;
   if(doc!==owner||picture().c!==c||pool[c.asset]!==a||file!==a.file||timing()!==before||!same(p,selected())||doc.hide.v||
    origin!==TimeMap.frame(c,picture().local,a)||foreground(p)!==mask||!editable(p))
    throw Error('片段或选区已改变，未写入轨迹');
   if(camera){
    if(report.engine!=='camera'||!S.validCamera(tracks,a)||tracks.reference!==origin||!S.sameSource(source,tracks.source))
     throw Error('相机结果与当前素材不符');
    job=null;closeDlg();openAir(p,c.asset,tracks);return
   }
   let b={v:2,asset:c.asset,mode,tracks,layout:A.defaults(true),refined:!!report.refined};
   if(!A.valid(b,a)||tracks.pin.engine!==engine||tracks.pin.reference!==origin||!tracks.support||
      Object.keys(source).some(k=>tracks.pin.source[k]!==source[k]))throw Error('返回的轨迹与本次选区不符');
   if(spot){
    b=A.place(b,origin,{position:spot,rotation:0,scale:100});
    if(!b)throw Error('无法在此处放置悬空字')
   }
   job=null;closeDlg();
   const old=p.source.anchor25;
   if(old?.v===3&&old.air&&forceWall){
    if(old.asset!==c.asset||!S.sameSource(source,old.air.camera.source))throw Error('相机和墙面跟踪的素材或帧区间不同');
    SpatialUI.open(p,{...old,base:{...b,mode:'plane'},mode:'plane',wall:null},'wall',apply,editable);return
   }
   if(apply(p,b,!!report.refined))tell('已跟踪 · '+report.seconds+' 秒 · 可切换贴墙和悬空')
  }catch(e){
   if(controller.signal.aborted)return;
   if(job!==req)throw e;
   job=null;closeDlg();tell(e.message)
  }finally{PrecisionBridge.release(a)}
 }
 function guides(p,pose,box,s){
  const el=$('anchorGuides'),k=canvas.getBoundingClientRect().width/1920;
  const screen=pt=>{
   const q=R.toScene(box,s,pt);
   return [(q.x+960)*k,(q.y+540)*k]
  };
  function handle(pt,id,label){
   if(!pt.every(Number.isFinite))return '';
   return '<button type="button" data-anchor-handle="'+id+'" title="'+label+'" aria-label="'+label+
    '" style="left:'+pt[0]+'px;top:'+pt[1]+'px"></button>'
  }
  let out='',points;
  if(pose.corners){
   points=pose.corners.map(screen);
   if(p.source.anchor25?.v!==3)out=points.map((pt,i)=>handle(pt,i,'拖动'+['左上','右上','右下','左下'][i]+'角')).join('');
   const b=p.source.anchor25,pivot=b.mode==='pin'&&b.air?.card?.pivot||[.5,.5];
   out+=handle(screen(b.v===3?A.project(pose.matrix,...pivot):A.center(pose.corners)),'move','移动字面')
  }else{
   const pt=screen(pose.position);
   const rad=pose.rotation*Math.PI/180;
   const reach=Math.max(48,Math.min(145,R.bounds(g,p,pool).w*pose.scale/200*k));
   const size=reach*s.width/box.w/k;
   const tip=screen([pose.position[0]+size*Math.cos(rad),pose.position[1]+size*Math.sin(rad)]);
   points=[pt,tip];out=handle(pt,'move','拖动钉点')+handle(tip,'turn','缩放与旋转 · Shift 只缩放')
  }
  line(points,!!pose.corners,out);
  el.classList.toggle('warning',!!pose.reason&&!pose.edited)
 }
 function line(points,closed,handles=''){
  const tag=closed?'polygon':'polyline',el=$('anchorGuides');
  const markup='<svg><'+tag+' points="'+points.map(p=>p.join(',')).join(' ')+'"/></svg>'+handles;
  if(el.markup!==markup||!el.childElementCount){el.innerHTML=markup;el.markup=markup}
 }
 function refresh(){
  if(drag)return true;
  const el=$('anchorGuides'),p=selected();
  if(armed&&(!same(armed.p,p)||armed.frame!==f||panel!=='controls'||playing||raw||mode!=='edit'||!$('shade').hidden))armed=null;
  const b=p&&R.binding(p);
  el.hidden=true;
  if(!p||!armed&&!b||MaskUI.active())return false;
  if(!playing&&!raw&&!proposal&&!toolPanel.pending&&mode==='edit'&&panel==='controls'&&
    !doc.hide[p.lane]&&!doc.lock[p.lane]&&$('shade').hidden){
   const pose=current(p);
   el.classList.toggle('picking',!!armed);
   if(armed){el.hidden=false;el.replaceChildren()}
   else if(pose){
    el.hidden=false;guides(p,pose,mainBox(doc,f,pool),A.active(b).source)
   }
  }
  return true
 }
 function native(e,d){
  return R.fromScene(d.box,d.s,(e.clientX-d.r.left)*d.k-960,(e.clientY-d.r.top)*d.k-540)
 }
 function start(e){
  const p=selected(),handle=e.target.dataset.anchorHandle;
  if(e.button!==0||drag||!p||!editable(p)||(!handle&&!armed))return;
  e.preventDefault();e.stopPropagation();
  const pose=current(p),box=mainBox(doc,f,pool),r=canvas.getBoundingClientRect();
  if(armed?.action==='move'&&!pose){
   cancel();return tell('请换到字面可见的帧，或在三维摆放中修改坐标')
  }
  const a=pool[picture().c.asset],s={width:a.width,height:a.height};
  const d=drag={p,pose,box,r,s,k:1920/r.width,id:e.pointerId,frame:f,owner:doc,handle,action:armed?.action};
  d.from=native(e,d);
  $('anchorGuides').setPointerCapture(e.pointerId)
 }
 function move(e){
  const d=drag;
  if(!d||d.id!==e.pointerId)return;
  const {pose,p,s,box,handle,from}=d,to=native(e,d);
  d.invalid=false;
  if(d.action==='spot'){
   d.spot=[clamp(Math.round(to[0]),0,s.width-1),clamp(Math.round(to[1]),0,s.height-1)];
   d.region=[[0,0],[s.width,0],[s.width,s.height],[0,s.height]];
   return
  }
  if(d.action==='box'||d.action==='wall'){
   const x=v=>clamp(Math.round(v),0,s.width),y=v=>clamp(Math.round(v),0,s.height);
   const [l,r]=[x(from[0]),x(to[0])].sort((a,b)=>a-b),[t,b]=[y(from[1]),y(to[1])].sort((a,b)=>a-b);
   d.region=[[l,t],[r,t],[r,b],[l,b]];
   line(d.region.map(pt=>{
    const a=R.toScene(box,s,pt);return [(960+a.x)/d.k,(540+a.y)/d.k]
   }),true);
   return
  }
  if(p.source.anchor25?.v===3){
   const b=p.source.anchor25,pivot=b.mode==='pin'&&b.air?.card?.pivot||[.5,.5];
   const center=A.project(pose.matrix,...pivot);
   const at=d.action==='move'?to:center.map((v,i)=>v+to[i]-from[i]);
   d.next=S.move(p.source.anchor25,pose.frame,at);
   const next=d.next&&A.sample(d.next,pose.frame,aspectOf(p));
   if(!next){d.invalid=true;return}
   guides(p,next,box,s);paintDraft(changed(doc,p,d.next));return
  }
  const center=pose.position||A.center(pose.corners);
  const [x,y]=d.action==='move'?center:from,dx=to[0]-x,dy=to[1]-y;
  d.next=null;
  if(Math.hypot(dx,dy)<.05){
   guides(p,pose,box,s);paintDraft(doc);return
  }
  const offset=pt=>[pt[0]+dx,pt[1]+dy];
  let key;
  if(pose.corners){
   const corners=pose.corners.map((pt,i)=>handle==='move'||d.action==='move'||String(i)===handle?offset(pt):pt);
   if(!A.matrix(corners)){d.invalid=true;return}
   key={corners}
  }else{
   let {position,scale,rotation}=pose;
   if(handle==='turn'){
    const u=from[0]-center[0],v=from[1]-center[1];
    scale=clamp(scale*Math.hypot(u+dx,v+dy)/Math.max(.1,Math.hypot(u,v)),1,1000);
    if(!e.shiftKey)rotation=Geometry.angle(rotation+(Math.atan2(v+dy,u+dx)-Math.atan2(v,u))*180/Math.PI)
   }else position=offset(position);
   key={position,scale,rotation}
  }
  const prev=p.source.anchor25;
  const b=d.next=placing.has(prev)?A.place(prev,pose.frame,key):A.setKey(prev,pose.frame,key);
  if(!b){d.invalid=true;return}
  guides(p,A.sample(b,pose.frame),box,s);
  paintDraft(changed(doc,p,b))
 }
 function release(){
  const el=$('anchorGuides'),id=drag?.id;
  drag=armed=null;
  if(id!==undefined&&el.hasPointerCapture(id))el.releasePointerCapture(id);
  sync();refresh()
 }
 function cancel(){
  if(!armed&&!drag)return;
  release();paint()
 }
 function end(e){
  if(!drag||drag.id!==e.pointerId)return;
  move(e);
  const {p,frame,owner,region,spot,next,invalid,action}=drag;
  release();
  if(doc!==owner||f!==frame||!editable(p)){paint();return}
  if(region){
   if(region[1][0]-region[0][0]<12||region[2][1]-region[1][1]<12)return tell('请在背景上拖出更大的矩形');
   analyze(p,region,spot,null,action==='wall').catch(e=>tell(e.message));return
  }
  if(invalid)tell(p.source.anchor25?.air?.card&&p.source.anchor25.mode==='pin'?
   '这个位置在本帧不可见，请在三维摆放中调整。':'四角不能交叉或翻面');
  if(!next||invalid||!apply(p,next))paint()
 }
 function init(){
  const el=$('anchorGuides');
  el.onpointerdown=start;el.onpointermove=move;el.onpointerup=end;
  el.onlostpointercapture=el.onpointercancel=e=>{if(drag?.id===e.pointerId)cancel()};
  window.addEventListener('blur',cancel)
 }
 return {init,block,bind,refresh,markers,sync,abort,cancel,snapshot,get dragging(){return !!drag},get picking(){return !!armed}}
})();
