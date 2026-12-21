// Editor-only refinement state. No document mutation before Precision.layer.
const RefineUI=(()=>{
 const R=MatteRecipe,VM=VideoMatte;
 const tools=[
  ['edge','调整边缘','沿边缘刷过，按两侧颜色估算透明度'],
  ['keep','保留前景','涂抹需要保留的区域'],['erase','排除背景','涂抹需要去除的区域'],
  ['detail','找回细节','沿细发、饰品和武器补回相近轮廓'],
  ['sample','取背景色','在原图点选一种或多种背景色，点色块移除'],
  ['sampleFg','取前景色','在原片取一种或多种颜色，再用「相连找回」点按遗漏处'],
  ['recover','相连找回','用笔尖点中遗漏的前景色。在笔刷内沿相似颜色补回，避开背景色、保护区和其他物件'],
  ['key','相连去背','刷过背景和残边，清除连到外侧的背景样本，跳过前景色和保护区'],
  ['snap','边缘吸附','沿硬边刷过，根据原片重建轮廓，跳过已确认区域'],
  ['purify','颜色净化','刷过混入底色的半透明边缘，仅修复原片颜色，不收缩轮廓'],
  ['colorOut','颜色排除','仅排除笔刷范围内与样本相近的颜色'],
  ['colorKeep','颜色保护','保留接近样本的像素，锁定透明度和原色，避开自动去杂色'],
  ['protect','确认保护','锁定当前透明度，自动重算和传播会跳过'],
  ['release','解锁区域','保留画面并解除保护'],
  ['feather','局部羽化','在笔刷内柔化过渡'],['smooth','平滑','平整局部轮廓'],
  ['expand','扩张','向轮廓外延伸'],['shrink','收缩','向轮廓内收紧'],
  ['restore','恢复原始','还原画笔内的初始轮廓，也可找回归属分析排除的部分'],
  ['reset','擦除修正','移除手动覆盖，恢复自动结果'],
  ['transfer','划入物件','将主体里已选中的部分刷入当前物件层。隐藏物件后可单独检查。'],
  ['recompute','局部重算','在不确定边缘局部重新计算，不改已确认区域'],
  ['infer','重新识别','刷过遗漏的身体或物件，询问本机模型，仅补回附近的可见部分']
 ];
 function markup(){
  const local=PrecisionBridge.local;
  const range=(id,label,min,max,value,unit='')=>'<label class="rf-slider" for="'+id+'">'+label+
   '<input type="range" id="'+id+'" class="fill" min="'+min+'" max="'+max+'" value="'+value+'"><output id="'+id+'Value">'+value+unit+'</output></label>';
  return '<div id="rfOverlay" aria-hidden="true"><div id="rfCursor" hidden></div></div>'+
   '<div id="rfBar" hidden><label><input id="rfEnabled" type="checkbox" checked>智能精修</label>'+
   range('rfStrength','强度',0,100,100,'%')+
   '<button id="rfCompare" aria-pressed="false" title="切换到同一次识别的原始蒙版">查看原始</button>'+
   '<button id="rfAdvanced" aria-expanded="false">高级调整</button></div>'+
   '<aside id="rfPane" hidden><div class="rf-row"><b>编辑蒙版</b><button id="rfDone" title="收起高级调整">收起</button></div>'+
   '<div class="rf-row"><select id="rfLayer" aria-label="编辑对象"></select><button id="rfCreate" title="新建空白附属物，可手绘或局部识别">＋ 物件</button></div>'+
   '<div class="rf-row" id="rfFind" hidden><span>本帧没有该物件</span><button id="rfLocate">定位物件</button></div>'+
   '<div class="rf-row" id="rfMuted" hidden><span>此帧已隐藏</span><button id="rfUnmute">恢复此帧</button></div>'+
   '<div class="rf-row"><label><input id="rfShow" type="checkbox">参与合成</label><label><input id="rfSolo" type="checkbox">单独查看</label></div>'+
   '<div class="rf-row"><label><input id="rfGuards" type="checkbox">显示保护区</label><button id="rfOriginal">对照原图</button></div>'+
   '<div class="rf-row" id="rfRebuild"><button id="rfPolish" title="使用保存的原始蒙版和原片，保留手动修正，不再执行跟踪">按原片重算智能精修</button></div>'+
   '<div class="rf-grid">'+tools.filter(([t])=>local||!["recompute","infer"].includes(t)).map(([t,name,hint])=>
    '<button data-brush="'+t+'" title="'+hint+'">'+name+'</button>').join('')+'</div>'+
   '<p id="rfHint"></p>'+range('rfSize','直径',1,256,32,' px')+range('rfAmount','力度',1,100,100,'%')+
   '<div id="rfFilter">'+range('rfRange','半径',1,24,4,' px')+'</div>'+
   '<div id="rfPalette"><div id="rfSwatches"></div><div id="rfForeground"></div>'+range('rfTolerance','容差',0,180,24)+'</div>'+
   '<div id="rfVideo" hidden><div class="rf-row"><label><input id="rfAuto" type="checkbox">自动传播</label>'+
   '<select id="rfDirection" aria-label="传播方向"><option value="both">双向</option><option value="next">向后</option><option value="prev">向前</option></select></div>'+
   '<div class="rf-row"><select id="rfSpan" aria-label="传播上限"><option value="6">每侧 6 帧</option><option value="15" selected>每侧 15 帧</option><option value="45">每侧 45 帧</option><option value="0">到片段边界</option></select>'+
   '<button id="rfPropagate" title="将此层本帧的确认区域传给邻帧">传播修正</button></div></div>'+
   '<div class="rf-row rf-history"><button id="rfUndo">撤销</button><button id="rfRedo">重做</button>'+
   '<button id="rfResetFrame">重置此帧</button><button id="rfReset">全部重置</button></div></aside>'
 }
 function workerSession(){
  let worker,url,promise,serial=0,stopped=false,pending;
  async function load(){
   const src=await SubjectUI.refineWorker();
   if(stopped)throw new DOMException('已取消','AbortError');
   url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
   worker=new Worker(url,{name:'RIFT 局部精修'});
   worker.onerror=e=>{e.preventDefault();pending?.reject(Error(e.message||'精修计算失败'));pending=null};
   worker.onmessage=({data})=>{
    if(data.id!==pending?.id)return;
    if(data.progress!==undefined){pending.notify?.(data.progress);return}
    if(data.error)pending.reject(Error(data.error));else pending.resolve(data.result);
    pending=null
   }
  }
  async function send(input,notify){
   if(stopped||pending)throw Error('精修任务不可用');
   await (promise??=load());
   if(stopped)throw new DOMException('已取消','AbortError');
   return new Promise((resolve,reject)=>{
    pending={resolve,reject,id:++serial,notify};
    worker.postMessage({id:serial,...input},input.pixels?[input.pixels.buffer]:[])
   })
  }
  function close(){
   stopped=true;worker?.terminate();
   if(url)URL.revokeObjectURL(url);
   pending?.reject(new DOMException('已取消','AbortError'));pending=null
  }
  return {send,close}
 }
 function init(j,track){
  j.rf={history:R.session(track),index:0,advanced:false,before:false,solo:false,guards:false,
   tool:'edge',size:32,amount:100,range:4,tolerance:24,span:15,auto:false,direction:'both',bg:'#73777e'};
 }
 const recipe=j=>j.rf.preview||j.rf.history.recipe;
 const view=j=>j.rf&&j.track?.v===3;
 const active=j=>view(j)&&j.rf.advanced;
 const contains=(f,i)=>{
  const l=f?.layers[i];return l&&(l.value||l.auto||l.base)
 };
 function sync(j){
  const show=!!view(j);
  toggle('rfCursor',false);
  toggle('rfBar',show);toggle('rfPane',!!active(j));
  $('precisionView').classList.toggle('editing',!!active(j));
  if(!show){
   toggle('rfAbort',false);
   for(const id of ['precisionGo','precisionAdd','precisionRetry','precisionReturn','precisionPlay','precisionNext','precisionPrev','precisionBack'])$(id).disabled=false;
   return
  }
  const rf=j.rf,r=recipe(j),f=R.frame(r,j.n);
  rf.index=Math.min(rf.index,r.visible.length-1);
  const i=rf.index;
  $('rfEnabled').checked=r.enabled;
  $('rfStrength').disabled=!r.enabled||!!rf.busy;
  $('rfStrength').value=r.strength;rangePaint($('rfStrength'));
  set('rfStrengthValue',r.strength+'%');
  set('rfCompare',rf.before?'查看精修':'查看原始');
  $('rfCompare').setAttribute('aria-pressed',String(rf.before));
  $('rfAdvanced').setAttribute('aria-expanded',String(rf.advanced));
  const select=$('rfLayer');
  if(select.length!==r.visible.length)select.innerHTML=r.visible.map((_,k)=>'<option value="'+k+'">'+(k?'附属物 '+k:'主体')+'</option>').join('');
  select.value=i;
  toggle('rfMuted',!!f?.mute);
  const find=!!(rf.advanced&&i&&r.frames.length>1&&!contains(f,i));
  toggle('rfFind',find);
  if(find)$('rfLocate').disabled=!r.frames.some(other=>contains(other,i));
  $('rfShow').checked=r.visible[i];$('rfSolo').checked=rf.solo;$('rfGuards').checked=rf.guards;
  $('rfCreate').disabled=r.visible.length>=9;
  if(!i&&rf.tool==='transfer')rf.tool='edge';
  for(const b of all('[data-brush]')){
   b.setAttribute('aria-pressed',String(b.dataset.brush===rf.tool));
   if(b.dataset.brush==='transfer')b.disabled=!i
  }
  toggle('rfRebuild',PrecisionBridge.local);
  set('rfHint',tools.find(t=>t[0]===rf.tool)[2]+(i===0&&f?.layers[0].excluded?' · 本帧有自动排除，可刷「恢复原始」找回':''));
  for(const k of ['Size','Amount','Tolerance','Range']){
   const key='rf'+k,val=rf[k.toLowerCase()];$(key).value=val;rangePaint($(key));
   set(key+'Value',val+(k==='Amount'?'%':k==='Tolerance'?'':' px'))
  }
  toggle('rfPalette',['sample','sampleFg','recover','key','colorKeep','colorOut','snap','purify'].includes(rf.tool));
  $('rfSize').parentElement.hidden=['sample','sampleFg'].includes(rf.tool);
  $('rfAmount').parentElement.hidden=['protect','release','reset','infer','recompute','transfer','sample','sampleFg'].includes(rf.tool);
  toggle('rfFilter',['edge','detail','expand','shrink','smooth','feather','snap','purify'].includes(rf.tool));
  $('rfUndo').disabled=!rf.history.undo;$('rfRedo').disabled=!rf.history.redo;
  $('rfAuto').checked=rf.auto;$('rfSpan').value=rf.span;$('rfDirection').value=rf.direction;
  toggle('rfVideo',PrecisionBridge.local&&r.frames.length>1);
  $('rfPropagate').disabled=!f||!!f.mute||!R.layer(f,i).guard;
  $('precisionInclude').checked=r.visible.slice(1).some(Boolean);
  toggle('precisionItems',r.visible.length>1);
  const blocked=!!rf.busy;
  for(const id of ['rfBar','rfPane','precisionItems'])$(id).inert=blocked;
  for(const id of ['precisionGo','precisionAdd','precisionRetry','precisionReturn','precisionPlay','precisionSeek','precisionNext','precisionPrev','precisionBack'])$(id).disabled=blocked;
  toggle('rfAbort',blocked);
  if(blocked){toggle('precisionMeter',true);$('precisionMeter').value=rf.progress||0}
 }
 function draw(j,v){
  const rf=j.rf,r=recipe(j),f=R.frame(r,j.n),{ctx,raw,over,w,h}=v;
  if(j.view==='image')return;
  const data=v.alphaData??=over.createImageData(w,h);
  const solo=active(j)&&rf.solo?rf.index:-1;
  if(!rf.before&&solo<0&&j.track.refine===r){
   data.data.fill(0);VM.alphaInto(VM.region(j.track,j.n),data.data,4,3)
  }else{
   const mask=R.merged(j.track,r,f,rf.before,solo);
   for(let i=0;i<mask.length;i++)data.data[4*i+3]=mask[i]
  }
  over.putImageData(data,0,0);
  ctx.save();over.save();
  if(j.view==='alpha'||j.view==='tint'){
   over.globalCompositeOperation='source-in';over.fillStyle=j.view==='alpha'?'#fff':'#37ffc6';over.fillRect(0,0,w,h);
   if(j.view==='alpha'){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
   else ctx.globalAlpha=.46;
   ctx.drawImage(over.canvas,0,0)
  }else{
   const plan=!rf.before&&R.colorPlan(r,f,w,h,solo);
   if(plan){
    const {roi}=plan;
    const src=raw.getImageData(roi.x,roi.y,roi.width,roi.height);
    plan.apply(src.data);ctx.putImageData(src,roi.x,roi.y)
   }
   ctx.globalCompositeOperation='destination-in';ctx.drawImage(over.canvas,0,0);
   if(['black','white','custom'].includes(j.view)){
    ctx.globalCompositeOperation='destination-over';
    ctx.fillStyle=j.view==='custom'?rf.bg:j.view==='black'?'#000':'#fff';ctx.fillRect(0,0,w,h)
   }
  }
  over.restore();ctx.restore();
  if(active(j)&&rf.guards&&f){
   const guard=R.layer(f,rf.index).guard;
   if(guard){
    data.data.fill(0);VM.alphaInto({w,h,alpha:guard},data.data,4,3);
    over.putImageData(data,0,0);over.save();over.globalCompositeOperation='source-in';
    over.fillStyle='#ffbc52';over.fillRect(0,0,w,h);over.restore();ctx.save();
    ctx.globalAlpha=.55;ctx.drawImage(over.canvas,0,0);ctx.restore()
   }
  }
 }
 function close(j){
  const rf=j?.rf;
  if(!rf)return;
  rf.control?.abort();rf.worker?.close();rf.worker=null;rf.stroke=null
 }
 function bind(j,v,{refresh,redraw,pause,live,point,seek}){
  const local=PrecisionBridge.local;
  const error=e=>{if(live()&&e?.name!=='AbortError'){j.stage='error';j.message=e.message;refresh()}};
  const turn=()=>{pause();j.rf.before=false;if(j.view==='image'){j.view='cut';$('precisionMode').value='cut'}};
  const save=(next,text)=>{
   const rf=j.rf;rf.preview=null;
   const {palette:colors,foreground}=rf.history.recipe;
   if(rf.history.save(next))rf.dirty=true;
   if(next.palette!==colors||next.foreground!==foreground)palette();
   rf.before=false;j.stage='done';j.message=text||'已更新精修草稿。应用后可在主体层继续调整。';
   refresh();redraw()
  };
  function step(undo){
   const rf=j.rf;
   if(!view(j)||rf.busy)return;
   turn();rf.preview=null;
   if(rf.history.step(undo)){rf.dirty=true;palette();j.stage='done';j.message=undo?'已撤销精修操作':'已重做精修操作';refresh();redraw()}
  }
  $('rfEnabled').onchange=e=>save({...recipe(j),enabled:e.target.checked});
  const strength=$('rfStrength');
  strength.oninput=()=>{
   turn();j.rf.preview={...recipe(j),strength:+strength.value};
   set('rfStrengthValue',strength.value+'%');rangePaint(strength);
   if(!v.previewRAF)v.previewRAF=requestAnimationFrame(()=>{v.previewRAF=0;if(live()&&view(j))redraw()})
  };
  strength.onchange=()=>{if(j.rf.preview)save(j.rf.preview)};
  click('rfCompare',()=>{pause();if(j.view==='image')turn();j.rf.before=!j.rf.before;refresh();redraw()});
  function expand(on){
   pause();j.rf.advanced=on;refresh();redraw()
  }
  click('rfAdvanced',()=>expand(!j.rf.advanced));click('rfDone',()=>expand(false));
  click('rfOriginal',()=>{
   const r=j.rf;
   if(j.view==='image')j.view=r.lastView||'cut';else{r.lastView=j.view;j.view='image'}
   $('precisionMode').value=j.view;toggle('rfColor',j.view==='custom');redraw()
  });
  $('rfLayer').onchange=e=>{turn();j.rf.index=+e.target.value;refresh();redraw()};
  click('rfLocate',()=>{
   const frames=recipe(j).frames;
   let target=null;
   for(const f of frames)if(contains(f,j.rf.index)&&(!target||Math.abs(j.n-f.n)<Math.abs(j.n-target.n)))target=f;
   if(target){pause();seek(target.n)}
  });
  click('rfUnmute',()=>{
   const r=recipe(j),f=R.frame(r,j.n);
   if(f?.mute)save(R.change(r,new Map([[j.n,R.unmute(f)]])),'已恢复隐藏前的精修和物件。')
  });
  $('rfShow').onchange=e=>{
   const r=recipe(j);j.rf.solo=false;
   save({...r,visible:r.visible.map((x,i)=>i===j.rf.index?e.target.checked:x)})
  };
  $('rfSolo').onchange=e=>{j.rf.solo=e.target.checked;redraw()};
  $('rfGuards').onchange=e=>{j.rf.guards=e.target.checked;redraw()};
  click('rfCreate',()=>{
   const r=recipe(j);
   if(r.visible.length>=9)return;
   j.rf.index=r.visible.length;j.rf.tool=local?'infer':'keep';
   save({...r,visible:[...r.visible,true]},'已新建空白附属物。刷过要识别或保留的区域。')
  });
  $('rfAuto').onchange=e=>{j.rf.auto=e.target.checked};
  $('rfSpan').onchange=e=>{j.rf.span=+e.target.value};
  $('rfDirection').onchange=e=>{j.rf.direction=e.target.value};
  for(const k of ['Size','Amount','Tolerance','Range'])$('rf'+k).oninput=e=>{
   j.rf[k.toLowerCase()]=+e.target.value;sync(j)
  };
  for(const b of all('[data-brush]'))b.onclick=()=>{
   pause();j.rf.tool=b.dataset.brush;refresh()
  };
  click('rfUndo',()=>step(true));click('rfRedo',()=>step(false));
  click('rfResetFrame',()=>save(R.reset(recipe(j),j.n),'已重置此帧的手动修正'));
  click('rfReset',()=>{j.rf.solo=false;j.rf.index=0;save(R.reset(recipe(j)),'已恢复整段的自动精修，可撤销')});
  click('rfAbort',()=>{j.rf.control?.abort();j.rf.worker?.close();j.rf.worker=null});
  const cursor=$('rfCursor'),overlay=$('rfOverlay');
  function hover(e){
   if(!active(j)||j.rf.busy||['sample','sampleFg'].includes(j.rf.tool)||e.pointerType==='touch'||v.pan){
    cursor.hidden=true;return
   }
   const rect=v.ctx.canvas.getBoundingClientRect(),box=overlay.getBoundingClientRect();
   const diameter=Math.max(2,j.rf.size*rect.width/v.w);
   cursor.style.width=cursor.style.height=diameter+'px';
   cursor.style.transform='translate('+(e.clientX-box.left-diameter/2)+'px,'+(e.clientY-box.top-diameter/2)+'px)';
   cursor.hidden=false
  }
  v.ctx.canvas.onpointerleave=()=>{cursor.hidden=true;v.hover=null};
  $('rfSize').title='可按 [ 或 ] 调整笔刷大小';
  v.keys=e=>{
   if(!live()||!view(j)||e.isComposing||e.target===$('precisionOffset')||j.rf.stroke)return;
   if(e.ctrlKey||e.metaKey){
    if(!['z','y'].includes(e.key.toLowerCase()))return;
    e.stopImmediatePropagation();e.preventDefault();step(e.key.toLowerCase()==='z'&&!e.shiftKey)
   }else if(!j.rf.busy&&!e.altKey&&!e.shiftKey&&j.track.samples.length>1&&
      ['ArrowLeft','ArrowRight'].includes(e.key)&&!e.target.matches?.('input,select,textarea')){
    e.preventDefault();e.stopImmediatePropagation();v.step(e.key==='ArrowLeft'?-1:1)
   }else if(active(j)&&!j.rf.busy&&!e.altKey&&['[',']'].includes(e.key)){
    e.stopImmediatePropagation();e.preventDefault();
    const last=j.rf.size,change=Math.max(1,Math.round(last*.12));
    j.rf.size=Math.max(1,Math.min(256,last+(e.key===']'?change:-change)));
    sync(j);if(v.hover)hover(v.hover)
   }
  };
  document.addEventListener('keydown',v.keys,true);
  function palette(){
   for(const [id,key,label] of [['rfSwatches','palette','背景'],['rfForeground','foreground','前景']]){
    const colors=recipe(j)[key]||[],element=$(id);
    element.textContent=label+(colors.length?'':' · 未取样');
    colors.forEach((s,i)=>{
     const b=document.createElement('button');b.title='移除'+label+' RGB '+s.join(' / ');
     b.setAttribute('aria-label',b.title);
     b.style.background='rgb('+s.join(',')+')';
     b.onclick=()=>save({...recipe(j),[key]:colors.filter((_,k)=>k!==i)},'已移除'+label+'样本');
     element.append(b)
    })
   }
  }
  v.palette=palette;
  const size=()=>({w:j.track.w,h:j.track.h});
  async function task(message,fn){
   const rf=j.rf;
   if(!rf||rf.busy)return;
   pause();const control=rf.control=new AbortController();rf.busy=true;rf.progress=0;
   j.message=message;j.stage='running';refresh();
   try{
    await fn(control.signal,e=>{
     if(!live()||control.signal.aborted)return;
     if(e.message)j.message=e.message;
     if(e.progress!==undefined)rf.progress=e.progress;
     refresh()
    })
   }catch(e){
    if(control.signal.aborted){j.message='已停止局部计算，草稿未改变。';j.stage='done'}
    else error(e)
   }finally{
    rf.busy=false;rf.control=null;
    if(live())refresh()
   }
  }
  function limits(r,propagate){
   const n=j.n,rf=j.rf,cfg={...j.limits,origin:n,first:n,last:n};
   if(!propagate)return cfg;
   for(const step of [-1,1]){
    if(step===1&&rf.direction==='prev'||step===-1&&rf.direction==='next')continue;
    for(let d=1;d<=(rf.span||r.frames.length);d++){
     const target=n+step*d,f=R.frame(r,target);
     if(!f||f.mute||['hidden','lost','anchor'].includes(f.state)||target<j.limits.first||target>j.limits.last)break;
     cfg[step===1?'last':'first']=target
    }
   }
   return cfg
  }
  function nativeEdit(r,patch,mode,signal,notify){
   const cfg=limits(r,mode==='propagate'),i=j.rf.index,f=R.frame(r,j.n);
   cfg.edit={mode,mask:patch.mask,value:patch.value,source:VM.packAlpha(R.resolve(size(),r,R.layer(f,i))),
    subject:VM.packAlpha(R.merged(size(),r,f))};
   if(mode==='propagate'&&patch.tint)cfg.edit.tint=patch.tint;
   return PrecisionBridge.revise(j.asset,cfg,notify,signal)
  }
  async function spread(r,patch,signal,notify){
   const index=j.rf.index,updates=[];
   const {edits,report}=await nativeEdit(r,patch,'propagate',signal,e=>notify({
    message:e.message,progress:e.progress===undefined?undefined:e.progress*.8
   }));
   signal.throwIfAborted();
   for(const [n,p] of edits){
    const f=R.frame(r,n);
    if(!f||f.mute||n===j.n||['anchor','hidden','lost'].includes(f.state))continue;
    updates.push([f,patch.originalRGB?{...p,originalRGB:true}:p])
   }
   const worker=j.rf.worker??=workerSession();
   const frames=updates.length?await worker.send({op:'spread',updates,index,t:size(),
    r:{strength:r.strength,enabled:r.enabled},transfer:patch.action==='transfer'},
    portion=>notify({progress:.8+.2*portion,message:'正在合并修正并保留保护区'})):[];
   signal.throwIfAborted();
   const next=frames.length?R.change(r,new Map(frames.map(f=>[f.n,f]))):r;
   return {next,count:frames.length,reason:report.reason||
    (frames.length?'已保留确认区域。':'已到边界，或所选区域均受保护。')}
  }
  click('rfPolish',()=>task('正在读取已保存的蒙版',async(signal,notify)=>{
   const r=recipe(j),updates=new Map();
   for(const {start,after,rows} of R.batches(r,5)){
    const cfg={...j.limits,origin:rows[0][0],first:rows[0][0],last:rows.at(-1)[0],polish:rows};
    const {edits}=await PrecisionBridge.revise(j.asset,cfg,e=>{
     if(e.progress!==undefined)notify({progress:(start+e.progress*(after-start))/r.frames.length,
      message:'按原片重算智能精修 · '+Math.round(start+e.progress*(after-start))+' / '+r.frames.length})
    },signal);
    signal.throwIfAborted();
    for(let i=start;i<after;i++){
     const f=r.frames[i],d=edits.get(f.n);
     if(!d)throw Error('缺少源帧 '+f.n+' 的精修结果');
     const {tint,...original}=f;
     const layers=f.layers.map((l,k)=>{
      if((d.layers[k]?.base||'')!==(l.scene??l.base))throw Error('精修原始图层发生变化');
      const {auto,...base}=l;
      const refined=d.layers[k]?.auto??l.scene;
      return refined===undefined?base:{...base,auto:refined}
     });
     updates.set(f.n,{...original,layers,...(d.tint?{tint:d.tint}:{})})
    }
   }
   save({...R.change(r,updates),enabled:true},'已从原始蒙版重算 '+updates.size+' 帧，保留手工区域和物件。')
  }));
  click('rfPropagate',()=>task('正在检查相邻帧',async(signal,notify)=>{
   const r=recipe(j),f=R.frame(r,j.n),p=R.layer(f,j.rf.index);
   if(!p.guard)throw Error('请先涂抹或确认需要传播的区域');
   const split=j.rf.tool==='transfer'&&j.rf.index>0;
   const groups=split?[{...R.patchFrom(size(),R.decode(size(),p.guard),R.resolve(size(),r,p)),action:'transfer'}]:
    R.confirmations(size(),r,p);
   let next=r;
   const reasons=new Set();
   for(const [k,patch] of groups.entries()){
    const result=await spread(next,patch,signal,e=>notify({...e,
     progress:e.progress===undefined?undefined:(k+e.progress)/groups.length}));
    signal.throwIfAborted();
    next=result.next;reasons.add(result.reason)
   }
   const count=next.frames.filter((f,i)=>r.frames[i]!==f).length;
   save(next,'已传播到 '+count+' 帧。'+[...reasons].join(' · '))
  }));
  function pointer(e){
   if(!active(j))return false;
   const rf=j.rf;
   if(rf.busy||v.at!==j.n||e.button!==0||rf.stroke)return true;
   pause();e.preventDefault();
   const [x,y]=point(e);
   if(['sample','sampleFg'].includes(rf.tool)){
    const rgb=[...v.raw.getImageData(Math.min(v.w-1,Math.floor(x)),Math.min(v.h-1,Math.floor(y)),1,1).data.slice(0,3)];
    const fg=rf.tool==='sampleFg',key=fg?'foreground':'palette',r=recipe(j),colors=r[key]||[];
    if(!colors.some(c=>String(c)===String(rgb))){
     const palette=[...colors.slice(-15),rgb];
     save({...r,[key]:palette,...(fg?{v:2}:{})},'已采样 '+palette.length+(fg?' 种前景色。用「相连找回」点按遗漏处。':' 种背景色。用「相连去背」刷过残留和相邻背景。'))
    }
    return true
   }
   if(!R.frame(recipe(j),j.n)){error(Error('所选源帧未分析'));return true}
   if(R.frame(recipe(j),j.n).mute){error(Error('此帧已隐藏，请先点击「恢复此帧」'));return true}
   turn();redraw();
   v.ctx.canvas.setPointerCapture(e.pointerId);
   rf.stroke={id:e.pointerId,points:[],radius:rf.size/2,tool:rf.tool,amount:rf.amount,
    range:rf.range,tolerance:rf.tolerance,samples:recipe(j).palette||[],foreground:recipe(j).foreground||[]};
   move(e);return true
  }
  function move(e){
   v.hover=e;hover(e);
   const stroke=j.rf?.stroke;
   if(!stroke||stroke.id!==e.pointerId)return false;
   const p=point(e),q=stroke.points.at(-1)||p;stroke.points.push(p);
   const ctx=v.ctx;
   ctx.save();ctx.strokeStyle=ctx.fillStyle=['erase','shrink','colorOut','key'].includes(stroke.tool)?'#ff755866':'#6dffcc55';
   ctx.lineCap='round';ctx.lineWidth=2*stroke.radius;ctx.beginPath();
   if(q===p){ctx.arc(...p,stroke.radius,0,Math.PI*2);ctx.fill()}
   else{ctx.moveTo(...q);ctx.lineTo(...p);ctx.stroke()}
   ctx.restore();return true
  }
  function up(e,cancel=false){
   const rf=j.rf,options=rf?.stroke;
   if(!options||options.id!==e.pointerId)return false;
   if(!cancel)move(e);
   rf.stroke=null;
   if(cancel){redraw();return true}
   task('正在处理局部修正',async(signal,notify)=>{
    const r=recipe(j),f=R.frame(r,j.n),index=rf.index;
    const needRGB=['edge','detail','colorKeep','colorOut','recover','key','snap','purify'].includes(options.tool);
    const pixels=needRGB?v.raw.getImageData(0,0,v.w,v.h).data:null;
    const worker=rf.worker??=workerSession();
    let patch=await worker.send({op:'stroke',t:size(),r:{strength:r.strength,enabled:r.enabled},f,index,options,pixels});
    signal.throwIfAborted();
    if(!patch.mask){j.stage='done';j.message='笔刷范围内没有匹配像素，已保留原结果。';return}
    if(['recompute','infer'].includes(options.tool)){
     const {edits}=await nativeEdit(r,patch,options.tool,signal,notify);
     patch=edits.get(j.n);
     if(!patch?.mask)throw Error('没有可靠的新轮廓，已保留原结果');
     const guard=R.layer(f,index).guard;
     if(guard){
      const lock=R.decode(size(),guard),mask=R.decode(size(),patch.mask);
      for(let i=0;i<mask.length;i++)if(lock[i])mask[i]=0;
      patch.mask=VM.packAlpha(mask)
     }
    }
    signal.throwIfAborted();
    const split=options.tool==='transfer';
    if(split)patch.action='transfer';
    const out=split?R.transfer(size(),r,f,index,patch):R.apply(size(),f,index,patch);
    if(out===f)throw Error(split?'笔刷内没有主体像素':'此区域已确认保护，请先局部解锁');
    const next=R.change(r,new Map([[j.n,out]]));
    if(split){
     const before=R.resolve(size(),r,R.layer(f,0)),mask=R.decode(size(),patch.mask);
     for(let k=0;k<mask.length;k++)if(!before[k])mask[k]=0;
     patch.mask=VM.packAlpha(mask)
    }
    if(rf.auto&&local&&r.frames.length>1&&patch.action!=='reset'&&patch.action!=='release'){
     const result=await spread(next,patch,signal,notify);
     save(result.next,'已传播到 '+result.count+' 帧。'+result.reason)
    }
    else save(next,'已调整'+(r.frames.length===1?'当前画面。':'源帧 '+j.n+'。')+(local&&r.frames.length>1?'可撤销或传播到相邻帧。':'可撤销或重置。'))
   }).finally(()=>{if(live())redraw()});
   return true
  }
  function include(on){
   const r=recipe(j);
   j.rf.solo=false;save({...r,visible:r.visible.map((v,k)=>k?on:v)})
  }
  function finish(done){
   if(!view(j)||!j.rf.dirty&&!j.rf.preview||!j.rf.preview&&j.track.refine===recipe(j))return done(j.track);
   task('正在整理精修结果',async(signal,notify)=>{
    const rf=j.rf,r=recipe(j),worker=rf.worker??=workerSession();
    const samples=await worker.send({op:'freeze',t:size(),r},progress=>notify({progress}));
    signal.throwIfAborted();
    const track={...j.track,samples,refine:r};
    if(!VM.valid(track))throw Error('精修结果超出工程容量或无效，请缩短范围');
    if(live())done(track)
   })
  }
  return {pointer,move,up,include,finish}
 }
 return {markup,init,bind,draw,view,active,sync,close,recipe}
})();
