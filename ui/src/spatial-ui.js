// A private draft on native video pixels. The editor is only touched by Apply.
const SpatialUI=(()=>{
 const A=Anchor25,S=A.spatial;
 let session;
 const button=(id,label)=>'<button class="subbtn" id="'+id+'">'+label+'</button>';
 const number=(id,label,value,min,max,step)=>'<label>'+label+'<input type="number" id="'+id+'" min="'+min+
  '" max="'+max+'" step="'+step+'" value="'+value+'"></label>';
 const corners=['左上','右上','右下','左下'];
 function stop(){
  const job=session;
  if(!job)return;
  session=null;
  job.close();
  if($('perspectiveDesk'))$('dialog').replaceChildren()
 }
 function settings(run){
  dialog('悬空 · 解算相机','<div id="cameraSettings"><p>用分布在不同远近的静止背景解算镜头。可把字放在空处。'+
   '近景人物请先用同源主体遮挡。</p><label>镜头参数<select id="cameraLens"><option value="auto">自动估计 · 允许变焦</option>'+
   '<option value="fixed">已知固定水平视场角</option><option value="rotation">仅转动 · 不解算距离</option></select></label>'+
   '<label id="cameraAngleRow" hidden>水平视场角（度）<input id="cameraFov" type="number" min="12" max="155" value="75"></label>'+
   '<p>适合单个连续短镜头。大幅畸变、切镜或视差不足时，请分段或改用背景跟随。</p>'+
   '<div class="row">'+button('cameraBack','取消')+'<button class="accent" id="cameraStart">解算相机</button></div></div>');
  const lens=$('cameraLens');
  lens.onchange=()=>{$('cameraAngleRow').hidden=lens.value==='auto'};
  click('cameraBack',closeDlg);
  click('cameraStart',()=>{
   const fov=lens.value==='auto'?null:$('cameraFov').valueAsNumber;
   if(fov!==null&&!(fov>=12&&fov<=155))return tell('请填写 12° 到 155° 之间的水平视场角');
   const rotationOnly=lens.value==='rotation';
   closeDlg();run({fov,rotationOnly})
  })
 }
 function open(p,initial,kind,apply,editable){
  const owner=doc,when=f,{c,local}=picture(),asset=pool[c.asset],file=asset.file;
  const wall=kind==='wall',cover=kind==='cover',air=!wall&&!cover;
  const source=A.active(initial).source,n0=TimeMap.frame(c,local,asset);
  if(initial.asset!==c.asset||n0<source.start||n0>=source.end||!editable(p))return tell('请停在跟踪覆盖的原片帧');
  const box=AnchorRender.bounds(g,p,pool),aspect=box.w/box.h;
  let b=initial,frame=n0;
  let picked=cover?(b.cover.find(r=>r.frame===frame)?.polygon||[]).map(v=>v.slice()):[];
  const known=wall&&b.v===3&&b.wall;
  if(known){
   const m=S.wallMatrix(b,n0);
   if(!m)return tell('当前帧无法投影标尺，请换一帧');
   picked=[[0,0],[b.wall.ratio,0],[b.wall.ratio,1],[0,1]].map(pt=>A.project(m,...pt));
   if(picked.some(([x,y])=>x<0||y<0||x>source.width||y>source.height))picked=[]
  }
  if(air)b=S.withParams(b,{aspect});
  const spin=air&&b.air.camera.model==='rotation';
  const title=cover?'补前景遮挡 · 仅此源帧':wall?'贴墙 · 标定矩形':'悬空 · 三维位置';
  const help=cover?'沿遮挡物轮廓点出多边形，确认后同时遮住图层和发光。':
   wall?'在同一平面上依次点击已知矩形的左上、右上、右下、左下，再填写实际宽高比。':
   '点击空处摆放。改变深度会保持参考帧位置，请在另一帧检查视差。';
  const controls=wall?number('spRatio','标尺宽高比',known?b.wall.ratio:1,.02,50,.01):
   air&&!spin?number('spDepth','相对深度',b.air.depth,.05,50,.05)+button('spPickZ','取参照深度'):'';
  const opts=cover?'':number('spSize','大小 %',100,1,2000,5)+number('spAngle','旋转 °',air?b.air.angle:known?b.wall.angle:0,-360,360,1);
  const preserve=wall&&!known?'<label class="spCheck"><input type="checkbox" id="spKeep">沿用原字位</label>':'';
  const texture=AnchorRender.titleGuide(p,doc,f,pool,source);
  const show=texture&&!cover?'<label><input type="checkbox" id="spText" checked>显示字形</label>':'';
  const facing=air?'<label class="spCheck"><input type="checkbox" id="spFacing" '+(b.air.facing?'checked':'')+'>始终正对镜头</label>':'';
  dialog(title,'<section id="perspectiveDesk"><p>'+help+'</p>'+
   '<div class="spStage"><canvas id="spCanvas" width="1080" height="568"></canvas></div>'+
   '<div class="row spNav"><span id="spFrame"></span>'+(!cover?'<input id="spSeek" type="range" min="'+source.start+'" max="'+(source.end-1)+'" step="1" value="'+frame+'">'+
   button('spRef','参考帧')+button('spCheck','换角度'):'')+button('spZoom','放大')+button('spFit','全图')+'</div>'+
   '<div class="row spOptions">'+controls+opts+facing+preserve+show+
   (!air?button('spPop','退一点')+button('spReset',cover?'清除遮挡':'重选标尺'):'')+'</div>'+
   '<div id="spInfo" role="status"></div><div class="row spEnd">'+button('spCancel','取消')+
   '<button id="spApply" class="accent" disabled>应用</button></div></section>');
  const canvas=$('spCanvas'),ctx=canvas.getContext('2d'),reader=createVideoReader(false);
  const w=canvas.width,h=canvas.height,s=source;
  const root=$('perspectiveDesk'),fit=Math.min(w/s.width,h/s.height);
  let zoom=fit,ox=(w-s.width*fit)/2,oy=(h-s.height*fit)/2,image,loading=false,requested,anchorHeight;
  let action,moveDepth=false,candidate,ready=false;
  const active=()=>session===job&&root===$('perspectiveDesk')&&!$('shade').hidden;
  const valid=()=>owner===doc&&when===f&&picture().c===c&&asset===pool[c.asset]&&file===asset.file&&editable(p);
  const job=session={close(){if(!loading)reader.close().catch(()=>{})}};
  const input=id=>$(id)?.valueAsNumber;
  const view=([x,y])=>[x*zoom+ox,y*zoom+oy];
  const clampPt=([x,y])=>[clamp(x,0,s.width),clamp(y,0,s.height)];
  const localPoint=e=>{
   const r=canvas.getBoundingClientRect();
   return [(e.clientX-r.left)*w/r.width,(e.clientY-r.top)*h/r.height]
  };
  const native=([x,y])=>[(x-ox)/zoom,(y-oy)/zoom];
  function magnify(k,center){
   const [x,y]=native(center);
   zoom=clamp(k,fit,fit*18);
   ox=zoom===fit?(w-s.width*fit)/2:center[0]-x*zoom;
   oy=zoom===fit?(h-s.height*fit)/2:center[1]-y*zoom;
   draw()
  }
  function line(points,color,closed=true,width=2,fill=''){
   if(!points.length)return;
   ctx.beginPath();
   for(const [i,pt] of points.entries()){
    const [x,y]=view(pt);
    if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)
   }
   if(closed)ctx.closePath();
   if(fill){ctx.fillStyle=fill;ctx.fill()}
   ctx.strokeStyle='#071014aa';ctx.lineWidth=width+2;ctx.stroke();
   ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  function dot(pt,color,r=5){
   ctx.beginPath();ctx.arc(...view(pt),r,0,2*Math.PI);
   ctx.fillStyle=color;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='#0c191e';ctx.stroke()
  }
  function grid(pose){
   const proj=(u,v)=>A.project(pose.matrix,u,v);
   line(pose.corners,'#61f1ce',true,2,'#2beab51c');
   for(let i=1;i<4;i++){
    line([proj(i/4,0),proj(i/4,1)],'#9decdcaa',false,1);
    line([proj(0,i/4),proj(1,i/4)],'#9decdcaa',false,1)
   }
   dot(proj(.5,.5),'#b5fff2',6)
  }
  function inform(msg,warning=false){
   set('spInfo',msg);$('spInfo').classList.toggle('warn',warning)
  }
  let markFrame=n0,changed=false;
  function calibrate(){
   if(!wall||picked.length!==4||!changed)return;
   const next=S.wall(initial,markFrame,picked.map(p=>p.slice()),input('spRatio'),aspect,$('spKeep')?.checked);
   b=next||initial;
   anchorHeight=next?.wall.height;
   ready=!!next;
   changed=false
  }
  if(known&&picked.length===4){ready=true;anchorHeight=b.wall.height}
  if(air)anchorHeight=b.air.height;
  function draw(){
   if(!active())return;
   ctx.clearRect(0,0,w,h);
   if(image)ctx.drawImage(image,ox,oy,s.width*zoom,s.height*zoom);
   set('spFrame','源帧 '+frame+'　'+Math.round(zoom/fit*100)+'%');
   $('spApply').disabled=true;
   candidate=null;
   if(loading||!image)return;
   if(wall){
    calibrate();
    const area=S.base(initial).tracks.plane.frames[frame-s.start];
    if(area?.corners){
     ctx.setLineDash([7,5]);line(area.corners,'#79bfff',true,1.4);ctx.setLineDash([])
    }
    if(markFrame===frame){
     line(picked,'#ffc177',picked.length===4);
     picked.forEach((pt,i)=>{
      dot(pt,'#ffc177');
      const [x,y]=view(pt);
      ctx.font='bold 15px sans-serif';ctx.fillStyle='#ffcd83';ctx.fillText(i+1,x+7,y-6)
     })
    }
    if(!ready){
     inform(picked.length<4?'第 '+(picked.length+1)+' 点　'+corners[picked.length]+'　·　滚轮缩放，右键拖动画面。蓝色虚线是跟踪区。':
      '标尺比例或角点无效，请按顺序选取同一矩形。',picked.length===4);
     $('spSeek').disabled=true;$('spRef').disabled=true;$('spCheck').disabled=true;
     return
    }
    $('spSeek').disabled=false;$('spRef').disabled=false;$('spCheck').disabled=false
   }
   if(cover){
    const pose=A.sample(b,frame,aspect);
    if(pose)line(pose.corners,'#61f1ce');
    line(picked,'#ffc177',picked.length>=3,2,'#ffae552f');
    picked.forEach(pt=>dot(pt,'#ffc177'));
    const coverList=b.cover.filter(entry=>entry.frame!==frame);
    if(picked.length>=3)coverList.push({frame,polygon:picked.map(pt=>pt.slice())});
    candidate={...b,cover:coverList.sort((a,b)=>a.frame-b.frame)};
    const area=Math.abs(picked.reduce((sum,[x,y],i)=>{
     const [u,v]=picked[(i+1)%picked.length];return sum+x*v-y*u
    },0))*.5;
    $('spApply').disabled=picked.length?area<1:!b.cover.some(entry=>entry.frame===frame);
    inform(picked.length?'已选 '+picked.length+' 点。拖动圆点可调整轮廓，滚轮缩放。':'绿色框为字面。请选择要遮挡字面的前景区域。');
    return
   }
   const size=input('spSize'),angle=input('spAngle');
   const depth=air&&!spin?input('spDepth'):1;
   if(!(size>=1&&size<=2000&&angle>=-360&&angle<=360&&depth>=.05&&depth<=50)){
    inform('请检查大小、角度或相对深度的范围。',true);return
   }
   candidate=S.withParams(b,{height:anchorHeight*size/100,aspect,angle,
    ...(air?{depth,facing:$('spFacing').checked}:{})});
   const pose=A.sample(candidate,frame);
   if(!pose){inform('字面穿过镜头或投影极点，请移近画面中心、缩小或增加深度。',true);return}
   if(moveDepth){
    for(const pt of b.air.camera.samples)dot(pt,'#ffd080',3)
   }
   if(texture&&$('spText').checked)ctx.drawImage(texture(pose),ox,oy,s.width*zoom,s.height*zoom);
   grid(pose);
   const center=A.project(pose.matrix,.5,.5);
   const outside=center[0]<0||center[1]<0||center[0]>s.width||center[1]>s.height;
   const tip=wall?'橙色为标尺，蓝虚线为跟踪区。拖动绿色网格移动，缩放保持比例。':
    moveDepth?'点选橙色背景点，只取它的相对深度。':spin?'仅跟随转动，镜头距离未知。':
    '深度 1 为场景中位数。较小更近，较大更远。点击空处可移位。';
   inform([pose.reason,outside?'中心已出画':'',pose.extrapolated?'字面超出跟踪区，需复核':'',tip].filter(Boolean).join('　'),
    !!(pose.reason||pose.extrapolated||outside));
   $('spApply').disabled=moveDepth
  }
  async function seek(n){
   requested=n;
   if(loading)return;
   loading=true;
   try{
    while(active()&&requested!==null){
     frame=requested;requested=null;image=null;
     if($('spSeek'))$('spSeek').value=frame;
     draw();inform('正在读取原片…');
     image=await reader.read(asset,frame)
    }
   }catch(e){if(active())inform(e.message,true)}
   finally{
    loading=false;
    if(active())draw();else reader.close().catch(()=>{})
   }
  }
  function bestView(){
   const t=A.active(candidate),ref=t.reference;
   const left=A.sample(candidate,ref);
   if(!left)return;
   let best=ref,score=-1;
   for(let n=s.start;n<s.end;n++){
    const pose=A.sample(candidate,n);
    if(!pose||pose.hold||n===ref)continue;
    const xy=A.project(pose.matrix,.5,.5);
    if(xy[0]<0||xy[0]>s.width||xy[1]<0||xy[1]>s.height)continue;
    let value=0;
    if(air&&!spin){
     const other=A.sample(S.withParams(candidate,{depth:candidate.air.depth*1.25}),n);
     if(other){
      const [a,c]=A.project(other.matrix,.5,.5);
      value=Math.hypot(a-xy[0],c-xy[1])
     }
    }else value=pose.corners.reduce((v,[x,y],i)=>v+Math.hypot(x-left.corners[i][0],y-left.corners[i][1]),0);
    value*=pose.confidence;
    if(value>score){best=n;score=value}
   }
   seek(best)
  }
  function change(pt){
   const v=clampPt(pt);
   if(action?.index!==undefined){
    picked[action.index]=v;
    if(wall){changed=true;markFrame=frame}
   }else if(candidate&&!cover){
    const moved=S.move(candidate,frame,v);
    if(!moved)return;
    b=S.withParams(b,{center:S.parameter(moved).center})
   }
   draw()
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onwheel=e=>{e.preventDefault();magnify(zoom*(e.deltaY<0?1.25:.8),localPoint(e))};
  canvas.onpointerdown=e=>{
   if(loading||!image||action)return;
   const xy=localPoint(e),pt=native(xy);
   if(e.button===2||e.button===1)action={pan:xy,ox,oy};
   else if(e.button===0){
    if(pt[0]<0||pt[1]<0||pt[0]>s.width||pt[1]>s.height)return;
    if(moveDepth){
     const dist=v=>Math.hypot(v[0]-pt[0],v[1]-pt[1]);
     const target=b.air.camera.samples.reduce((a,c)=>dist(a)<dist(c)?a:c);
     if(dist(target)*zoom>22)return inform('请点击可见的橙色参照点。',true);
     $('spDepth').value=target[2];moveDepth=false;on($('spPickZ'),false);draw();return
    }
    const near=picked.findIndex(v=>Math.hypot(v[0]-pt[0],v[1]-pt[1])*zoom<11);
    if(!air&&frame===markFrame&&near>=0)action={index:near};
    else if(cover||wall&&picked.length<4){
     if(picked.length>=100)return;
     if(!picked.length)markFrame=frame;
     action={index:picked.length}
    }else if(candidate)action={};
    if(action)change(pt)
   }
   if(action){action.id=e.pointerId;canvas.setPointerCapture(e.pointerId)}
  };
  canvas.onpointermove=e=>{
   if(!action||action.id!==e.pointerId)return;
   const xy=localPoint(e);
   if(action.pan){ox=action.ox+xy[0]-action.pan[0];oy=action.oy+xy[1]-action.pan[1];draw()}
   else change(native(xy))
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{action=null};
  click('spCancel',closeDlg);
  click('spZoom',()=>magnify(zoom*1.8,[w/2,h/2]));
  click('spFit',()=>magnify(fit,[w/2,h/2]));
  if(!air){
   click('spPop',()=>{picked.pop();ready=false;if(wall&&frame!==markFrame)seek(markFrame);else draw()});
   click('spReset',()=>{picked=[];ready=false;markFrame=frame;draw()})
  }
  if(!cover){
   $('spSeek').oninput=e=>{moveDepth=false;if($('spPickZ'))on($('spPickZ'),false);seek(+e.target.value)};
   click('spRef',()=>{moveDepth=false;if($('spPickZ'))on($('spPickZ'),false);seek(wall?markFrame:b.air.camera.reference)});
   click('spCheck',()=>{moveDepth=false;if($('spPickZ'))on($('spPickZ'),false);if(candidate)bestView()});
   for(const el of root.querySelectorAll('.spOptions input'))el.oninput=()=>{
    if(el.id==='spRatio'||el.id==='spKeep')changed=true;
    draw()
   };
   if($('spPickZ'))click('spPickZ',()=>{
    moveDepth=!moveDepth;on($('spPickZ'),moveDepth);
    if(moveDepth&&frame!==b.air.camera.reference)seek(b.air.camera.reference);else draw()
   })
  }
  click('spApply',()=>{
   if(!candidate||!valid()||!active())return inform('图层、选区或原片已变化，未写入。',true);
   if(!A.valid(candidate,asset))return inform('有帧无法安全投影。请检查标尺，缩小字面或增加深度。',true);
   const next=candidate;
   closeDlg();apply(p,next,true)
  });
  seek(n0)
 }
 return {open,settings,stop}
})();
