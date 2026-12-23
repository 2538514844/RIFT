// Frame inspection is deliberately separate from the audio-clock transport.
// Precompose one bounded interval. Slow displays can stretch time, never drop a frame.
const AnchorReview=(()=>{
 let session=null;
 function stop(){
  if(!session)return;
  cancelAnimationFrame(session.raf);
  session.frames.length=0;
  session=null;
  if($('anchorReview'))$('dialog').replaceChildren()
 }
 async function open(p){
  if(session||toolPanel.pending||proposal||!$('shade').hidden)return;
  const owner=doc,assets=pool,b=p.source.anchor25;
  const bounds=b.v===3&&AnchorRender.bounds(g,p,assets);
  const aspect=bounds?bounds.w/bounds.h:undefined;
  const left=Math.max(p.start,0),right=Math.min(span(doc),p.start+p.d);
  const count=Math.min(right-left,6*FPS);
  if(count<1||f<left||f>=right||doc.hide[p.lane])return tell('请停在可见的锚点片段内');
  const first=clamp(f-Math.floor(count/2),left,right-count);
  dialog('逐帧试播 · '+(b.mode==='pin'?'悬空':'贴墙'),
   '<div id="anchorReview"><canvas id="arView" width="640" height="360"></canvas>'+
   '<div class="row ar-caption"><span id="arStatus" role="status"></span><span>360p · 静音 · 工程帧</span></div>'+
   '<input id="arSeek" type="range" aria-label="试播帧" min="0" step="1" value="0" max="'+(count-1)+'" disabled>'+
   '<div class="row ar-controls"><button class="subbtn" id="arPlay" disabled>准备中</button>'+
   '<button class="subbtn" id="arPrev" aria-label="上一帧" disabled>上帧</button>'+
   '<button class="subbtn" id="arNext" aria-label="下一帧" disabled>下帧</button>'+
   '<select id="arRate" aria-label="试播速度"><option value="1">原速</option><option value="0.5">0.5 ×</option>'+
   '<option value="0.25">0.25 ×</option></select>'+
   '<button class="accent" id="arLocate" disabled>定位到此帧</button></div></div>');
  const view=$('arView'),ctx=view.getContext('2d',{alpha:false});
  const job=session={frames:[],raf:0};
  const active=()=>session===job&&owner===doc&&assets===pool&&view===$('arView');
  const reader=createFrameReader(false,true);
  let at=0;
  function show(i){
   at=i;
   ctx.putImageData(job.frames[i],0,0);
   const frame=first+i,pose=AnchorRender.current(owner,frame,assets,b,aspect);
   view.dataset.frame=frame;
   $('arSeek').value=i;
   const reason=pose?pose.reason:b.mode==='pin'&&b.air?.card?'本帧字面不可见':'无同源轨迹';
   const fix=pose?.edited?' · 已手调':pose?.corrected?' · 修正过渡':'';
   set('arStatus',frame+' / '+(first+count-1)+(pose?' · 源帧 '+pose.frame:'')+fix+(reason?' · '+reason:''));
   $('arStatus').classList.toggle('warn',!!reason)
  }
  function pause(){
   cancelAnimationFrame(job.raf);job.raf=0;set('arPlay','播放')
  }
  function togglePlay(){
   if(job.raf){pause();return}
   if(at===count-1)show(0);
   let next=performance.now()+1000/FPS/Number($('arRate').value);
   function tick(time){
    if(!active())return;
    if(time>=next){
     show(at+1);
     if(at===count-1){pause();return}
     const interval=1000/FPS/Number($('arRate').value);
     next=Math.max(next+interval,time+interval*.5)
    }
    job.raf=requestAnimationFrame(tick)
   }
   set('arPlay','暂停');job.raf=requestAnimationFrame(tick)
  }
  try{
   const buffer=new OffscreenCanvas(view.width,view.height).getContext('2d',{alpha:false,willReadFrequently:true});
   if(!ctx||!buffer)throw Error('无法创建试播画布');
   set('arStatus','正在读取第 '+first+' 帧…');
   for(let i=0;i<count;i++){
    const n=first+i;
    const decoded=await reader.read(videoSources(owner,n,assets));
    if(!active())return;
    drawFrame(buffer,owner,n,assets,null,false,decoded,true);
    job.frames.push(buffer.getImageData(0,0,view.width,view.height));
    // The decoder's variable speed must never look like playback.
    if(!i)ctx.putImageData(job.frames[0],0,0);
    if(!i||i%6===5){
     set('arStatus','准备 '+first+' – '+(first+count-1)+' 帧 · '+(i+1)+' / '+count);
     await new Promise(resolve=>setTimeout(resolve,0));
     if(!active())return
    }
   }
   show(0);
   for(const el of $('anchorReview').querySelectorAll('button,input'))el.disabled=false;
   click('arPlay',togglePlay);
   click('arPrev',()=>{pause();show(Math.max(at-1,0))});
   click('arNext',()=>{pause();show(Math.min(at+1,count-1))});
   $('arSeek').oninput=e=>{pause();show(Number(e.target.value))};
   $('arRate').onchange=()=>{if(job.raf){pause();togglePlay()}};
   click('arLocate',()=>{
    closeDlg();go(first+at)
   });
   if(count>1)togglePlay();else $('arPlay').disabled=true
  }catch(error){
   if(active()){
    closeDlg();tell('试播未完成 · '+error.message)
   }
  }finally{
   try{await reader.close()}catch{if(active())tell('试播解码器已中断')}
  }
 }
 return {open,stop}
})();
