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
 function open(p,initial){
  if(toolPanel.pending||blocked(p.lane))return;
  stop();
  if(f<p.start||f>=p.start+p.d)go(p.start);
  const frame=f,project=doc,assets=pool;
  const prior=MaskModel.sample(p.source.mask,frame-p.start);
  let mask=structuredClone(prior&&(initial==='paint'||prior.kind==='polygon'&&initial!=='fore')?prior:MaskModel.create('polygon'));
  // The held shape can reference the stored first/last key. Detach it from
  // the timeline before mutating vertex arrays and recording a new key.
  if(mask.frames)mask.frames=structuredClone(mask.frames);
  let source,tool=initial,selected=-1,drag,zoom=1,seeds=[],pixels;
  const past=[],future=[];
  dialog('主体蒙版 · '+frame+' 帧',
   '<div class="row pen-bar">'+(mask.kind==='polygon'?'<button id="penMode">钢笔</button><button id="deleteNode">删点</button>':'')+
    (initial==='fore'?'<button id="foreMode">前景 ＋</button><button id="backMode">背景 −</button>':'')+
    '<button id="paintMode">涂抹</button><button id="eraseMode">擦除</button>'+
    '<label>笔径 <input id="brushSize" type="number" min="1" max="640" value="44"> px</label>'+
    '<button id="penZoom" title="放大后滚动查看细节">1×</button><button id="penUndo">撤销</button><button id="penRedo">重做</button></div>'+
   '<div id="penView"><canvas id="penCanvas" width="960" height="540" aria-label="轮廓和画笔编辑"></canvas></div>'+
   '<div class="row pen-foot"><span class="dim" id="penHint">正在读取当前源帧…</span>'+
    '<button id="penCancel">取消</button><button id="penApply" class="accent" disabled>应用蒙版</button></div>');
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
   Composite.stencil(matte,mask,box,assets,project);
   matte.save();matte.resetTransform();matte.globalCompositeOperation=mask.invert?'source-out':'source-in';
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
   if(tool==='fore'||tool==='back')for(const [x,y,fg] of seeds){
    const pos=penPoint([x,y]);
    ctx.fillStyle=fg?'#5affcc':'#ff735f';ctx.strokeStyle='#101115';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.arc(...pos,7,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.fillStyle='#11151b';ctx.font='bold 14px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(fg?'+':'−',...pos)
   }
   for(const id of ['pen','paint','erase','fore','back'])if($(id+'Mode'))on($(id+'Mode'),tool===id);
   if($('deleteNode'))$('deleteNode').disabled=selected<0;
   $('penUndo').disabled=!past.length;$('penRedo').disabled=!future.length;
   $('penApply').disabled=!MaskModel.valid(mask,project,MaskModel.references(project));
   set('penHint',tool==='fore'||tool==='back'?'本机颜色模型与图割 · 点主体内不同颜色，背景点排除误选。可继续用画笔修正。':tool==='pen'?(mask.points?.length||0)+' 点 · 点空白加点，点边插点，拖动移点，右键删点。':'绿色为保留区，拖动画笔修正，松手后可撤销。')
  }
  function predict(point){
   const w=Math.min(512,Math.max(16,Math.round(512*box.w/Math.max(box.w,box.h))));
   const h=Math.min(512,Math.max(16,Math.round(512*box.h/Math.max(box.w,box.h))));
   if(!pixels){
    const src=source.getContext('2d').getImageData(0,0,width,height).data;
    pixels=new Uint8ClampedArray(w*h*4);
    const origin=penPoint([0,0]),ex=penPoint([1,0]),ey=penPoint([0,1]);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const x=(i+.5)/w,y=(j+.5)/h;
     const sx=Math.floor(origin[0]+(ex[0]-origin[0])*x+(ey[0]-origin[0])*y);
     const sy=Math.floor(origin[1]+(ex[1]-origin[1])*x+(ey[1]-origin[1])*y);
     if(sx<0||sy<0||sx>=width||sy>=height)continue;
     const k=(sy*width+sx)*4;
     pixels.set(src.subarray(k,k+4),(j*w+i)*4)
    }
   }
   const next=seeds.concat([[...point,tool==='fore']]);
   const region=LocalCut.fit(pixels,w,h,next);
   if(!region.runs.length)throw Error('未找到主体，请换一个前景点');
   mask.region=region;seeds=next
  }
  function record(before,oldSeeds=seeds){
   if(JSON.stringify(before)===JSON.stringify(mask))return;
   past.push({mask:before,seeds:oldSeeds});if(past.length>40)past.shift();future.length=0
  }
  function undo(from,to){
   if(drag||!from.length)return;
   to.push({mask,seeds});({mask,seeds}=from.pop());selected=-1;draw()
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
   if(!source||drag||e.button!==0)return;
   const pos=local(e),point=maskPoint(pos);
   const before=structuredClone(mask);
   if(tool==='fore'||tool==='back'){
    const oldSeeds=seeds;
    try{predict(point);record(before,oldSeeds);draw()}
    catch(err){set('penHint',err.message+'。仍可改用钢笔或画笔。')}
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
   if(tool==='pen')mask.points[selected]=pt;
   else{
    const points=mask.strokes.at(-1).points;
    if(points.length>=4096)return;
    const last=points.at(-1);
    if(Math.hypot((last[0]-pt[0])*box.w,(last[1]-pt[1])*box.h)<1)return;
    points.push(pt)
   }
   draw()
  };
  el.onpointerup=e=>{
   if(!drag||e.pointerId!==drag.id)return;
   record(drag.before);drag=null;draw()
  };
  el.onpointercancel=el.onlostpointercapture=()=>{
   if(!drag)return;
   mask=drag.before;drag=null;selected=-1;draw()
  };
  for(const id of ['pen','paint','erase','fore','back'])if($(id+'Mode'))click(id+'Mode',()=>{tool=id;selected=-1;draw()});
  if($('deleteNode'))click('deleteNode',remove);
  click('penZoom',()=>{
   zoom=zoom===1?2:zoom===2?4:1;el.style.width=zoom*100+'%';set('penZoom',zoom+'×');draw()
  });
  click('penUndo',()=>undo(past,future));click('penRedo',()=>undo(future,past));
  click('penCancel',closeDlg);
  click('penApply',()=>{
   if(drag||!source||project!==doc||frame!==f)return;
   closeDlg();
   if(MaskUI.choose(p)){
    if(!MaskUI.commit({...p,matte:prior},mask))MaskUI.open(p);
    $('inspector').scrollTop=0
   }
  });
  sourceFrame(p,project,frame,assets).then(img=>{
   if(!el.isConnected||$('shade').hidden)return;
   source=img;draw()
  }).catch(()=>{if(el.isConnected)set('penHint','无法读取这帧，请换一个位置重试')})
 }
 return {open}
})();
