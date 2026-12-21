// The worker owns inference only. Staged contours are previewed against the
// source and become project data in a single undoable commit.
const VideoMatteUI=(()=>{
 const VM=VideoMatte;
 const names={anchor:'已指定',auto:'已分割',review:'待复核',lost:'丢失 · 透明',found:'重新找到',hidden:'手动隐藏'};
 const frameOf=(p,i)=>pool[p.source.asset].kind==='image'?0:TimeMap.frame(p.source,i,pool[p.source.asset]);
 const current=p=>frameOf(p,f-p.start);
 let job;
 function cancel(){
  job?.session.close();job=null
 }
 function controls(p,mask){
  const tracked=VM.isTrack(mask.track),high=mask.track?.v===3;
  const interval='<select id="videoRange" aria-label="逐帧跟踪长度"><option value="0">所选方向全段</option>'+
   [15,30,90,150].map(n=>'<option value="'+n+'" '+(n===30&&p.d>180?'selected':'')+'>每侧 '+n+' 帧</option>').join('')+'</select>';
  const main=high?'<p>原片透明层 · '+mask.track.w+' × '+mask.track.h+'</p>'+
   '<div class="row shape-keys"><button id="precisionEdit" class="subbtn">智能精修与附属物</button></div>'+
   (PrecisionBridge.local?'<div class="row shape-keys"><button class="subbtn" id="precisionFix">重新框选</button><button class="subbtn" id="precisionContinue">从此帧继续</button></div>':
   '<p>可涂抹纠正此帧。重新框选或续算请打开 RIFT-Local.exe。</p>'):
   '<div class="row shape-keys"><button class="subbtn" id="videoTrack">'+(tracked?'从此帧继续':'逐帧跟踪')+'</button>'+interval+'</div>';
  if(!tracked)return main+'<p>人物动作选逐帧跟踪。整块平移、旋转可用快速跟踪。</p>';
  const sample=VM.at(mask.track,current(p));
  const review=mask.track.samples.filter(s=>['review','lost','found'].includes(s[1]));
  return main+'<div class="row shape-keys"><button class="subbtn" id="correctFrame">纠正此帧</button>'+
   '<button class="subbtn" id="hideFrame" title="不显示此源帧的人物，重新跟踪时保留">此帧隐藏</button></div>'+
   '<div class="row shape-keys"><button id="reviewPrev" class="subbtn">上一处</button>'+
   '<button id="reviewNext" class="subbtn">下一处复核</button></div>'+
   '<p><span id="contourState">'+(names[sample?.[1]]||'未分析 · 透明')+'</span> · '+review.length+' 帧需检查。纠正后从此帧继续，到其他手工帧为止。</p>'
 }
 function sync(p){
  if($('contourState')&&VM.isTrack(p?.matte.track))
   set('contourState',names[VM.at(p.matte.track,current(p))?.[1]]||'未分析 · 透明')
 }
 function navigate(p,dir){
  const track=p.source.mask.track;
  for(let k=1;k<=p.d;k++){
   const i=(f-p.start+k*dir+p.d)%p.d;
   const s=VM.at(track,frameOf(p,i));
   if(['lost','review','found'].includes(s?.[1])){go(p.start+i);return}
  }
  tell('当前片段没有待复核帧')
 }
 function bind(p){
  if($('precisionEdit'))click('precisionEdit',()=>PrecisionUI.open(p,true,false,true));
  if($('videoTrack'))click('videoTrack',()=>start(p,$('trackDirection').value,+$('videoRange').value));
  if($('precisionFix')){
   click('precisionFix',()=>PrecisionUI.open(p,true));
   click('precisionContinue',()=>PrecisionUI.open(p,true,true))
  }
  if(!$('correctFrame'))return;
  click('correctFrame',()=>PenUI.open(p,p.matte.track.v===3?'paint':'pick'));
  click('hideFrame',()=>correct(p,null));
  click('reviewPrev',()=>navigate(p,-1));click('reviewNext',()=>navigate(p,1))
 }
 function raster(mask,w,h,pose,high=false){
  const target=MaskTrackUI.target({...mask,invert:false},w,h,pose,pool,doc);
  const rgba=target.getImageData(0,0,w,h).data,alpha=new Uint8Array(w*h);
  for(let i=0;i<alpha.length;i++)alpha[i]=high?rgba[4*i+3]:rgba[4*i+3]>=128?1:0;
  if(high)return {alpha:VM.packAlpha(alpha)};
  return LocalCut.region(w,h,alpha)
 }
 function correct(p,edit){
  const base=p.source.mask,track=base.track,n=current(p);
  if(!VM.isTrack(track)||blocked(p.lane)||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source)return;
  if(base.follow!=='clip')return tell('请先将蒙版跟随设为「所在画面」');
  const raw=edit?raster({...edit,x:0,y:0,w:100,h:100,rot:0},track.w,track.h,[n,0,0,1,0],track.v===3):null;
  const code=edit?(raw.alpha??VM.pack(raw.runs)):'';
  if(edit&&!code)return tell('轮廓为空，请重新指定或使用「此帧隐藏」');
  const sample=edit?[n,'anchor',100,code]:[n,'hidden',0,''];
  if($('penView'))closeDlg();
  let next=VM.replace(track,[sample]);
  if(track.refine&&VM.at(track,n)){
   const r=track.refine,frame=MatteRecipe.frame(r,n);
   let updated;
   try{updated=MatteRecipe.correct(track,r,frame,edit?code:null)}
   catch(e){return tell(e.message)}
   if(updated===frame)return tell('此帧轮廓未变化');
   next.samples=next.samples.map(s=>s[0]===n?MatteRecipe.output(track,r,updated):s);
   next.refine=MatteRecipe.change(r,new Map([[n,updated]]))
  }
  const region=edit&&track.v===3?VM.region(next,n):base.region;
  if(MaskUI.choose(p)&&MaskUI.commit({...p,matte:base},{...base,region,track:next}))
   tell(edit?'已锁定此帧轮廓。点「从此帧继续」更新邻帧':'已将此源帧设为透明')
 }
 function stage(p,dir,range){
  const a=pool[p.source.asset],t=f-p.start,n=current(p),mask=p.matte;
  const old=mask.track?.v===2?mask.track:null;
  const k=768/Math.max(a.width,a.height);
  const w=old?.w||Math.max(16,Math.round(a.width*k)),h=old?.h||Math.max(16,Math.round(a.height*k));
  const base=old?VM.region(old,n):raster(mask,w,h,MaskTrack.at(mask.track,n));
  if(!base.runs.length)throw Error('此帧没有可见主体，请先纠正此帧或重新指定人物');
  const track=old||{v:2,w,h,samples:[]};
  const from=dir==='later'?t:Math.max(0,t-(range||p.d)),to=dir==='earlier'?t:Math.min(p.d-1,t+(range||p.d));
  const frames=new Map([[n,t]]);
  for(let i=from;i<=to;i++)if(!frames.has(frameOf(p,i)))frames.set(frameOf(p,i),i);
  const groups=VM.interval(track,n,frames.keys());
  const count=groups[0].length+groups[1].length+1;
  if(count<2)throw Error('范围内没有其他可更新的源帧，可能已到手工帧');
  return {a,base,track,groups,count,n,frames,old}
 }
 function start(p,dir='both',range=0){
  if(p.matte?.track?.v===3||job||toolPanel.pending||blocked(p.lane)||EditModel.item(doc,p)?.source!==p.source||
    !p.matte||f<p.start||f>=p.start+p.d||TimeMap.frozen(p.source)||pool[p.source.asset]?.kind!=='video')return;
  if(p.matte.follow!=='clip'||doc.hide[p.lane])return tell('请显示画面，并将蒙版跟随设为「所在画面」');
  stop();
  let plan;
  try{plan=stage(p,dir,range)}catch(e){return tell(e.message)}
  const {a,base,track,groups,count,n,frames,old}=plan,{w,h}=track,owner=doc,stamp=f;
  const token=job={session:SubjectUI.session()},live=()=>job===token&&owner===doc&&stamp===f&&!!$('trackProgress');
  const draft=new Map([[n,[n,'anchor',100,VM.pack(base.runs)]]]);
  let stopEarly=false,serial=0;
  dialog('逐帧跟踪 · 本机视频分割','<div class="track-result video-result"><canvas id="trackView" width="'+w+'" height="'+h+'"></canvas>'+
   '<progress id="trackProgress" max="'+count+'" value="1"></progress>'+
   '<input id="videoReview" aria-label="检查逐帧轮廓" type="range" min="0" max="0" value="0" hidden>'+
   '<p id="trackHint">正在加载本机模型…</p><p id="videoHint">只显示人物原始轮廓。未分析或丢失的帧透明。'+
   (!old?'应用后以新轮廓替换原形状和轨迹，可一次撤销。':'保留其他手工帧，未重算区间沿用已有结果。')+'</p>'+
   '<div class="row"><button id="trackCancel" class="subbtn">取消</button><button id="trackPause" disabled>停下检查</button>'+
   '<button class="accent" disabled id="trackApply">应用跟踪</button></div></div>');
  click('trackCancel',closeDlg);
  click('trackPause',()=>{stopEarly=true;$('trackPause').disabled=true;set('videoHint','处理完当前帧后停止')});
  const view=$('trackView').getContext('2d',{willReadFrequently:true});
  const readView=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  async function read(reader,index){
   const image=await reader.read(a,index);
   readView.drawImage(image,0,0,w,h);return readView.getImageData(0,0,w,h)
  }
  function show(src,sample){
   const [id,state]=sample;
   const region=VM.region({w,h,samples:[sample]},id);
   const img=new ImageData(new Uint8ClampedArray(src.data),w,h),data=img.data;
   for(let j=0;j<region.runs.length;j+=2){
    const first=region.runs[j],end=first+region.runs[j+1];
    for(let i=first*4;i<end*4;i+=4){
     data[i]=data[i]*.54+24;data[i+1]=data[i+1]*.54+117;data[i+2]=data[i+2]*.54+91
    }
   }
   view.putImageData(img,0,0);
   $('trackProgress').value=draft.size;
   set('trackHint','工程帧 '+(p.start+frames.get(id))+' · '+names[state]+' · 已分析 '+draft.size+' / '+count)
  }
  function finish(engine){
   const entries=[...draft.values()].sort((a,b)=>frames.get(a[0])-frames.get(b[0]));
   const lost=entries.filter(s=>s[1]==='lost'),check=entries.filter(s=>['review','found'].includes(s[1]));
   const next=VM.replace(track,entries);
   const result=old?{...p.source.mask,track:next}:{...MaskModel.create('polygon'),region:base,track:next,
    feather:p.matte.feather,expand:p.matte.expand??0,invert:p.matte.invert};
   if(!VM.valid(next))throw Error('轮廓数据量过大，请缩短范围');
   set('videoHint',engine+' · 丢失 '+lost.length+' 帧 · 待复核 '+check.length+' 帧。拖动检查，应用后可逐帧纠正。');
   const slider=$('videoReview');
   slider.max=entries.length-1;slider.hidden=false;
   slider.oninput=async()=>{
    const sample=entries[+slider.value],seq=++serial,reader=createVideoReader(true);
    try{
     const src=await read(reader,sample[0]);
     if(live()&&seq===serial)show(src,sample)
    }catch{if(live())set('trackHint','复核帧读取失败，请重试')}
    finally{await reader.close()}
   };
   slider.value=entries.indexOf(lost[0]||check[0]||entries[0]);slider.oninput();
   toggle('trackPause',false);
   $('trackApply').disabled=false;
   click('trackApply',()=>{
    if(!live()||blocked(p.lane)||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source)return;
    const target={...p,matte:p.source.mask};
    const updated=MaskUI.update(doc,target,result);
    if(JSON.stringify(updated).length>42000000)return tell('工程轮廓数据过大，请缩短范围');
    closeDlg();
    if(MaskUI.commit(target,result))tell('已应用逐帧轮廓。丢失 '+lost.length+' 帧，可在蒙版面板纠正')
   })
  }
  async function run(cpu=false){
   const reader=createVideoReader(true);
   try{
    const first=await read(reader,n);
    if(!live())return;
    show(first,draft.get(n));
    const infer=(image,anchor)=>token.session.run({kind:'video',w,h,pixels:image.data,anchor,cpu},['encodeNet','segmentNet','storeNet']);
    let engine;
    for(const ids of groups){
     if(!ids.length||stopEarly)continue;
     const init=await infer(first,base.runs);
     if(!live())return;
     engine=init.gpu?'WebGPU':'CPU';
     set('videoHint',engine+' · 正在逐帧更新轮廓，可随时停下检查。丢失帧会留空。');
     const size=ids[0]<n?12:1;
     for(let j=0;j<ids.length&&!stopEarly;j+=size){
      const chunk=ids.slice(j,j+size),buffer=new Map();
      for(const id of [...chunk].sort((a,b)=>a-b)){
       buffer.set(id,await read(reader,id));if(!live())return
      }
      for(const id of chunk){
       if(stopEarly)break;
       const src=buffer.get(id),r=await infer(src);
       if(!live())return;
       const sample=[id,r.state,r.score,VM.pack(r.runs)];
       draft.set(id,sample);show(src,sample);$('trackPause').disabled=false
      }
     }
    }
    if(live())finish(engine)
   }catch(e){
    if(!live())return;
    if(!cpu&&draft.size===1&&/webgpu|OrtRun|backend|device|GPU|shader|超时/i.test(e.message)){
     token.session.close();token.session=SubjectUI.session();
     set('trackHint','硬件加速不可用，正在改用 CPU…');return run(true)
    }
    set('trackHint',e.message.slice(0,170)+'。未修改蒙版。');$('trackPause').disabled=true
   }finally{
    try{await reader.close()}catch{}
   }
  }
  run().finally(()=>token.session.close())
 }
 return {controls,bind,cancel,start,correct,sync}
})();
