// The dialog owns a native-frame reader. Background inference outlives that
// reader only when the user explicitly minimizes it. No timeline mutation
// until the entire draft, target and destination lane have been checked.
const PrecisionUI=(()=>{
 const VM=VideoMatte,local=PrecisionBridge.local;
 const names={anchor:'已指定',auto:'已跟踪',review:'待复核',found:'重返画面',lost:'未见目标 · 透明',hidden:'手动隐藏'};
 let current=null,pane=null;
 function button(p){
  if(pool[p.source.asset]?.kind!=='video'||TimeMap.frozen(p.source))return '';
  return '<button id="precisionOpen" title="在原画面上框住主体，松手自动向前后跟踪，生成独立透明层">'+
   ico('Scan')+'框选并跟踪<span>'+(local?'原片精细':'快速')+'</span></button>'
 }
 const timing=c=>JSON.stringify([c.asset,c.sourceIn,c.d,c.time]);
 function valid(job){
  const p=EditModel.item(doc,job.ref);
  return p?.source===job.ref.source&&p.lane===job.ref.lane&&p.start===job.ref.start&&p.d===job.ref.d&&
   timing(p.source)===job.timing&&pool[p.source.asset]===job.asset&&job.file===job.asset.file&&
   (!job.old||p.source.mask?.track===job.old&&p.source.mask.follow==='clip')&&!doc.hide[p.lane]&&!doc.lock[p.lane]
 }
 function open(ref,replace=false,again=false){
  if(blocked(ref.lane)||toolPanel.pending)return;
  if(current)return show(current);
  const a=pool[ref.source.asset];
  if(a?.kind!=='video'||TimeMap.frozen(ref.source)||EditModel.item(doc,ref)?.source!==ref.source)return;
  if(doc.hide[ref.lane])return tell('请先显示所选画面');
  if(f<ref.start||f>=ref.start+ref.d)go(ref.start);
  const origin=TimeMap.frame(ref.source,f-ref.start,a);
  const old=replace?ref.source.mask?.track:null;
  if(replace&&(!local||old?.v!==3||ref.source.mask.follow!=='clip'))return tell('原片续算需使用本机版，跟随设为「所在画面」');
  const alpha=again?VM.at(old,origin)?.[3]:null;
  if(again&&!alpha)return tell('此帧透明，请先重新框选或涂抹纠正');
  const job=current={ref:{...ref},timing:timing(ref.source),asset:a,file:a.file,old,origin,n:origin,seconds:0,progress:0,running:false,alpha,
   limits:Precision.range(ref.source,a,origin),view:'tint',message:'',stage:'ready'};
  show(job)
 }
 function close(){
  const job=current,v=pane;
  pane=null;
  if(v)clearTimeout(v.timer);
  if(v)v.pending.finally(()=>v.reader.close()).catch(()=>{});
  if(!job)return;
  if(job.minimized){dock(job);return}
  current=null;job.control?.abort();
  $('precisionDock')?.remove()
 }
 function reset(){
  if(current)current.minimized=false;
  close()
 }
 function dock(job){
  let btn=$('precisionDock');
  if(!btn){
   btn=document.createElement('button');btn.id='precisionDock';
   main.append(btn);
   btn.onclick=()=>{if(current===job&&!blocked()&&!toolPanel.pending&&$('shade').hidden)show(job)}
  }
  btn.textContent=job.running?'主体跟踪  '+Math.round(job.progress*100)+'%  ·  查看':job.track?'主体已就绪  ·  检查并应用':'跟踪中断  ·  查看';
  btn.style.setProperty('--done',job.progress*100+'%')
 }
 function plan(j){
  const range=Precision.range(j.ref.source,j.asset,j.origin,j.seconds,j.prior||j.old);
  if(j.prior){
   range.first=Math.max(range.first,j.prior.samples[0][0]);
   range.last=Math.min(range.last,j.prior.samples.at(-1)[0])
  }
  return range
 }
 function update(job){
  if(current!==job)return;
  if(job.minimized){dock(job);return}
  if(!pane)return;
  const {w,h,first,last}=job.config||plan(job);
  const busy=job.running,ready=!!job.track;
  const old=job.prior||job.old;
  const row=ready?VM.at(job.track,job.n):job.preview?.[0]===job.n?job.preview:old?VM.at(old,job.n):null;
  const label=names[row?.[1]]||'';
  set('precisionAt','源帧 '+job.n+(label?'  ·  '+label:''));
  set('precisionSpan',ready?job.track.w+' × '+job.track.h+'  ·  '+job.track.samples.length+' 帧':
   w+' × '+h+'  ·  '+first+' – '+last+'  ·  '+(last-first+1)+' 帧');
  set('precisionStatus',job.message||(old?'在这一帧重新框选。只更新两侧手工帧之间的范围。':
   '框住完整主体，四周可以留白。松手后自动双向跟踪。'+(local?'也可以单击主体中心。':'')));
  $('precisionStatus').classList.toggle('warn',job.stage==='error');
  $('precisionRange').disabled=busy||ready;
  $('precisionSeek').disabled=busy;
  $('precisionSeek').value=job.n;
  rangePaint($('precisionSeek'));
  toggle('precisionBack',busy||ready);
  toggle('precisionGo',ready);
  toggle('precisionPlay',ready&&job.track.samples.length>1);
  toggle('precisionItems',ready&&!!job.options);
  $('precisionInclude').checked=!!job.options&&job.track===job.options.inclusive;
  toggle('precisionRetry',ready);
  toggle('precisionAdd',ready&&local);
  toggle('precisionReturn',!!(ready?job.undo:job.prior)&&!busy);
  set('precisionReturn',ready?'撤回补框':'返回结果');
  toggle('precisionIssues',ready&&job.groups.length>0);
  toggle('precisionMeter',busy);
  $('precisionMeter').value=job.progress;
  $('precisionView').classList.toggle('locked',busy||ready);
  set('precisionCancel',ready?'放弃':'取消')
 }
 function center(j,v){
  const canvas=v.ctx.canvas,view=canvas.parentElement;
  const [x,y]=(j.track&&Precision.focus(j.track,j.n))||[.5,.5];
  view.scrollLeft=x*canvas.offsetWidth-view.clientWidth/2;
  view.scrollTop=y*canvas.offsetHeight-view.clientHeight/2
 }
 function draw(j,v){
  if(!v||v!==pane||v.at!==j.n)return;
  const {ctx,raw,over,w,h}=v;
  ctx.clearRect(0,0,w,h);ctx.drawImage(raw.canvas,0,0);
  const row=j.preview;
  const track=j.track||(row?{v:j.version||3,w:j.tw||w,h:j.th||h,samples:[row]}:j.prior||j.old);
  if(track&&j.view!=='image'){
   const region=VM.region(track,j.n);
   over.clearRect(0,0,w,h);
   const img=over.createImageData(region.w,region.h);
   if(track.v===3)VM.alphaInto(region,img.data,4,3);
   else for(let i=0;i<region.runs.length;i+=2){
    const a=region.runs[i];img.data.fill(255,4*a,4*(a+region.runs[i+1]))
   }
   if(region.w===w&&region.h===h)over.putImageData(img,0,0);
   else{
    const thumb=new OffscreenCanvas(region.w,region.h);
    thumb.getContext('2d').putImageData(img,0,0);over.drawImage(thumb,0,0,w,h)
   }
   ctx.save();over.save();
   if(j.view==='cut')ctx.globalCompositeOperation='destination-in';
   else{
    over.globalCompositeOperation='source-in';over.fillStyle=j.view==='alpha'?'#fff':'#37ffc6';over.fillRect(0,0,w,h);
    if(j.view==='alpha'){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
    else ctx.globalAlpha=.46
   }
   ctx.drawImage(over.canvas,0,0);
   ctx.restore();over.restore()
  }
  if(v.drag){
   const {start:[x,y],end:[a,b]}=v.drag;
   const scale=w/ctx.canvas.getBoundingClientRect().width;
   ctx.save();ctx.beginPath();ctx.rect(x,y,a-x,b-y);
   ctx.fillStyle='#58ffcd1a';ctx.fill();ctx.strokeStyle='#021613';ctx.lineWidth=3*scale;ctx.stroke();
   ctx.strokeStyle='#6dffd4';ctx.lineWidth=1.6*scale;ctx.stroke();ctx.restore()
  }
 }
 function seek(j,n){
  const v=pane;
  if(!v)return;
  const token=++v.token;
  j.n=n;
  if(!j.track&&!j.running&&!j.alpha)j.origin=n;
  update(j);
  v.pending=v.pending.then(async()=>{
   if(token!==v.token||pane!==v)return;
   const src=await v.reader.read(j.asset,n);
   if(token!==v.token||pane!==v)return;
   v.raw.drawImage(src,0,0,v.w,v.h);v.at=n;v.ctx.canvas.dataset.frame=n;
   draw(j,v);
   if(v.zoom>1&&j.track)center(j,v);
   if(j.alpha&&!j.running&&!j.track){
    const alpha=j.alpha;j.alpha=null;
    run(j,{alpha})
   }
  }).catch(e=>{
   if(token!==v.token||pane!==v)return;
   j.stage='error';j.message='原片读取失败。'+e.message;update(j)
  })
 }
 function show(j){
  if(pane||current!==j)return;
  j.minimized=false;$('precisionDock')?.remove();
  dialog(j.old?'原片轮廓 · 更新跟踪':local?'框选并跟踪 · 原片精细':'框选并跟踪 · 浏览器快速',
   '<div class="precision-tools row"><select id="precisionRange" aria-label="分析长度"><option value="0">整个片段</option>'+
   [2,4,10].map(s=>'<option value="'+s+'">附近 '+s+' 秒</option>').join('')+'</select>'+
   '<span id="precisionSpan"></span><label id="precisionItems" title="同时保留独立识别到的手持物，无需重新分析" hidden>'+
   '<input type="checkbox" id="precisionInclude">包含手持物</label><select id="precisionMode" aria-label="显示方式">'+
   '<option value="tint">叠加轮廓</option><option value="cut">透明主体</option><option value="alpha">黑白检查</option><option value="image">原画面</option></select>'+
   '<button id="precisionZoom" title="放大后滚动查看细节">1×</button></div>'+
   '<div id="precisionView"><canvas id="precisionCanvas" aria-label="拖框选中主体"></canvas></div>'+
   '<div class="precision-scrub row"><button id="precisionPlay" hidden>播放</button><span id="precisionAt"></span><input id="precisionSeek" type="range" aria-label="源帧" step="1">'+
   '<div id="precisionIssues" hidden><button id="precisionPrev">上一处</button><button id="precisionNext">下一处复核</button></div></div>'+
   '<progress id="precisionMeter" max="1" value="0" hidden></progress>'+
   '<p id="precisionStatus" role="status"></p>'+
   '<div class="precision-actions row"><span>'+(local?'原片直读 · 只在本机分析':'快速模式会缩小轮廓。精细跟踪请打开 RIFT-Local.exe。')+'</span>'+
   '<button id="precisionCancel">取消</button><button id="precisionRetry" hidden>重选主体</button>'+
   '<button id="precisionAdd" class="subbtn" hidden>补框纠正</button><button id="precisionReturn" hidden>返回结果</button>'+
   '<button id="precisionBack" class="subbtn" hidden>收起</button><button id="precisionGo" class="accent" hidden>'+
   (j.old?'更新跟踪':'创建主体层')+'</button></div>');
  const canvas=$('precisionCanvas'),{width:w,height:h}=j.asset;
  canvas.width=w;canvas.height=h;
  canvas.style.setProperty('--aspect',w/h);
  const buffer=()=>new OffscreenCanvas(w,h).getContext('2d');
  const v=pane={w,h,ctx:canvas.getContext('2d'),raw:buffer(),over:buffer(),reader:createVideoReader(false),
    pending:Promise.resolve(),token:0,zoom:1,at:-1};
  const slider=$('precisionSeek');
  function constrain(track){
   slider.min=track?.samples[0][0]??j.limits.first;
   slider.max=track?.samples.at(-1)[0]??j.limits.last
  }
  constrain(j.track||j.prior);
  function pause(){
   clearTimeout(v.timer);v.playing=false;set('precisionPlay','播放')
  }
  function play(){
   if(!v.playing||v!==pane||!j.track)return;
   const at=performance.now();
   seek(j,j.n>=+slider.max?+slider.min:j.n+1);
   v.pending.then(()=>{
    if(v!==pane||!v.playing)return;
    if(j.stage==='error'||j.n>=+slider.max)return pause();
    v.timer=setTimeout(play,Math.max(0,1000/j.asset.fps-(performance.now()-at)))
   })
  }
  click('precisionPlay',()=>{
   if(v.playing)return pause();
   v.playing=true;set('precisionPlay','暂停');play()
  });
  slider.oninput=()=>{if(!j.running){pause();seek(j,+slider.value)}};
  $('precisionInclude').onchange=e=>{
   if(!j.options||!j.track)return;
   j.track=e.target.checked?j.options.inclusive:j.options.base;
   j.groups=Precision.checks(j.track);
   update(j);draw(j,v)
  };
  $('precisionRange').value=j.seconds;
  $('precisionRange').onchange=e=>{j.seconds=+e.target.value;update(j)};
  $('precisionMode').value=j.view;
  $('precisionMode').onchange=e=>{j.view=e.target.value;draw(j,v)};
  click('precisionZoom',()=>{
   v.zoom=v.zoom===1?2:v.zoom===2?4:1;set('precisionZoom',v.zoom+'×');
   canvas.style.setProperty('--magnify',v.zoom);
   center(j,v)
  });
  click('precisionCancel',closeDlg);
  click('precisionBack',()=>{j.minimized=true;closeDlg()});
  click('precisionGo',()=>commit(j));
  function retry(keep){
   pause();
   const prior=keep?j.track:null;
   if(!keep)j.undo=j.undoOptions=j.options=null;
   Object.assign(j,{track:null,prior,config:null,preview:null,progress:0,stage:'ready',origin:j.n,message:''});
   constrain(prior);
   update(j);draw(j,v)
  }
  click('precisionRetry',()=>retry(false));
  click('precisionAdd',()=>retry(true));
  click('precisionReturn',()=>{
   pause();
   if(j.track){j.track=j.undo;j.undo=null;j.options=j.undoOptions;j.undoOptions=null}else j.track=j.prior;
   j.prior=null;j.stage='done';j.progress=1;j.groups=Precision.checks(j.track);
   j.origin=j.track.samples.find(s=>s[1]==='anchor')[0];
   constrain(j.track);
   j.message='已返回上次跟踪结果。';update(j);draw(j,v)
  });
  const jump=dir=>{
   pause();
   const list=j.groups;
   if(!list.length)return;
   const group=dir>0?list.find(q=>q.start>j.n)||list[0]:list.findLast(q=>q.end<j.n)||list.at(-1);
   seek(j,group.at)
  };
  click('precisionNext',()=>jump(1));click('precisionPrev',()=>jump(-1));
  function point(e){
   const r=canvas.getBoundingClientRect();
   return [clamp((e.clientX-r.left)*w/r.width,0,w),clamp((e.clientY-r.top)*h/r.height,0,h)]
  }
  canvas.onpointerdown=e=>{
   if(v.drag||v.at!==j.n||j.running||j.track||e.button!==0)return;
   e.preventDefault();canvas.setPointerCapture(e.pointerId);
   v.drag={id:e.pointerId,start:point(e),end:point(e)}
  };
  canvas.onpointermove=e=>{if(v.drag?.id===e.pointerId){v.drag.end=point(e);draw(j,v)}};
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(v.drag){v.drag=null;draw(j,v)}};
  canvas.onpointerup=e=>{
   if(v.drag?.id!==e.pointerId)return;
   const {start}=v.drag;v.drag=null;draw(j,v);
   const end=point(e),r=canvas.getBoundingClientRect();
   try{
    if(local&&Math.hypot((start[0]-end[0])*r.width/w,(start[1]-end[1])*r.height/h)<3){
     run(j,{point:[Math.min(w-1,Math.floor(start[0])),Math.min(h-1,Math.floor(start[1]))]})
    }else run(j,{box:Precision.drag(start,end,w,h)})
   }
   catch(error){j.message=error.message;j.stage='error';update(j)}
  };
  seek(j,j.n)
 }
 async function run(j,prompt){
  if(current!==j||j.running||j.track)return;
  if(!valid(j)){j.message='所选片段已变化或被锁定，请重新选择';j.stage='error';update(j);return}
  const cfg=j.config={...plan(j),...prompt};
  const control=j.control=new AbortController();
  j.running=true;j.stage='running';j.message='正在读取原片';j.progress=0;update(j);
  const live=()=>current===j&&j.control===control&&!control.signal.aborted;
  try{
   const result=await PrecisionBridge.analyze(j.asset,cfg,j.prior||j.old,e=>{
    if(!live())return;
    if(e.message)j.message=e.message;
    if(Number.isFinite(e.progress))j.progress=Math.max(j.progress,e.progress);
    if((e.preview||e.sample)?.[0]===j.origin){
     j.preview=e.preview||e.sample;j.version=e.version;j.tw=e.w;j.th=e.h;draw(j,pane)
    }
    if(!e.sample||e.message)update(j)
   },control.signal);
   if(!live())return;
   const {report,track,inclusive}=result;
   j.undoOptions=j.prior?j.options:null;
   j.options=inclusive?{base:track,inclusive}:null;
   j.undo=j.prior;j.track=track;j.prior=null;j.stage='done';j.groups=Precision.checks(track);j.progress=1;
   const count=track.samples.filter(s=>s[1]==='anchor').length;
   j.message=report.device+' · 本次 '+Math.ceil(report.seconds)+' 秒 · '+count+' 处指定 · '+
    (j.groups.length?j.groups.length+' 处建议复核，可跳转检查。':'跟踪完成。')+'未分析或丢失的帧透明。';
   if(j.minimized)tell('主体跟踪完成，点击右下角检查')
  }catch(e){
   if(!live())return;
   j.config=j.preview=null;j.message=(e.message||'跟踪失败').slice(0,170)+'。原工程未改变。';j.stage='error'
  }finally{
   if(live()){
    j.running=false;
    if(j.track&&pane){$('precisionSeek').min=j.track.samples[0][0];$('precisionSeek').max=j.track.samples.at(-1)[0]}
    update(j);draw(j,pane)
   }
  }
 }
 function commit(j){
  if(current!==j||!j.track||blocked(j.ref.lane)||toolPanel.pending)return;
  if(!valid(j))return tell('原片段已改动、隐藏或锁定，请检查原片段');
  const result=Precision.layer(doc,j.ref,j.track,j.origin,LaneUI.layout(),!!j.old);
  if(result.error)return tell(result.error);
  if(!validate(result.doc,ProjectFile.describe(pool)))return tell('工程无法接收此轮廓，请检查素材和轨道');
  try{ProjectFile.save(result.doc,pool,f)}catch(e){return tell(e.message)}
  closeDlg();
  if(mutate(()=>{
   MaskUI.reset();doc=result.doc;
   trackUI.selection=result.item.lane==='v'?null:result.item;
   f=clamp(f,j.ref.start,j.ref.start+j.ref.d-1);panel='controls';mode='edit';raw=false
  },j.ref.lane)){
   LaneUI.reveal(result.item.lane);canvasUI.show(true);
   tell(j.old?'已更新跟踪，保留其他手工帧':'已创建独立主体层，可加描边、发光或用于文字遮挡')
  }
 }
 return {button,open,close,reset}
})();
