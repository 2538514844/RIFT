// The inspector holds only a selection and a temporary gesture. Saved projects
// continue to use ordinary SceneFX entries, including the original trim offset.
const SubjectCurveUI=(()=>{
 const SC=SubjectCurves,FX=SceneFX;
 let choice=null,drag=null,items=null;
 const tag=p=>p.lane+':'+p.id;
 function playState(){
  const b=$('scPlay');
  if(b)b.innerHTML=playing?ico('Pause')+'暂停':ico('Play')+'试播'
 }
 const options=(values,current)=>Object.entries(values).map(([v,s])=>'<option value="'+v+'" '+(current===v?'selected':'')+'>'+s+'</option>').join('');
 const iconButton=(id,icon,label)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'">'+ico(icon)+'</button>';
 function block(p){
  if(p.source.mask&&!p.source.mask.invert)return '<div id="subjectCurves" class="block subject-curves"></div>';
  if(p.lane==='v'&&doc.parts?.some(q=>q.mask&&!q.mask.invert&&Tracks.isOverlay(q.lane)))
   return '<div class="subject-jump" id="subjectJump" hidden></div>';
  return ''
 }
 function jump(){
  const root=$('subjectJump');if(!root)return;
  const layers=SceneFX.order(doc).filter(id=>Tracks.isOverlay(id)&&!doc.hide[id])
   .map(id=>Tracks.active(doc,id,f)).filter(p=>p?.source.mask&&!p.source.mask.invert).reverse();
  const ids=layers.map(tag).join(',');
  if(root.dataset.ids===ids)return;
  root.dataset.ids=ids;root.hidden=!layers.length;
  if(!layers.length){root.replaceChildren();return}
  root.innerHTML=(layers.length>1?'<select id="subjectTarget" aria-label="已有主体层">'+layers.map((p,i)=>
   '<option value="'+i+'">'+esc(LaneUI.label(p.lane))+' · '+esc(pool[p.source.asset].name)+'</option>').join('')+'</select>':'')+
   '<button id="openSubjectCurves">'+ico('Spline')+'编辑主体曲线'+ico('ArrowRight')+'</button>';
  click('openSubjectCurves',()=>{
   const p=layers[+$('subjectTarget')?.value||0];
   if(!p||blocked()||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source)return;
   stop();MaskUI.reset();trackUI.select(p);mode='edit';raw=false;inspect();buttons();paint();
   $('inspector').scrollTop=0;LaneUI.reveal(p.lane);canvasUI.show(true)
  })
 }
 function bind(p){
  jump();
  const root=$('subjectCurves');if(!root)return;
  const mix=FX.read(p),list=mix.effects;
  const s=root.entry={root,p,mix,list,project:doc,all:choice?.id===tag(p)&&choice.all};
  const match=choice?.id===tag(p)&&choice.i>=0&&list[choice.i]?.kind===choice.kind;
  select(s,match?choice.i:list.findIndex(SC.supports),match?choice.key:null)
 }
 function select(s,i,key){
  const {p,root,list}=s,e=list[i],kind=e?.kind;
  const k=key||SC.looks[kind]?.axis;
  choice={id:tag(p),i,key:k,kind,all:s.all};
  Object.assign(s,{i,e,k,view:null});
  const readOnly=doc.lock[p.lane]||doc.hide[p.lane]||proposal||toolPanel.pending;
  const tabs=['outer','outline','fill'].map(id=>{
   const added=list.some(q=>q.kind===id);
   return '<button data-accent="'+id+'" aria-pressed="'+(kind===id)+'" '+(readOnly&&!added?'disabled':'')+'>'+
    (added?'':ico('Plus'))+SC.looks[id].name+'</button>'
  }).join('');
  const axes={};
  list.forEach((effect,index)=>{
   if(!SC.supports(effect))return;
   const name=SC.looks[effect.kind].name+(list.filter(q=>q.kind===effect.kind).length>1?' '+(index+1):'');
   for(const [attr,param] of Object.entries(FX.specs[effect.kind].params))
    if(!param.color)axes[index+'-'+attr]=name+' · '+param.label
  });
  root.innerHTML='<div class="row bt"><h3>'+ico('Spline')+'主体曲线</h3><div class="row">'+
   (e?'<button id="scPlay" title="试听当前帧前后，每侧最多 18 帧，播完返回"></button>':'')+
   '<button id="scLibrary" title="保存或套用一组主体效果">'+ico('Layers3')+'预设</button></div></div>'+
   '<div class="row sc-tabs">'+tabs+'</div>'+
   (e?'<div class="row sc-axis"><select id="scAxis" aria-label="主体曲线参数">'+options(axes,i+'-'+k)+'</select>'+
    '<input type="color" id="scColor" aria-label="效果颜色" title="效果颜色">'+
    iconButton('scEnable',e.enabled?'Eye':'EyeOff',e.enabled?'停用此效果':'启用此效果')+
    iconButton('scDelete','Trash2','移除此效果')+'</div>'+
    '<div class="row sc-values"><span id="scAt"></span><input id="scValue" type="number" step="0.1" aria-label="当前帧数值"><span id="scUnit"></span>'+
    '<button id="scBeat" title="在播放头再加一次'+SC.looks[kind].name+'">'+ico('Plus')+'卡点</button></div>'+
    '<div class="graph"><svg id="scPlot" aria-label="主体效果曲线" xmlns="http://www.w3.org/2000/svg"></svg></div>'+
    '<div class="row sc-scale"><span id="scStart"></span><button id="scZoom" '+(p.d<=37?'disabled':'')+'></button><span id="scEnd"></span></div>'+
    '<div class="row sc-tools"><select id="scMode" aria-label="当前曲线段插值">'+options(Curves.modes)+'</select>'+
    iconButton('scPrev','ChevronLeft','上一个关键帧')+iconButton('scKey','Diamond','添加或删除关键帧 · K')+iconButton('scNext','ChevronRight','下一个关键帧')+'</div>':'')+
   '<div class="sc-note">'+(readOnly?'请先显示并解锁主体层，结束其他预览':!e?'把播放头移到重拍，点上方效果生成曲线':!e.enabled?'效果已停用，点眼睛可重新启用':'横拖调时间，上下调数值，紫色手柄调缓动')+'</div>';
  $('scLibrary').disabled=!!readOnly;
  click('scLibrary',()=>library(s));
  for(const b of root.querySelectorAll('[data-accent]'))b.onclick=()=>{
   const name=b.dataset.accent,n=kind===name?i:list.findIndex(q=>q.kind===name);
   stop();
   if(n>=0)return select(s,n);
   if(!ready(s))return;
   try{write(s,[...list,SC.pulse(name,f-p.start,p.d)],list.length)}
   catch(error){tell(error.message)}
  };
  if(!e)return;
  playState();
  click('scPlay',()=>{
   if(playing)return stop();
   if(blocked()||toolPanel.pending)return;
   raw=false;buttons();
   play(false,{start:Math.max(p.start,f-18),end:Math.min(p.start+p.d,f+19)})
  });
  $('scAxis').onchange=ev=>{
   const [index,axis]=ev.target.value.split('-');stop();select(s,+index,axis)
  };
  click('scZoom',()=>{choice.all=s.all=!s.all;s.view=null;sync()});
  click('scPrev',()=>seek(s,-1));click('scNext',()=>seek(s,1));
  if(!readOnly){
   click('scEnable',()=>replace(s,{...e,enabled:!e.enabled}));
   click('scDelete',()=>{const next=list.filter((_,index)=>index!==i);write(s,next,next.findIndex(SC.supports))});
   click('scBeat',()=>{
    try{replace(s,SC.pulse(kind,f-p.start,p.d,e),SC.looks[kind].axis)}catch(error){tell(error.message)}
   });
   click('scKey',()=>put(s,k,FX.at(e,k,f-p.start),'key'));
   $('scMode').onchange=ev=>{
    const a=structuredClone(e.keys[k]),j=s.segment;
    if(j<0)return;
    const {min,max}=FX.specs[kind].params[k];
    if(ev.target.value==='bezier')Curves.assign(a[j],a[j+1],Curves.controls(a[j],a[j+1],'linear',min,max));
    else Curves.set(a,j,ev.target.value);
    replace(s,{...e,keys:{...e.keys,[k]:a}})
   };
   for(const [id,attr] of [['scColor','color'],['scValue',k]]){
    const field=$(id),spec=FX.specs[kind].params[attr];
    if(!spec.color){field.min=spec.min;field.max=spec.max}
    field.onfocus=()=>stop();
    field.onchange=()=>put(s,attr,spec.color?field.value:field.valueAsNumber);
    field.onkeydown=ev=>{
     if(ev.key==='Enter')field.blur();
     if(ev.key==='Escape'){ev.stopPropagation();field.value=FX.at(e,attr,f-p.start);field.blur()}
    }
   }
   bindPlot(s)
  }
  sync()
 }
 function ready(s){
  const {p}=s;
  return !blocked(p.lane)&&!toolPanel.pending&&!doc.hide[p.lane]&&s.root.isConnected&&s.project===doc&&
   selectedMedia()?.source===p.source&&EditModel.item(doc,p)?.source===p.source
 }
 function write(s,list,i,key,frame=f){
  if(!ready(s))return;
  const {p,mix}=s;
  const result=EditModel.compose(doc,p,{...mix,effects:list});
  if(result.error)return tell(result.error);
  mutate(()=>{
   choice={id:tag(p),i,key,kind:list[i]?.kind,all:s.all};doc=result.doc;f=frame;raw=false
  },p.lane)
 }
 function changed(s,next){return s.list.map((q,i)=>i===s.i?next:q)}
 function replace(s,next,k=s.k,frame=f){
  if(JSON.stringify(s.e)===JSON.stringify(next))return;
  write(s,changed(s,next),s.i,k,frame)
 }
 function put(s,attr,value,op='value'){
  const t=f-s.p.start;
  if(t<0||t>=s.p.d)return tell('请把播放头移入主体片段');
  try{replace(s,FX.put(s.e,attr,t,value,op))}
  catch(err){tell(err.message);$(attr==='color'?'scColor':'scValue').value=FX.at(s.e,attr,t)}
 }
 function seek(s,dir){
  const {p,e,k}=s,offset=e.offset||0,at=f-p.start;
  const times=(e.keys[k]||[]).map(q=>q[0]-offset).filter(t=>t>=0&&t<p.d);
  const t=dir>0?times.find(t=>t>at):times.findLast(t=>t<at);
  if(t!==undefined){stop();go(p.start+t)}
 }
 function sync(){
  jump();
  const s=$('subjectCurves')?.entry;
  if(!s?.e)return;
  const {p,k}=s,e=drag?.s===s&&drag.next||s.e,spec=FX.specs[e.kind].params[k];
  const t=f-p.start,inside=t>=0&&t<p.d,offset=e.offset||0,points=e.keys[k]||[];
  const pivot=Math.max(0,points.findLastIndex(q=>q[0]<=t+offset));
  const segment=s.segment=points.length<2?-1:Math.min(pivot,points.length-2);
  const locked=!!(doc.lock[p.lane]||doc.hide[p.lane]||proposal||toolPanel.pending);
  $('scPlay').disabled=!inside||!!doc.hide[p.lane];
  const hit=points[pivot]?.[0]===t+offset;
  set('scAt',inside?'第 '+t+' 帧':'片段外');set('scUnit',spec.unit);
  if(document.activeElement!==$('scValue'))$('scValue').value=+FX.at(e,k,t).toFixed(2);
  if(document.activeElement!==$('scColor'))$('scColor').value=FX.at(e,'color',t);
  for(const id of ['scValue','scColor','scBeat','scKey'])$(id).disabled=locked||!inside;
  $('scEnable').disabled=$('scDelete').disabled=locked;
  $('scMode').disabled=locked||segment<0||!inside;
  $('scMode').value=points[segment]?.[2]?.mode||'linear';
  $('scBeat').disabled||=!!e.keys[SC.looks[e.kind].axis]?.some(q=>q[0]===t+offset);
  $('scPrev').disabled=!points.some(q=>q[0]>=offset&&q[0]-offset<Math.min(p.d,t));
  $('scNext').disabled=!points.some(q=>q[0]-offset>Math.max(-1,t)&&q[0]-offset<p.d);
  on($('scKey'),hit);
  const el=$('scPlot'),w=el.clientWidth,h=el.clientHeight;
  if(w<30||h<30)return;
  const span=s.all?p.d-1:Math.min(p.d-1,36),local=clamp(t,0,p.d-1);
  if(!s.view||!drag&&(local<s.view.from||local>s.view.to)){
   const from=clamp(local-Math.floor(span/2),0,p.d-1-span);
   const max=k==='amount'?100:Math.min(spec.max,Math.max(k==='width'?16:48,e.params[k]*1.3,...points.map(q=>q[1]*1.3)));
   s.view={from,to:from+span,max};
   set('scStart',from+'f');set('scEnd',s.view.to+'f');
   set('scZoom',p.d<=37?'整段':s.all?'放大局部':'查看整段');
   s.plot=null
  }
  const {from,to,max}=s.view;
  const x=n=>13+(n-from)/Math.max(1,to-from)*(w-26),y=v=>h-13-v/max*(h-26);
  if(!s.plot||e!==s.plot.e||w!==s.plot.w||h!==s.plot.h||pivot!==s.plot.pivot){
   const active={pivot,indices:[pivot],segment};
   drawCurvePlot(el,points.map(([n,...rest])=>[n-offset,...rest]),x,y,{
    ...spec,value:e.params[k],ease:'linear',active,cursor:'scCursor',visible:n=>n>=from&&n<=to,spacing:11
   });
   s.plot={e,w,h,pivot}
  }
  const cursor=$('scCursor');cursor.setAttribute('x1',x(t));cursor.setAttribute('x2',x(t));
  cursor.style.display=inside?'':'none'
 }
 function bindPlot(s){
  const el=$('scPlot'),{p,e,k}=s,offset=e.offset||0;
  const {min,max}=FX.specs[e.kind].params[k];
  el.onpointerdown=ev=>{
   if(ev.button!==0||drag||!s.view||!ready(s))return;
   ev.preventDefault();stop();
   if(raw){raw=false;buttons();paint()}
   const {p:point,h:side,index}=ev.target.dataset;
   const box=el.getBoundingClientRect(),{from,to,max:top}=s.view;
   const dx=(to-from)/(box.width-26),dy=top/(box.height-26);
   if(point==null&&!side){
    const t=clamp(Math.round(from+(ev.clientX-box.left-13)*dx),from,to);
    go(p.start+t);
    return
   }
   const i=+(point??index);
   drag={el,s,i,side,id:ev.pointerId,x:ev.clientX,y:ev.clientY,dx,dy,box,frame:f,shift:+ev.target.dataset.shift||0};
   el.setPointerCapture(ev.pointerId);
   if(!side){f=p.start+e.keys[k][i][0]-offset;updateTime();paintDraft(doc)}
  };
  el.onpointermove=ev=>{
   const g=drag;
   if(g?.s!==s||g.id!==ev.pointerId)return;
   const {i,side,x,y,dx,dy,box}=g;
   if(!g.next&&Math.hypot(ev.clientX-x,ev.clientY-y)<2)return;
   if(side){
    const a=structuredClone(e.keys[k]);
    Curves.handle(a,i,side,offset+s.view.from+(ev.clientX-box.left-13-g.shift)*dx,
     (box.bottom-13-ev.clientY)*dy,'linear',min,max);
    g.next={...e,keys:{...e.keys,[k]:a}}
   }else{
    g.next=SC.move(e,k,i,(ev.clientX-x)*dx,(y-ev.clientY)*dy,p.d);
    f=p.start+g.next.keys[k][i][0]-offset
   }
   const result=EditModel.compose(doc,p,{...s.mix,effects:changed(s,g.next)});
   if(result.error){cancel();return tell(result.error)}
   updateTime();paintDraft(result.doc)
  };
  el.onpointerup=ev=>{if(drag?.s===s&&drag.id===ev.pointerId)finish(true)};
  el.onpointercancel=el.onlostpointercapture=ev=>{if(drag?.s===s&&drag.id===ev.pointerId)cancel()}
 }
 function finish(commit){
  if(!drag)return;
  const {el,id,s,frame,next}=drag,target=f;
  drag=null;
  if(el.hasPointerCapture(id))el.releasePointerCapture(id);
  if(doc!==s.project)return;
  f=frame;
  if(commit&&ready(s)){
   if(next&&JSON.stringify(next)!==JSON.stringify(s.e))return replace(s,next,s.k,target);
   go(target);return
  }
  updateTime();paint()
 }
 function cancel(){finish(false)}
 function library(s){
  if(!ready(s))return;
  if(!items){
   items=[];
   try{
    const data=JSON.parse(localStorage.getItem(SC.schema));
    if(Array.isArray(data))items=data.slice(0,40).filter(SC.valid)
   }catch{}
  }
  const save=next=>{
   items=next;
   try{localStorage.setItem(SC.schema,JSON.stringify(next));tell('主体预设已更新')}
   catch{tell('无法写入本机存储，预设仅本次可用')}
  };
  const names=list=>list.filter(q=>SC.supports(q)&&q.enabled).map(q=>SC.looks[q.kind].name).join(' + ');
  const name=names(s.list);
  dialog('主体曲线预设','<p>保存本层已启用的发光、描边和闪色。套用时按当前播放头对齐，追加到已有特效之后，片段外的点不显示。</p>'+
   '<div class="row lane-name"><input id="scName" aria-label="主体预设名" placeholder="'+(name||'先添加一个主体效果')+'" maxlength="28">'+
   '<button class="subbtn" id="scSave" '+(!name?'disabled':'')+'>保存当前</button></div>'+
   items.map((item,i)=>'<div class="row curve-item"><button data-look="'+i+'" title="套用到当前主体">'+esc(item.name)+'</button>'+
    '<span class="dim">'+item.effects.length+' 个效果</span><button aria-label="删除预设" data-remove-look="'+i+'">'+ico('Trash2')+'</button></div>').join(''));
  click('scSave',()=>{
   try{
    const item=SC.capture(s.list,f-s.p.start,s.p.d,$('scName').value.trim()||name.slice(0,28));
    if(items.some(q=>q.name===item.name))return tell('同名预设已存在，请换个名字');
    if(items.length>=40)return tell('已有 40 个预设，请先删除不用的预设');
    save([item,...items]);closeDlg()
   }catch(error){tell(error.message)}
  });
  for(const b of all('[data-look]'))b.onclick=()=>{
   try{
    const list=SC.apply(s.list,items[+b.dataset.look],f-s.p.start,s.p.d);
    closeDlg();write(s,list,s.list.length)
   }catch(error){tell(error.message)}
  };
  for(const b of all('[data-remove-look]'))b.onclick=()=>{
   save(items.filter((_,i)=>i!==+b.dataset.removeLook));library(s)
  }
 }
 window.addEventListener('blur',cancel);
 return {block,bind,sync,playState,cancel,get dragging(){return !!drag}}
})();
