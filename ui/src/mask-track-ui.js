// Analyse source frames in a private reader. Do not mutate the project
// or share decoder canvases with playback while the user reviews a track.
const MaskTrackUI=(()=>{
 let active=null;
 const cancel=()=>{active=null;VideoMatteUI.cancel()};
 function block(p,mask){
  if(mask.track?.v===3)return '<div class="track-mask">'+VideoMatteUI.controls(p,mask)+
   '<div class="row shape-keys"><button id="clearTrack" class="subbtn">清除跟踪</button></div></div>';
  if(pool[p.source.asset].kind!=='video'||TimeMap.frozen(p.source))return '';
  const contour=VideoMatte.isTrack(mask.track);
  return '<div class="track-mask"><div class="row shape-keys">'+
   '<select id="trackDirection" aria-label="跟踪范围"><option value="both">双向</option><option value="later">向片尾</option><option value="earlier">向片头</option></select>'+
   (mask.track?'<button id="clearTrack" class="subbtn">清除跟踪</button>':'跟踪方向')+'</div>'+
   VideoMatteUI.controls(p,mask)+
   (contour?'':'<div class="row shape-keys"><button class="subbtn" id="maskTrack">快速跟踪</button>'+
    '<label><input id="trackPosition" type="checkbox"> 只跟位置</label></div>')+
   (mask.follow!=='clip'?'<p>使用「所在画面」启用主体跟踪。</p>':mask.track&&!contour?'<p>已跟踪 '+mask.track.samples.length+' 个源帧 · 可加形状帧修正</p>':'')+'</div>'
 }
 function bind(p){
  if(!$('trackDirection')&&!$('clearTrack'))return;
  VideoMatteUI.bind(p);
  if($('maskTrack'))click('maskTrack',()=>{if(MaskUI.active())start(p,$('trackDirection').value,$('trackPosition').checked)});
  if($('clearTrack'))click('clearTrack',()=>MaskUI.commit(p,MaskModel.withoutTrack(p.matte)))
 }
 function target(mask,w,h,sample,assets,project){
  const c=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  c.translate(w/2,h/2);
  const b=MaskModel.box(mask,MaskTrack.apply({x:0,y:0,w,h,rot:0},sample));
  Composite.stencil(c,{...mask,feather:0,expand:0},b,assets,project);
  return c
 }
 // A title can start the same transaction without giving up selection.
 function linked(p){
  if(!p?.source.mask||p.source.mask.invert||p.source.mask.track)return;
  start({...p,matte:MaskModel.sample(p.source.mask,f-p.start)},'both',false)
 }
 async function start(p,dir,positionOnly){
  if(p.matte?.track?.v===3||active||blocked(p.lane)||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source||
   f<p.start||f>=p.start+p.d||pool[p.source.asset]?.kind!=='video'||TimeMap.frozen(p.source))return;
  stop();
  if(doc.hide[p.lane])return tell('请先显示所选画面');
  if(p.matte.follow!=='clip')return tell('请先将蒙版跟随设为「所在画面」');
  const owner=doc,stamp=f,a=pool[p.source.asset],mask=p.matte,assets=pool;
  const frame=i=>TimeMap.frame(p.source,i,a),local=f-p.start,origin=frame(local);
  const unique=new Set();
  for(let i=dir==='later'?local:0;i<=(dir==='earlier'?local:p.d-1);i++)unique.add(frame(i));
  if(unique.size<2)return tell('所选范围内没有其他源帧');
  const earlier=[...unique].filter(n=>n<origin).sort((a,b)=>b-a);
  const later=[...unique].filter(n=>n>origin).sort((a,b)=>a-b);
  const k=448/Math.max(a.width,a.height),w=Math.max(16,Math.round(a.width*k)),h=Math.max(16,Math.round(a.height*k));
  const reader=createVideoReader(true),input=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const token=active={},live=()=>token===active&&owner===doc&&stamp===f&&!!$('trackProgress');
  const base=MaskTrack.at(mask.track,origin),samples=new Map([[origin,[origin,...base.slice(1)]]]);
  const stopped=[];
  dialog('跟踪蒙版内的主体','<div class="track-result"><canvas id="trackView" width="'+w+'" height="'+h+'"></canvas>'+
   '<progress id="trackProgress" max="'+unique.size+'" value="0"></progress>'+
   '<p id="trackHint">正在分析源帧…</p><div class="row"><button id="trackCancel" class="subbtn">取消</button>'+
   '<button class="accent" disabled id="trackApply">应用跟踪</button></div></div>');
  click('trackCancel',closeDlg);
  const view=$('trackView').getContext('2d');
  async function read(n){
   const image=await reader.read(a,n);
   input.drawImage(image,0,0,w,h);return input.getImageData(0,0,w,h)
  }
  function show(src,sample){
   view.putImageData(src,0,0);
   const c=target(mask,w,h,sample,assets,owner);
   c.resetTransform();c.globalCompositeOperation='source-in';c.fillStyle='#52ffcf';c.fillRect(0,0,w,h);
   view.globalAlpha=.42;view.drawImage(c.canvas,0,0);view.globalAlpha=1;
   $('trackProgress').value=samples.size;
   set('trackHint','源帧 '+sample[0]+' · 已跟踪 '+samples.size+' / '+unique.size)
  }
  try{
   const first=await read(origin);
   if(!live())return;
   show(first,base);
   const rgba=target(mask,w,h,base,assets,owner).getImageData(0,0,w,h).data;
   const alpha=new Uint8Array(w*h);
   for(let i=0;i<alpha.length;i++)alpha[i]=rgba[4*i+3];
   for(const indexes of [later,earlier]){
    if(!indexes.length)continue;
    const tracker=MaskTrack.tracker(first.data,alpha,w,h,positionOnly);
    let shown=performance.now();
    // Decode small reversed batches in ascending native order. The reader
    // remains sequential inside the batch, including for reverse playback.
    const size=indexes[0]<origin?12:1;
    direction:for(let j=0;j<indexes.length;j+=size){
     const chunk=indexes.slice(j,j+size),buffer=new Map();
     for(const n of [...chunk].sort((a,b)=>a-b)){
      buffer.set(n,await read(n));if(!live())return
     }
     for(const n of chunk){
      const src=buffer.get(n),fit=tracker.step(src.data);
      if(!fit){stopped.push(n);break direction}
      const sample=MaskTrack.encode(n,fit.matrix,w,h,base);
      if(!MaskTrack.valid({v:1,samples:[sample]})){stopped.push(n);break direction}
      samples.set(n,sample);
      if(performance.now()-shown>65||n===indexes.at(-1)){
       show(src,sample);shown=performance.now();
       await new Promise(resolve=>setTimeout(resolve,0));if(!live())return
      }
     }
    }
   }
   if(!live())return;
   if(samples.size<2)throw Error('目标丢失。请选择更清晰的主体或换一个起始帧');
   const count=samples.size;
   const from=earlier.at(-1)??origin,to=later.at(-1)??origin;
   for(const sample of mask.track?.samples||[])if(sample[0]<from||sample[0]>to)samples.set(sample[0],sample);
   const track={v:1,samples:[...samples.values()].sort((a,b)=>a[0]-b[0])};
   const report=stopped.length?'源帧 '+stopped.join('、')+' 失去目标，已停。仅保留可靠区段，超出范围保持边界位置。':'跟踪完成。位置按源帧保存，原形状帧仍可调整。';
   set('trackHint',report+' 本次 '+count+' / '+unique.size+' 帧。');
   $('trackApply').disabled=false;
   click('trackApply',()=>{
    if(!live()||blocked(p.lane)||toolPanel.pending)return;
    closeDlg();
    if(MaskUI.commit(p,{...mask,track}))tell('已应用 '+count+' 帧跟踪，可一次撤销')
   })
  }catch(e){if(live())set('trackHint',e.message+'。未修改蒙版。')}
  finally{try{await reader.close()}catch{}}
 }
 return {block,bind,cancel,linked,target}
})();
