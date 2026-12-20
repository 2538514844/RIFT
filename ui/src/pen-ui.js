// Edit an isolated source frame. Guides and tint stay in this temporary canvas.
const PenUI=(()=>{
 const width=960,height=540;
 async function sourceFrame(p,project,frame,assets){
  const source=new OffscreenCanvas(width,height),ctx=source.getContext('2d',{willReadFrequently:true});
  const main=p.lane==='v',asset=assets[p.source.asset],slot=main?'main':p.lane;
  const reader=createFrameReader();
  try{
   const img=asset.kind==='video'?(await reader.read([{slot,asset,frame:TimeMap.frame(p.source,frame-p.start,asset)}]))[slot]:asset.img;
   const box=main?mainBox(project,frame,assets):overlayBox(project,frame,assets,p);
   ctx.setTransform(.5,0,0,.5,width/2,height/2);
   drawPicture(ctx,img,{...box,opacity:100});
   return source
  }finally{await reader.close()}
 }
 function open(p,initial,applyTo){
  if(toolPanel.pending||blocked(p.lane))return;
  stop();
  if(f<p.start||f>=p.start+p.d)go(p.start);
  const frame=f,project=doc,assets=pool;
  const prior=MaskModel.sample(p.source.mask,frame-p.start);
  const correcting=VideoMatte.isTrack(prior?.track)&&!applyTo;
  if(correcting&&prior.track.v===3&&['fore','auto','box','pick'].includes(initial)){
   if(PrecisionBridge.local)return PrecisionUI.open(p,true);
   initial='paint'
  }
  if(correcting&&prior.follow!=='clip')return tell('请先将蒙版跟随设为「所在画面」');
  const guided=initial==='pick'||initial==='fore'&&prior?.region?.w*prior?.region?.h>262144||
   correcting&&['fore','auto','box'].includes(initial);
  const smart=guided||['auto','box','fore'].includes(initial);
  // A static native alpha can still be painted. A new small-model selection
  // starts independently, since that model can only consume binary runs.
  const keep=prior&&(!smart||prior.region?.alpha===undefined)&&
   (initial==='paint'||prior.kind==='polygon'&&(!smart||prior.region&&(initial==='fore'||guided)));
  let mask=structuredClone(correcting?MaskModel.withoutTrack(pictureMask(p,frame,assets)):keep?prior:MaskModel.create('polygon'));
  if(correcting){delete mask.frames;delete mask.phase;mask.invert=false}
  // The held shape can reference the stored first/last key. Detach it from
  // the timeline before mutating vertex arrays and recording a new key.
  if(mask.frames)mask.frames=structuredClone(mask.frames);
  let source,tool=initial==='auto'||guided?'fore':initial,selected=-1,drag,zoom=1,seeds=[],pixels,busy=false;
  let refining=!!mask.region,choices=[],choice=0;
  const past=[],future=[];
  dialog('主体蒙版 · '+frame+' 帧',
   '<div class="row pen-bar">'+(mask.kind==='polygon'?'<button id="penMode">钢笔</button><button id="deleteNode">删点</button>':'')+
    (guided?'<button id="foreMode">指定 / 补选 ＋</button><button id="backMode">排除 −</button><button id="pickAgain">重新指定</button><label><input id="pickFocus" type="checkbox" style="width:auto"> 小目标</label>':
     smart?'<button id="penAuto">整图识别</button><button hidden id="penOther">切换主体</button><button id="boxMode">框选主体</button><button id="foreMode">前景 ＋</button><button id="backMode">背景 −</button>':'')+
    '<button id="paintMode">涂抹</button><button id="eraseMode">擦除</button>'+
    '<label>笔径 <input id="brushSize" type="number" min="1" max="640" value="44"> px</label>'+
    '<button id="penZoom" title="放大后滚动查看细节">1×</button><button id="penUndo">撤销</button><button id="penRedo">重做</button></div>'+
   '<div id="penView"><canvas id="penCanvas" width="960" height="540" aria-label="轮廓和画笔编辑"></canvas></div>'+
   '<div class="row pen-foot"><span class="dim" id="penHint">正在读取当前源帧…</span>'+
    '<button id="penCancel">取消</button><button id="penApply" class="accent" disabled>'+(applyTo?'提取并绑定':correcting?'锁定此帧':'应用蒙版')+'</button></div>');
  const el=$('penCanvas'),ctx=el.getContext('2d'),matte=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
  const box=maskBox(project,frame,assets,p,mask);
  const penPoint=([u,v])=>{
   const pt=Geometry.point(box,(u-.5)*box.w,(v-.5)*box.h);
   return [width/2+pt.x/2,height/2+pt.y/2]
  };
  const maskPoint=([x,y])=>{
   const v=Geometry.local(box,x*2-960,y*2-540);
   return [v.x/box.w+.5,v.y/box.h+.5].map(n=>clamp(Math.round(n*1e5)/1e5,-8,9))
  };
  function local(e){
   const b=el.getBoundingClientRect();
   return [(e.clientX-b.left)*width/b.width,(e.clientY-b.top)*height/b.height]
  }
  function draw(){
   if(!source||!el.isConnected)return;
   ctx.fillStyle='#0d0f15';ctx.fillRect(0,0,width,height);ctx.drawImage(source,0,0);
   matte.resetTransform();matte.clearRect(0,0,width,height);
   matte.setTransform(.5,0,0,.5,width/2,height/2);
   // The isolated source is already positioned in the project frame.
   // Use the same intersection, inversion and feather as the final image.
   Composite.paint(matte,source,{x:0,y:0,w:1920,h:1080,opacity:100,rot:0},[{mask,box}],assets,project);
   matte.save();matte.resetTransform();matte.globalCompositeOperation='source-in';
   matte.fillStyle='#40ffcd';matte.fillRect(0,0,width,height);matte.restore();
   ctx.globalAlpha=.32;ctx.drawImage(matte.canvas,0,0);ctx.globalAlpha=1;
   if(tool==='pen'&&mask.points?.length){
    const points=mask.points.map(penPoint);
    ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(p=>ctx.lineTo(...p));ctx.closePath();
    ctx.strokeStyle='#7bffde';ctx.lineWidth=1.6/zoom;ctx.stroke();
    for(const [i,p] of points.entries()){
     ctx.beginPath();ctx.arc(...p,(i===selected?6:4.5)/zoom,0,Math.PI*2);
     ctx.fillStyle=i===selected?'#ff8b74':'#78ffe1';ctx.fill();ctx.strokeStyle='#101418';ctx.stroke()
    }
   }
   if(drag?.trace){
    const points=drag.trace.map(penPoint),[x,y]=points[0],[u,v]=points.at(-1);
    ctx.save();ctx.strokeStyle=tool==='back'?'#ff8b74':'#5affcc';ctx.lineWidth=3/zoom;
    if(tool==='box'){ctx.setLineDash([6,3]);ctx.strokeRect(x,y,u-x,v-y)}
    else{ctx.beginPath();ctx.moveTo(x,y);points.forEach(pt=>ctx.lineTo(...pt));ctx.stroke()}
    ctx.restore()
   }
   if(tool==='fore'||tool==='back')for(const [x,y,fg] of seeds){
    const pos=penPoint([x,y]);
    ctx.fillStyle=fg?'#5affcc':'#ff735f';ctx.strokeStyle='#101115';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.arc(...pos,7,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.fillStyle='#11151b';ctx.font='bold 14px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(fg?'+':'−',...pos)
   }
   for(const id of ['pen','paint','erase','fore','back','box'])if($(id+'Mode'))on($(id+'Mode'),tool===id);
   for(const button of all('.pen-bar button'))button.disabled=busy;
   if($('penOther')){
    toggle('penOther',choices.length>1);
    if(choices.length>1)set('penOther','换成'+choices[1-choice].name+'选区')
   }
   if($('deleteNode'))$('deleteNode').disabled=busy||selected<0;
   $('penUndo').disabled=busy||!past.length;$('penRedo').disabled=busy||!future.length;
   $('penApply').disabled=busy||!MaskModel.valid(mask,project,MaskModel.references(project));
   const waiting=assets[p.source.asset].kind==='video'?'正在识别主体 · 本机分析画面与相邻帧…':'本机 U²-Netp 正在识别主体…';
   set('penHint',busy?(guided?'正在本机识别指定主体…':waiting):guided&&['fore','back'].includes(tool)?
    '左键点人物或漏选部位，右键排除。选错可重新指定。小目标可勾选后重选。':tool==='box'?'拖框包住目标，四周稍留背景。松手后用图割找轮廓。':
    tool==='fore'||tool==='back'?'本机图割 · 点按或连续划过不同颜色，前景补选，背景排除。绿色为保留区域。':tool==='pen'?(mask.points?.length||0)+' 点 · 点空白加点，点边插点，拖动移点，右键删点。':'绿色为保留区，拖动画笔修正，松手后可撤销。')
  }
  const limit=guided?960:512;
  const w=mask.region?.w||Math.min(limit,Math.max(16,Math.round(limit*box.w/Math.max(box.w,box.h))));
  const h=mask.region?.h||Math.min(limit,Math.max(16,Math.round(limit*box.h/Math.max(box.w,box.h))));
  function sample(view){
    const src=view.getImageData(0,0,width,height).data;
    const pixels=new Uint8ClampedArray(w*h*4);
    const origin=penPoint([0,0]),ex=penPoint([1,0]),ey=penPoint([0,1]);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const x=(i+.5)/w,y=(j+.5)/h;
     const sx=Math.floor(origin[0]+(ex[0]-origin[0])*x+(ey[0]-origin[0])*y);
     const sy=Math.floor(origin[1]+(ex[1]-origin[1])*x+(ey[1]-origin[1])*y);
     if(sx<0||sy<0||sx>=width||sy>=height)continue;
     const k=(sy*width+sx)*4;
     pixels.set(src.subarray(k,k+4),(j*w+i)*4)
    }
    return pixels
  }
  function readPixels(){
   return pixels??=sample(source.getContext('2d'))
  }
  async function moving(){
   const a=assets[p.source.asset];
   if(a.kind!=='video'||w*h>262144)return;
   const origin=TimeMap.frame(p.source,frame-p.start,a);
   const indexes=MotionCut.neighbours(TimeMap.count(a),a.fps||FPS,origin);
   if(indexes.length<2)return;
   // Freeze and speed changes still refer to the original source frame.
   // Apply one constant framing to every observation, ignoring camera keys.
   const rect=p.lane==='v'?mainBox(project,frame,assets):overlayBox(project,frame,assets,p);
   const view=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
   view.setTransform(.5,0,0,.5,width/2,height/2);
   const reader=createVideoReader(),near=[];
   try{
    for(const n of indexes){
     const img=await reader.read(a,n);
     if(!el.isConnected||project!==doc)return;
     view.clearRect(-width,-height,width*2,height*2);
     drawPicture(view,img,{...rect,opacity:100});near.push(sample(view))
    }
   }finally{await reader.close()}
   if(el.isConnected&&project===doc)return SubjectUI.segment(pixels,w,h,{near})
  }
  async function auto(){
   if(!source||busy||drag)return;
   const before=structuredClone(mask),priorMode=refining,old=seeds,previous={choices,choice};
   busy=true;draw();
   let problem;
   try{
    const still=SubjectUI.infer(readPixels(),w,h).then(map=>{
     if(el.isConnected&&project===doc)return SubjectUI.segment(pixels,w,h,{map})
    });
    const [image,motion]=await Promise.allSettled([still,moving()]);
    if(!el.isConnected||project!==doc)return;
    const results=MotionCut.rank(image.value,motion.value);
    if(!results.length)throw image.reason||motion.reason||Error('没有可靠轮廓');
    choices=results;choice=0;mask.region=choices[0].region;
    seeds=[];refining=true;tool='fore';record(before,old,priorMode,previous)
   }catch(err){
    tool='box';problem=err.message+'。可拖框或划选主体。'
   }finally{
    busy=false;
    if(el.isConnected){draw();if(problem)set('penHint',problem)}
   }
  }
  function predict(trace){
   readPixels();
   if(tool==='box'){
    const [x,y]=trace[0],[u,v]=trace.at(-1);
    const bounds=[Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)].map(q=>clamp(q,0,1));
    mask.region=LocalCut.suggest(pixels,w,h,bounds);
    seeds=[];refining=true;tool='fore';return
   }
   const samples=trace.length<=48?trace:Array.from({length:48},(_,i)=>trace[Math.round(i*(trace.length-1)/47)]);
   const next=seeds.concat(samples.map(point=>[...point,tool==='fore']));
   const region=refining?LocalCut.correct(pixels,mask.region,samples,tool==='fore'):LocalCut.fit(pixels,w,h,next);
   if(!region.runs.length)throw Error('未找到主体，请换一个前景点');
   mask.region=region;seeds=refining?[]:next;
   if(seeds.length>=48){seeds=[];refining=true}
  }
  function record(before,oldSeeds=seeds,oldMode=refining,previous={choices,choice}){
   if(JSON.stringify(before)===JSON.stringify(mask)&&oldMode===refining&&oldSeeds===seeds)return;
   past.push({mask:before,seeds:oldSeeds,refining:oldMode,...previous});if(past.length>40)past.shift();future.length=0
  }
  function undo(from,to){
   if(drag||!from.length)return;
   to.push({mask,seeds,refining,choices,choice});({mask,seeds,refining,choices,choice}=from.pop());selected=-1;draw()
  }
  function remove(){
   if(selected<0||drag)return;
   if(mask.frames&&mask.points.length<=3)return tell('形状动画至少保留三个点');
   const before=structuredClone(mask),n=mask.points.length;
   for(const q of mask.frames||[])if(q.shape.points?.length===n)q.shape.points.splice(selected,1);
   mask.points.splice(selected,1);selected=-1;record(before);draw()
  }
  function nearest(x,y){
   return (mask.points||[]).map((p,i)=>{
    const [a,b]=penPoint(p);return {i,d:Math.hypot(x-a,y-b)}
   }).filter(v=>v.d<=10/zoom).sort((a,b)=>a.d-b.d)[0]?.i??-1
  }
  function insert(x,y,point){
   const n=mask.points.length;
   if(n>=1024)return -1;
   let index=n,distance=7/zoom,ratio=.5;
   if(n>=3)for(let i=0;i<n;i++){
    const [ax,ay]=penPoint(mask.points[i]),[bx,by]=penPoint(mask.points[(i+1)%n]);
    const dx=bx-ax,dy=by-ay,u=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
    const d=Math.hypot(x-ax-dx*u,y-ay-dy*u);
    if(d<distance){index=i+1;distance=d;ratio=u}
   }
   for(const q of mask.frames||[]){
    const pts=q.shape.points;
    if(!n||pts?.length!==n)continue;
    const a=pts[index-1],b=pts[index%n];
    pts.splice(index,0,a.map((v,k)=>v+(b[k]-v)*ratio))
   }
   mask.points.splice(index,0,point);return index
  }
  el.oncontextmenu=e=>{
   e.preventDefault();if(tool!=='pen')return;
   selected=nearest(...local(e));remove()
  };
  el.onpointerdown=e=>{
   const negative=e.button===2&&guided&&(tool==='fore'||tool==='back');
   if(!source||busy||drag||e.button!==0&&!negative)return;
   const pos=local(e),point=maskPoint(pos);
   const before=structuredClone(mask);
   if(tool==='fore'||tool==='back'||tool==='box'){
    drag={id:e.pointerId,before,trace:[point],negative};el.setPointerCapture(e.pointerId);
    return
   }
   if(tool==='pen'){
    selected=nearest(...pos);
    if(selected<0)selected=insert(...pos,point);
    if(selected<0)return tell('单个轮廓最多 1024 点')
   }else{
    if(mask.strokes?.length>=512)return tell('画笔已达 512 笔');
    const size=$('brushSize').valueAsNumber;
    if(!(size>=1&&size<=640))return tell('笔径范围 1 到 640 像素');
    (mask.strokes??=[]).push({size,erase:tool==='erase',points:[point]})
   }
   drag={id:e.pointerId,before};el.setPointerCapture(e.pointerId);draw()
  };
  el.onpointermove=e=>{
   if(!drag||e.pointerId!==drag.id)return;
   const pt=maskPoint(local(e));
   if(drag.trace){
    const last=drag.trace.at(-1);
    if(tool==='box')drag.trace[1]=pt;
    else if(Math.hypot((last[0]-pt[0])*w,(last[1]-pt[1])*h)>=4&&drag.trace.length<512)drag.trace.push(pt)
   }else if(tool==='pen')mask.points[selected]=pt;
   else{
    const points=mask.strokes.at(-1).points;
    if(points.length>=4096)return;
    const last=points.at(-1);
    if(Math.hypot((last[0]-pt[0])*box.w,(last[1]-pt[1])*box.h)<1)return;
    points.push(pt)
   }
   draw()
  };
  el.onpointerup=async e=>{
   if(!drag||e.pointerId!==drag.id)return;
   const {before,trace,negative}=drag;drag=null;
   if(trace){
    const old=seeds,priorMode=refining;
    if(tool==='box')trace[1]=maskPoint(local(e));
    try{
     if(guided){
      const fg=!negative&&tool==='fore';
      if(!fg&&!mask.region?.runs.length)throw Error('请先点选要保留的人物');
      if(trace.some(p=>p.some(v=>v<0||v>1)))throw Error('请在画面范围内选点');
      const batch=trace.filter((_,i)=>i%Math.ceil(trace.length/8)===0);
      const prompts=seeds.concat(batch.map(p=>[...p,fg])).slice(-48);
      busy=true;draw();
      const region=await SubjectUI.prompt(readPixels(),w,h,prompts,mask.region,$('pickFocus').checked);
      if(!el.isConnected||project!==doc)return;
      if(region.runs.length<4)throw Error('未找到完整主体，请换一个点');
      busy=false;mask.region=region;seeds=prompts;refining=true
     }else predict(trace);
     record(before,old,priorMode)
    }catch(err){
     busy=false;if(!el.isConnected)return;
     draw();set('penHint',err.message+'。仍可改用钢笔或画笔。');return
    }
   }else record(before);
   draw()
  };
  el.onpointercancel=el.onlostpointercapture=()=>{
   if(!drag)return;
   mask=drag.before;drag=null;selected=-1;draw()
  };
  for(const id of ['pen','paint','erase','fore','back','box'])if($(id+'Mode'))click(id+'Mode',()=>{tool=id;selected=-1;draw()});
  if($('penAuto'))click('penAuto',auto);
  if(guided)click('pickAgain',()=>{
   if(busy||drag)return;
   const before=structuredClone(mask),old=seeds,mode=refining;
   delete mask.region;delete mask.strokes;mask.points=[];selected=-1;seeds=[];tool='fore';refining=false;
   record(before,old,mode);draw()
  });
  if($('penOther'))click('penOther',()=>{
   if(busy||drag||choices.length<2)return;
   const before=structuredClone(mask),priorMode=refining,old=seeds,previous={choices,choice};
   choice=1-choice;mask.region=choices[choice].region;
   seeds=[];refining=true;tool='fore';record(before,old,priorMode,previous);draw()
  });
  if($('deleteNode'))click('deleteNode',remove);
  click('penZoom',()=>{
   zoom=zoom===1?2:zoom===2?4:1;el.style.width=zoom*100+'%';set('penZoom',zoom+'×');draw()
  });
  click('penUndo',()=>undo(past,future));click('penRedo',()=>undo(future,past));
  click('penCancel',closeDlg);
  click('penApply',()=>{
   if(busy||drag||!source||project!==doc||frame!==f)return;
   if(applyTo)return applyTo(mask);
   if(correcting)return VideoMatteUI.correct(p,mask);
   closeDlg();
   if(MaskUI.choose(p)){
    if(!MaskUI.commit({...p,matte:prior},mask))MaskUI.open(p);
    $('inspector').scrollTop=0
   }
  });
  sourceFrame(p,project,frame,assets).then(img=>{
   if(!el.isConnected||$('shade').hidden)return;
   source=img;draw();if(initial==='auto')auto()
  }).catch(()=>{if(el.isConnected)set('penHint','无法读取这帧，请换一个位置重试')})
 }
 return {open}
})();
