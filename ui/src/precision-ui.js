// The dialog owns a native-frame reader. Background inference outlives that
// reader only when the user explicitly minimizes it. No timeline mutation
// until the entire draft, target and destination lane have been checked.
const PrecisionUI=(()=>{
 const VM=VideoMatte,local=PrecisionBridge.local;
 const names={anchor:'已指定',auto:'已跟踪',review:'待复核',found:'重返画面',lost:'未见目标 · 透明',hidden:'手动隐藏'};
 let current=null,pane=null;
 function button(p){
  const a=pool[p.source.asset];
  if(a?.kind==='image'||TimeMap.frozen(p.source)){
   return local?'<button id="precisionOpen">'+ico('Scan')+'框选并精修<span>原片精细</span></button>':''
  }
  if(a?.kind!=='video')return '';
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
 function open(ref,replace=false,again=false,edit=false){
  if(blocked(ref.lane)||toolPanel.pending)return;
  if(current)return show(current);
  const a=pool[ref.source.asset];
  if(!['video','image'].includes(a?.kind)||EditModel.item(doc,ref)?.source!==ref.source)return;
  if(doc.hide[ref.lane])return tell('请先显示所选画面');
  if(f<ref.start||f>=ref.start+ref.d)go(ref.start);
  const origin=a.kind==='image'?0:TimeMap.frame(ref.source,f-ref.start,a);
  const old=replace?ref.source.mask?.track:null;
  if(replace&&(!edit&&!local||old?.v!==3||ref.source.mask.follow!=='clip'))return tell('原片续算需使用本机版，跟随设为「所在画面」');
  const alpha=again?VM.at(old,origin)?.[3]:null;
  if(again&&!alpha)return tell('此帧透明，请先重新框选或涂抹纠正');
  const limits=Precision.range(ref.source,a,origin);
  const job=current={ref:{...ref},timing:timing(ref.source),asset:a,file:a.file,old,origin,n:origin,seconds:0,progress:0,running:false,alpha,
   limits,edgeMode:local&&!old&&limits.first<limits.last?'B':'',view:'tint',message:'',stage:'ready'};
  if(edit){
   job.track=old;job.stage='done';job.groups=Precision.checks(old);job.progress=1;job.view='cut';
   job.n=VM.at(old,origin)?origin:old.samples[0][0];
   job.origin=old.samples.find(s=>s[1]==='anchor')?.[0]??old.samples.find(s=>s[3])?.[0]??job.n;
   job.message='调整精修强度，或打开高级调整编辑局部和附属物。';
   RefineUI.init(job,old);job.rf.advanced=true
  }
  show(job)
 }
 function close(){
  const job=current,v=pane;
  pane=null;
  if(v)clearTimeout(v.timer);
  v?.resize?.disconnect();
  if(v?.keys)document.removeEventListener('keydown',v.keys,true);
  if(v?.previewRAF)cancelAnimationFrame(v.previewRAF);
  if(v)v.pending.finally(()=>v.reader.close()).catch(()=>{});
  if(!job)return;
  if(job.minimized){dock(job);return}
  current=null;job.control?.abort();RefineUI.close(job);PrecisionBridge.release(job.asset);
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
  const f=RefineUI.view(job)?MatteRecipe.frame(RefineUI.recipe(job),job.n):null;
  const label=f?.mute?names.hidden:f?.layers.some(p=>p.guard)?'手工确认':f?.layers.some(p=>p.mask)?'已传播':names[row?.[1]]||'';
  set('precisionAt','源帧 '+job.n+(label?'  ·  '+label:''));
  set('precisionSpan',ready?job.track.w+' × '+job.track.h+'  ·  '+job.track.samples.length+' 帧':
   w+' × '+h+'  ·  '+first+' – '+last+'  ·  '+(last-first+1)+' 帧');
  set('precisionStatus',job.message||(job.limits.first===job.limits.last?'框住完整主体，松手后自动按原图精修。':old?'在这一帧重新框选。只更新两侧手工帧之间的范围。':
   '框住完整主体，四周可以留白。松手后自动双向跟踪。'+(local?'也可以单击主体中心。':'')));
  $('precisionStatus').classList.toggle('warn',job.stage==='error');
  $('precisionRange').disabled=busy||ready;
  toggle('precisionEdges',!!(local&&!old&&!ready&&job.limits.first<job.limits.last));
  $('precisionEdges').disabled=busy;
  $('precisionEdges').value=job.edgeMode||'';
  toggle('precisionPair',!!(ready&&job.rf?.otherEdge));
  for(const mode of ['A','B']){
   const button=$('precisionEdge'+mode);
   button.disabled=!!(job.rf?.busy||job.rf?.stroke);
   button.setAttribute('aria-pressed',String(job.rf?.edge===mode))
  }
  $('precisionSeek').disabled=busy;
  $('precisionSeek').value=job.n;
  rangePaint($('precisionSeek'));
  const sequence=ready&&job.track.samples.length>1;
  toggle('precisionSteps',sequence);
  if(sequence){
   const offset=$('precisionOffset'),start=job.track.samples[0][0],end=job.track.samples.at(-1)[0];
   offset.max=end-start;offset.value=job.n-start;
   offset.disabled=!!job.rf?.busy;
   $('precisionLeft').disabled=offset.disabled||job.n<=start;
   $('precisionRight').disabled=offset.disabled||job.n>=end
  }
  toggle('precisionBack',busy||ready);
  toggle('precisionGo',ready);
  toggle('precisionPlay',sequence);
  toggle('precisionItems',ready&&!!job.options);
  $('precisionInclude').checked=!!job.options&&job.track===job.options.inclusive;
  toggle('precisionRetry',ready&&(!job.old||local));
  toggle('precisionAdd',ready&&local);
  toggle('precisionReturn',!!(ready?job.undo:job.prior)&&!busy);
  set('precisionReturn',ready?'撤回补框':'返回结果');
  toggle('precisionIssues',ready&&job.groups.length>0);
  toggle('precisionMeter',busy);
  $('precisionMeter').value=job.progress;
  $('precisionView').classList.toggle('locked',busy||ready);
  set('precisionCancel',ready?'放弃':'取消')
  RefineUI.sync(job);
 }
 function center(j,v){
  const canvas=v.ctx.canvas,view=canvas.parentElement;
  const [x,y]=(j.track&&Precision.focus(j.track,j.n))||[.5,.5];
  view.scrollLeft=x*canvas.offsetWidth-view.clientWidth/2;
  view.scrollTop=y*canvas.offsetHeight-view.clientHeight/2;
  v.rememberFocus()
 }
 function draw(j,v){
  if(!v||v!==pane||v.at!==j.n)return;
  const {ctx,raw,over,w,h}=v;
  ctx.clearRect(0,0,w,h);ctx.drawImage(raw.canvas,0,0);
  const row=j.preview;
  const track=j.track||(row?{v:j.version||3,w:j.tw||w,h:j.th||h,samples:[row]}:j.prior||j.old);
  if(RefineUI.view(j))RefineUI.draw(j,v);
  else if(track&&j.view!=='image'){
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
   if(['cut','black','white','custom'].includes(j.view))ctx.globalCompositeOperation='destination-in';
   else{
    over.globalCompositeOperation='source-in';over.fillStyle=j.view==='alpha'?'#fff':'#37ffc6';over.fillRect(0,0,w,h);
    if(j.view==='alpha'){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
    else ctx.globalAlpha=.46
   }
   ctx.drawImage(over.canvas,0,0);
   if(['black','white','custom'].includes(j.view)){
    ctx.globalCompositeOperation='destination-over';
    ctx.fillStyle=j.view==='custom'?$('rfColor').value:j.view;
    ctx.fillRect(0,0,w,h)
   }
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
   const src=j.asset.kind==='image'?j.asset.img:await v.reader.read(j.asset,n);
   if(token!==v.token||pane!==v)return;
   v.raw.clearRect(0,0,v.w,v.h);v.raw.drawImage(src,0,0,v.w,v.h);v.at=n;v.ctx.canvas.dataset.frame=n;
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
  dialog(j.track?.v===3?'智能精修与附属物':j.limits.first===j.limits.last?'框选主体 · 原图精修':j.old?'原片轮廓 · 更新跟踪':local?'框选并跟踪 · 原片精细':'框选并跟踪 · 浏览器快速',
   '<div class="precision-tools row"><select id="precisionRange" aria-label="分析长度"><option value="0">整个片段</option>'+
   [2,3,4,10].map(s=>'<option value="'+s+'">附近 '+s+' 秒</option>').join('')+'</select>'+
   '<select id="precisionEdges" aria-label="边缘处理" title="默认 B 处理轮廓内外各 3 px。A 和 B 将人物和手持物合为一层。" hidden>'+
   '<option value="B">B · 窄带 ViTMatte（默认）</option><option value="A">A · 引导滤波</option>'+
   '<option value="AB">边缘 A/B 对比</option><option value="">原有分层精修</option></select>'+
   '<span id="precisionPair" role="group" aria-label="切换边缘处理" hidden>'+
   '<button id="precisionEdgeA">A · 引导滤波</button><button id="precisionEdgeB">B · 窄带 ViTMatte</button></span>'+
   '<span id="precisionSpan"></span><label id="precisionItems" title="同时保留独立识别到的手持物，无需重新分析" hidden>'+
   '<input type="checkbox" id="precisionInclude">包含附属物</label><select id="precisionMode" aria-label="显示方式">'+
   '<option value="tint">叠加轮廓</option><option value="cut">透明主体</option><option value="alpha">黑白检查</option><option value="image">原画面</option>'+
   '<option value="black">黑色背景</option><option value="white">白色背景</option><option value="custom">自定背景</option></select>'+
   '<input type="color" id="rfColor" value="#73777e" aria-label="自定背景颜色" hidden>'+
   '<button id="precisionZoom" title="放大后滚动查看细节">1×</button></div>'+
   '<div id="rfLayout"><div id="precisionView"><canvas id="precisionCanvas" aria-label="拖框选中主体"></canvas></div>'+RefineUI.markup()+'</div>'+
   '<div class="precision-scrub row"><button id="precisionPlay" hidden>播放</button>'+
   '<div id="precisionSteps" hidden><button id="precisionLeft" title="上一源帧" aria-label="上一源帧">‹</button>'+
   '<label title="从本次分析范围的第一帧开始计数，按回车跳转">段内帧<input id="precisionOffset" type="number" min="0" step="1" aria-label="段内源帧号，从 0 开始"></label>'+
   '<button id="precisionRight" title="下一源帧" aria-label="下一源帧">›</button></div>'+
   '<input id="precisionSeek" type="range" aria-label="源帧" step="1"><span id="precisionAt"></span>'+
   '<div id="precisionIssues" hidden><button id="precisionPrev">上一处</button><button id="precisionNext">下一处复核</button></div></div>'+
   '<progress id="precisionMeter" max="1" value="0" hidden></progress>'+
   '<p id="precisionStatus" role="status"></p>'+
   '<div class="precision-actions row"><span>'+(local?'原片直读 · 只在本机分析':j.old?'原片画笔可离线使用。局部重算与传播请打开 RIFT-Local.exe。':'快速模式会缩小轮廓。精细跟踪请打开 RIFT-Local.exe。')+'</span>'+
   '<button id="rfAbort" hidden>停止计算</button><button id="precisionCancel">取消</button><button id="precisionRetry" hidden>重选主体</button>'+
   '<button id="precisionAdd" class="subbtn" hidden>补框纠正</button><button id="precisionReturn" hidden>返回结果</button>'+
   '<button id="precisionBack" class="subbtn" hidden>收起</button><button id="precisionGo" class="accent" hidden>'+
   (j.old?'应用修改':'创建主体层')+'</button></div>');
  const canvas=$('precisionCanvas'),{width:w,height:h}=j.asset;
  canvas.width=w;canvas.height=h;
  canvas.style.setProperty('--aspect',w/h);
  // Match cleanedSource's readback path when decoding stills. The GPU and
  // CPU JPEG decoders can otherwise round the sampled color differently.
  const buffer=(willReadFrequently=false)=>new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently});
  const v=pane={w,h,ctx:canvas.getContext('2d'),raw:buffer(j.asset.kind==='image'),over:buffer(),reader:createVideoReader(false),
    pending:Promise.resolve(),token:0,zoom:1,at:-1};
  // Keep the same point in source space when resizing the window or
  // opening the brush panel. A browser can clamp the old scroll offsets
  // and dispatch scroll before ResizeObserver sees the new dimensions.
  const view=canvas.parentElement;
  const dimensions=()=>[canvas.offsetWidth,canvas.offsetHeight,view.clientWidth,view.clientHeight];
  v.rememberFocus=()=>{
   const [width,height,vw,vh]=v.dimensions=dimensions();
   v.focus=[width>vw?(view.scrollLeft+vw/2)/width:.5,height>vh?(view.scrollTop+vh/2)/height:.5]
  };
  view.onscroll=()=>{
   if(pane===v&&v.zoom>1&&dimensions().every((n,i)=>n===v.dimensions?.[i]))v.rememberFocus()
  };
  v.resize=new ResizeObserver(()=>{
   if(pane!==v||!canvas.offsetWidth)return;
   if(v.zoom>1&&v.focus){
    view.scrollLeft=v.focus[0]*canvas.offsetWidth-view.clientWidth/2;
    view.scrollTop=v.focus[1]*canvas.offsetHeight-view.clientHeight/2
   }
   v.rememberFocus();toggle('rfCursor',false)
  });
  v.resize.observe(view);v.resize.observe(canvas);
  v.rf=RefineUI.bind(j,v,{refresh:()=>update(j),redraw:()=>draw(j,v),pause,live:()=>current===j&&pane===v,point,seek:n=>seek(j,n)});
  if(j.rf)v.palette();
  if(j.limits.first===j.limits.last){
   $('precisionRange').hidden=true;$('precisionSeek').hidden=true
  }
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
  // The scrubber and decoder use absolute media indices. A segment offset
  // addresses all native samples, including odd frames in a 60 fps clip.
  const offset=$('precisionOffset');
  function jumpTo(n){
   if(!j.track||j.rf?.busy||j.rf?.stroke)return;
   pause();
   const target=clamp(n,+slider.min,+slider.max);
   if(j.n!==target)seek(j,target);
   else offset.value=j.n-(+slider.min)
  }
  v.step=by=>jumpTo(j.n+by);
  click('precisionLeft',()=>v.step(-1));click('precisionRight',()=>v.step(1));
  offset.onfocus=()=>{pause();offset.select()};
  offset.onchange=()=>jumpTo(Number.isSafeInteger(offset.valueAsNumber)?+slider.min+offset.valueAsNumber:j.n);
  offset.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){
    e.stopPropagation();e.preventDefault();
    offset.value=j.n-(+slider.min);offset.blur()
   }else if(e.key==='Enter'){
    e.preventDefault();offset.onchange();offset.blur()
   }
  };
  $('precisionInclude').onchange=e=>{
   if(RefineUI.view(j))return v.rf.include(e.target.checked);
   if(!j.options||!j.track)return;
   j.track=e.target.checked?j.options.inclusive:j.options.base;
   j.groups=Precision.checks(j.track);
   update(j);draw(j,v)
  };
  $('precisionRange').value=j.seconds;
  $('precisionRange').onchange=e=>{j.seconds=+e.target.value;update(j)};
  $('precisionEdges').onchange=e=>{j.edgeMode=e.target.value};
  for(const mode of ['A','B'])click('precisionEdge'+mode,()=>{
   const rf=j.rf,other=rf?.otherEdge;
   if(!j.track||!other||rf.edge===mode||rf.busy||rf.stroke)return;
   // Keep the two editable drafts separate, including undo and manual strokes.
   pause();RefineUI.close(j);delete rf.otherEdge;
   const track=j.track;
   j.track=other.track;
   if(other.rf)j.rf=other.rf;
   else RefineUI.init(j,j.track);
   j.rf.edge=mode;j.rf.otherEdge={track,rf};j.rf.before=false;
   j.rf.bg=$('rfColor').value;
   j.groups=Precision.checks(j.track);
   j.message='正在看 '+mode+'，创建主体层时只保留这一版。';
   v.palette();update(j);draw(j,v)
  });
  $('precisionMode').value=j.view;
  $('precisionMode').onchange=e=>{j.view=e.target.value;toggle('rfColor',j.view==='custom');draw(j,v)};
  $('rfColor').value=j.rf?.bg||'#73777e';
  $('rfColor').oninput=e=>{if(j.rf)j.rf.bg=e.target.value;draw(j,v)};
  toggle('rfColor',j.view==='custom');
  click('precisionZoom',()=>{
   v.zoom=v.zoom===1?2:v.zoom===2?4:1;set('precisionZoom',v.zoom+'×');
   canvas.style.setProperty('--magnify',v.zoom);
   center(j,v)
  });
  click('precisionCancel',closeDlg);
  click('precisionBack',()=>{j.minimized=true;closeDlg()});
  click('precisionGo',()=>{
   if(blocked(j.ref.lane)||toolPanel.pending)return;
   v.rf.finish(track=>commit(j,track))
  });
  function retry(keep){
   pause();
   if(keep&&j.rf?.dirty){
    v.rf.finish(t=>{j.track=t;j.rf.dirty=false;retry(keep)});return
   }
   const prior=keep?j.track:null;
   if(!keep){RefineUI.close(j);j.rf=j.undoRF=null}
   if(!keep)j.undo=j.undoOptions=j.options=null;
   Object.assign(j,{track:null,prior,config:null,preview:null,progress:0,stage:'ready',origin:j.n,message:''});
   constrain(prior);
   update(j);draw(j,v)
  }
  click('precisionRetry',()=>retry(false));
  click('precisionAdd',()=>retry(true));
  click('precisionReturn',()=>{
   pause();
   if(j.track){RefineUI.close(j);j.rf=j.undoRF;j.undoRF=null;j.track=j.undo;j.undo=null;j.options=j.undoOptions;j.undoOptions=null}else j.track=j.prior;
   j.prior=null;j.stage='done';j.progress=1;j.groups=Precision.checks(j.track);
   if(j.rf)v.palette();
   j.origin=j.track.samples.find(s=>s[1]==='anchor')?.[0]??j.n;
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
   if(e.button===1&&v.zoom>1&&!v.drag&&!j.rf?.stroke){
    pause();e.preventDefault();canvas.setPointerCapture(e.pointerId);
    v.pan={id:e.pointerId,x:e.clientX+canvas.parentNode.scrollLeft,y:e.clientY+canvas.parentNode.scrollTop};
    canvas.style.cursor='grabbing';toggle('rfCursor',false);return
   }
   if(v.rf.pointer(e))return;
   if(v.drag||v.at!==j.n||j.running||j.track||e.button!==0)return;
   e.preventDefault();canvas.setPointerCapture(e.pointerId);
   v.drag={id:e.pointerId,start:point(e),end:point(e)}
  };
  canvas.onpointermove=e=>{
   if(v.pan?.id===e.pointerId){canvas.parentNode.scrollTo(v.pan.x-e.clientX,v.pan.y-e.clientY);return}
   if(v.rf.move(e))return;
   if(v.drag?.id===e.pointerId){v.drag.end=point(e);draw(j,v)}
  };
  function endPan(e){
   if(v.pan?.id!==e.pointerId)return false;
   v.pan=null;canvas.style.cursor='';return true
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(endPan(e)||v.rf.up(e,true))return;if(v.drag){v.drag=null;draw(j,v)}};
  canvas.onpointerup=e=>{
   if(endPan(e)||v.rf.up(e))return;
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
  if(j.edgeMode&&!j.prior&&!j.old&&cfg.first<cfg.last)cfg.edgeMode=j.edgeMode;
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
   RefineUI.close(j);
   j.undoRF=j.prior?j.rf:null;
   if(track.refine){RefineUI.init(j,track);if(pane)pane.palette()}
   else j.rf=null;
   if(cfg.edgeMode){
    j.view='black';
    if(pane){$('precisionMode').value=j.view;toggle('rfColor',false)}
    j.rf.edge=cfg.edgeMode[0];
    if(result.edgeB)j.rf.otherEdge={track:result.edgeB}
   }
   j.undoOptions=j.prior?j.options:null;
   j.options=inclusive?{base:track,inclusive}:null;
   j.undo=j.prior;j.track=track;j.prior=null;j.stage='done';j.groups=Precision.checks(track);j.progress=1;
   const count=track.samples.filter(s=>s[1]==='anchor').length;
   j.message=report.device+' · 本次 '+Math.ceil(report.seconds)+' 秒 · '+count+' 处指定 · '+
    (j.groups.length?j.groups.length+' 处建议复核，可跳转检查。':'跟踪完成。')+'未分析或丢失的帧透明。';
   if(track.samples.length===1)j.message=report.device+' · 本次 '+Math.ceil(report.seconds)+' 秒 · 已完成原图精修。';
   if(cfg.edgeMode)j.message=result.edgeB?'点 A 或 B 看同一帧。创建主体层时只保留当前版本，主体和物件合为一层。':
    '边缘 '+cfg.edgeMode+' 已完成，主体和物件合为一层。遮挡缺口可在「高级调整」手动补好，再双向传播。';
    if(report.movingPast)j.message+=' 有 '+report.movingPast+' 帧已排除经过的物体，可用「恢复原始」找回。';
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
 function commit(j,track=j.track){
  if(current!==j||!j.track||blocked(j.ref.lane)||toolPanel.pending)return;
  if(!valid(j))return tell('原片段已改动、隐藏或锁定，请检查原片段');
  const origin=VM.at(track,j.origin)?.[3]?j.origin:track.samples.find(s=>s[3])?.[0];
  const result=Precision.layer(doc,j.ref,track,origin,LaneUI.layout(),!!j.old);
  if(result.error)return tell(result.error);
  if(!validate(result.doc,ProjectFile.describe(pool)))return tell('工程无法接收此轮廓，请检查素材和轨道');
  try{ProjectFile.save(result.doc,pool,f)}catch(e){return tell(e.message)}
  closeDlg();
  if(mutate(()=>{
   MaskUI.reset();doc=result.doc;
   trackUI.selection=result.item.lane==='v'?null:result.item;
   f=clamp(f,j.ref.start,j.ref.start+j.ref.d-1);panel='controls';mode='edit';raw=false
  },j.ref.lane)){
   LaneUI.reveal(result.item.lane);canvasUI.show(true);$('inspector').scrollTop=0;
   tell(j.old?'已更新主体层和精修设置':'已创建主体层，在「主体曲线」点发光、描边或闪色')
  }
 }
 return {button,open,close,reset}
})();
