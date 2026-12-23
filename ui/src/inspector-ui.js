// Inspector. Each change starts from the same document used by the renderer.
const field=k=>'<div class="field">'+(k==='x'||k==='y'?k.toUpperCase():'')+'<input id="num'+k+'" type="number" step="0.1" aria-label="'+PARAMS[k][0]+'" min="'+PARAMS[k][1]+'" max="'+PARAMS[k][2]+'">'+(k==='x'||k==='y'?'':PARAMS[k][4])+'</div>';
const diamond=k=>'<button class="key" data-key="'+k+'" title="切换'+(k==='x'?'位置':PARAMS[k][0])+'关键帧">'+ico('Diamond')+'</button>';
function transformBlock(){
 let param=k=>'<div class="param"><label>'+PARAMS[k][0]+'</label><input type="range" class="fill" min="'+PARAMS[k][1]+'" max="'+PARAMS[k][2]+'" step=".1" id="sl'+k+'" aria-label="'+PARAMS[k][0]+'">'+field(k)+diamond(k)+'</div>';
 return '<div class="block"><div class="row bt"><h3>运镜关键帧</h3><button id="reset" title="清除这段运镜的关键帧">'+ico('RotateCcw')+'</button></div><div class="param"><label>位置</label><div class="kv">'+field('x')+field('y')+'</div>'+diamond('x')+'</div>'+param('scale')+param('rot')+param('opacity')+'</div>'
}
function curveBlock(){
 return '<div class="block curve"><div class="row bt"><h3>关键帧曲线</h3><select id="prop" aria-label="曲线属性">'+Object.entries(PARAMS).map(([k,v])=>'<option value="'+k+'" '+(prop===k?'selected':'')+'>'+v[0]+'</option>').join('')+'</select></div><div class="graph" title="点选起点编辑下一段，Shift 多选，一起拖动时间和数值"><svg id="graph" xmlns="http://www.w3.org/2000/svg"></svg></div><div class="row curvefoot"><div class="row"><button id="smooth" title="平滑插值">平滑</button><button id="linear" title="线性插值">线性</button></div><div class="row"><button id="pk" title="上一个关键帧">'+ico('ChevronLeft')+'</button><button id="kg" title="添加或删除当前关键帧">'+ico('Diamond')+'</button><button id="nk" title="下一个关键帧">'+ico('ChevronRight')+'</button></div></div>'+CurveUI.markup()+'</div>'
}
// Only show the affected parameter; keep the original values visible for review.
function deltaInfo(target,p){
 const unit=PARAMS[p.k][4],old=target.keys[p.k]||[],next=p.keys;
 const label={x:'最大横移',scale:'缩放峰值',rot:'最大转角',opacity:'起始不透明度'}[p.k];
 const metric=a=>p.k==='opacity'?(a.length?a[0][1]:100):a.length?Math.max(...a.map(q=>Math.abs(q[1]))):PARAMS[p.k][3];
 const fmt=n=>n+(unit==='px'?' px':unit);
 const t=new Set(old.concat(next).map(a=>a[0])),changed=[...t].filter(f=>old.find(q=>q[0]===f)?.[1]!==next.find(q=>q[0]===f)?.[1]).length;
 return '<div class="delta"><div class="cardline row"><span>'+label+'</span><b>'+fmt(metric(old))+' &nbsp;→&nbsp; <strong>'+fmt(metric(next))+'</strong></b></div><div class="cardline row"><span>关键帧变动</span><b>'+changed+' 处</b></div></div>'
}
function inspect(){
 toolPanel.reset();
 if(mode==='rhythm'&&panel==='controls')return RhythmUI.mount($('inspector'));
 const c=sel(),target=proposal?motionSource(proposal.id):c,asset=assetFor(target);
 const who='<div class="row who"><img class="mini-img" src="'+filesFor(asset)+'"><b>'+esc(target.lane==='fx'?'运镜 · '+target.fx:pool[asset].name)+'</b><span class="dim">'+tc(target.d)+'</span></div>';
 let body=$('inspector');
 if(panel==='layers'){LayerPanel.mount(body);return}
 if(panel==='tools'){
  if(proposal)body.innerHTML=who+'<div class="block explain">预览提案中。请先到 AI 助手应用或放弃。</div>';
  else toolPanel.mount(body,who);
  return
 }
 if(panel==='agent'){
  const tips=['左右摇摆减半，缩放别动','按节拍推近到 118%','加一点旋转，结尾回正','让画面慢慢淡入'];
  body.innerHTML=who+'<div class="block proposal"><div class="bt row"><h3>'+ico('Sparkles')+(proposal?'运镜提案':'调整选中片段')+'</h3><span class="tag">本地规则演示</span></div>'+
   (proposal?'<div class="quote">'+esc(proposal.query)+'</div><p>'+proposal.note+'</p>'+deltaInfo(target,proposal)+'<div class="row review"><button id="ab" class="subbtn">'+ico('Columns2')+'分屏</button><button id="before" class="subbtn">'+ico('Play')+'原版</button><button id="listen" class="subbtn">'+ico('Play')+'提案</button></div><div class="row" style="margin-top:16px"><button class="accent" id="accept">应用提案</button><button id="reject">放弃</button></div>':'<p>点选一种指令，先试听，再决定是否修改关键帧。演示只识别下列几类指令，不会向模型发送文件。</p>')+
   '</div><div class="block proposal"><div class="bt row"><h3>试试这些指令</h3></div>'+tips.map(t=>'<button class="suggest">'+ico('ArrowUp')+t+'</button>').join('')+'</div>';
  all('.suggest').forEach(el=>el.onclick=()=>propose(el.textContent));
  if(proposal){
   click('ab',()=>{stop();if(sel().id!==target.id)selectClip(target.id);chooseMode(mode==='compare'?'edit':'compare');dock('main')});
   function audition(after){
    stop();selectClip(target.id);mode='edit';raw=false;draft=after;
    buttons();dock('main');timeline();paint();play(true)
   }
   click('before',()=>audition(false));click('listen',()=>audition(true));
   click('accept',()=>decide(true));click('reject',()=>decide(false));buttons()
  }
  return
 }
 const part=Tracks.find(doc,trackUI.selection);
 if(Tracks.isTitle(part?.lane)&&mode!=='motion'){
  body.innerHTML='<div class="row who">'+ico('Type')+'<b>'+esc(part.source.title)+'</b><span class="dim">'+tc(part.d)+'</span></div>'+LaneUI.picker(part)+AnchorUI.block(part)+TypeUI.block(part)+FXUI.block(part)+Placement.block(part);
  Placement.bind(part);TypeUI.bind(part);FXUI.bind(part);LaneUI.bindPicker(part);AnchorUI.bind(part);return
 }
 const media=selectedMedia();
 if(media?.source.adjustment){
  body.innerHTML='<div class="row who">'+ico('Layers3')+'<b>调整层</b><span class="dim">'+tc(media.d)+'</span></div>'+LaneUI.picker(media)+FXUI.block(media)+trimBlock(media);
  LaneUI.bindPicker(media);FXUI.bind(media);bindTrim(media);return
 }
 const visual=media&&(media.lane==='v'||Tracks.isOverlay(media.lane));
 const mask=visual&&mode==='edit'&&(!part||Tracks.isOverlay(part.lane))&&MaskUI.editing(media);
 if(!mask)MaskUI.reset();
 const composition=()=>mask?MaskUI.block(media):SubjectCurveUI.block(media)+AnchorUI.block(media)+MaskUI.block(media)+FXUI.block(media)+Placement.block(media);
 const bindComposition=()=>{MaskUI.bind(media);if(!mask){SubjectCurveUI.bind(media);FXUI.bind(media);Placement.bind(media);AnchorUI.bind(media)}};
 if(media&&Tracks.isMedia(media.lane)){
  const a=pool[media.source.asset];
  const badge=Tracks.isAudio(media.lane)?ico('Music2'):'<img class="mini-img" src="'+esc(a.src)+'">';
  body.innerHTML='<div class="row who">'+badge+'<b>'+esc(LaneUI.label(media.lane))+' · '+esc(a.name)+'</b><span class="dim">'+tc(media.d)+'</span></div>'+LaneUI.picker(media)+(Tracks.isOverlay(media.lane)?composition():'')+trimBlock(media)+soundBlock(media);
  LaneUI.bindPicker(media);bindTrim(media);bindSound(media);if(Tracks.isOverlay(media.lane))bindComposition();return
 }
 const showTrim=media&&(!trackUI.selection||Tracks.isMedia(trackUI.selection.lane))&&mode!=='motion';
 const mainHeader=showTrim?'<div class="row who"><img class="mini-img" src="'+esc(pool[media.source.asset].src)+'"><b>'+esc(pool[media.source.asset].name)+'</b><span class="dim">'+tc(media.d)+'</span></div>':who;
 body.innerHTML=mainHeader+(showTrim?composition()+trimBlock(media)+soundBlock(media):'')+(mode==='motion'?curveBlock()+transformBlock():transformBlock()+curveBlock())+(proposal?'<div class="block explain">预览提案中。请先到 AI 助手应用或放弃。</div>':'');
 if(showTrim){bindComposition();bindTrim(media);bindSound(media)}
 $('prop').onchange=e=>{prop=e.target.value;graph();syncParams();timeline()};
 click('reset',()=>!cannotRemoveMotion(sel().id)&&mutate(()=>{sel().keys={};sel().fx='';sel().ease='smooth'},'fx'));
 for(let k of Object.keys(PARAMS)){
  let sl=$('sl'+k),num=$('num'+k);
  num.onfocus=()=>stop();
  num.onchange=()=>{
   if(num.value===''||cannotAdd('fx')||cannotInsertKey(k)){num.blur();return syncParams()}
   if(!mutate(()=>{writeParam(k,+num.value)},'fx')){num.blur();syncParams()}
  };
  num.onkeydown=e=>{
   if(e.key==='Enter')num.blur();
   if(e.key==='Escape'){
    e.preventDefault();e.stopPropagation();
    num.value=+at(c,k,current().local).toFixed(1);num.blur()
   }
  };
  if(sl)CurveUI.bindSlider(sl,k);
 }
 all('[data-key]').forEach(el=>el.onclick=()=>key(el.dataset.key,el.dataset.key==='x'));

 click('kg',()=>key(prop));click('pk',()=>jump(-1));click('nk',()=>jump(1));
 CurveUI.bindGraph($('graph'));
 syncParams();graph()
}
function writeParam(k,v){
 let {c,local}=current();prop=k;$('prop').value=prop;

 put(c,k,local,v);if(!c.fx)c.fx='自定变换'
}
function key(k,both=false){
 if(cannotAdd('fx'))return;
 const {c,local}=current(),remove=(c.keys[k]||[]).some(p=>p[0]===local),names=both?['x','y']:[k];
 if(!remove&&names.some(cannotInsertKey))return;
 if(remove&&Object.entries(c.keys).every(([id,pts])=>names.includes(id)&&pts.every(([t])=>t===local))&&cannotRemoveMotion(c.id))return;
 mutate(()=>{
  for(let name of names){
   if(remove){c.keys[name]=(c.keys[name]||[]).filter(p=>p[0]!==local);if(!c.keys[name].length)delete c.keys[name]}
   else put(c,name,local,at(c,name,local))
  }
  prop=k;c.fx=Object.keys(c.keys).length?c.fx||'自定变换':''
 },'fx')
}
function jump(dir){
 stop();const {c,start,local}=current();let a=(live(c).keys[prop]||[]).map(p=>p[0]),t=dir>0?a.find(v=>v>local):a.reverse().find(v=>v<local);
 if(t!=null)go(start+t)
}
function syncParams(){
 if(!$('prop'))return;
 const {c,local}=current(),view=live(c);
 for(let k of Object.keys(PARAMS)){
  let v=+at(view,k,local).toFixed(1),num=$('num'+k),sl=$('sl'+k);
  if(num!==document.activeElement)num.value=v;
  if(sl){sl.value=v;rangePaint(sl)}
 }
 all('[data-key]').forEach(el=>el.classList.toggle('has',(view.keys[el.dataset.key]||[]).some(p=>p[0]===local)));
 on($('kg'),(view.keys[prop]||[]).some(p=>p[0]===local));cursorLine();CurveUI.sync()
}
function cursorLine(){if($('gc')){let {c,local}=current(),x=13+local/(c.d-1)*($('graph').clientWidth-26);$('gc').setAttribute('x1',x);$('gc').setAttribute('x2',x)}}
function plotPath(points,x,y,w,ease,min,max,value){
 let path='M'+(points.length?Math.min(0,x(points[0][0])):0)+' '+y(points[0]?.[1]??value);
 for(const [i,p] of points.entries()){
  const a=points[i-1],to=x(p[0]),next=y(p[1]),mode=a?.[2]?.mode||ease;
  if(!a||mode==='linear')path+=' L'+to+' '+next;
  else if(mode==='hold')path+=' H'+to+' V'+next;
  else {
   const [,b,d]=Curves.controls(a,p,ease,min,max);
   path+=' C'+[x(b[0]),y(b[1]),x(d[0]),y(d[1]),to,next].join(' ')
  }
 }
 return path+' H'+(points.length?Math.max(w,x(points.at(-1)[0])):w)
}
function curvePath(c,k,x,y,w){
 const [,min,max,value]=PARAMS[k];
 return plotPath(c.keys[k]||[],x,y,w,c.ease,min,max,value)
}
function drawCurvePlot(el,points,x,y,{ease,min,max,unit,value,active,cursor,visible=()=>true,spacing=0}){
 const w=el.clientWidth,h=el.clientHeight;
 const area=cursor+'-area',path=plotPath(points,x,y,w,ease,min,max,value);
 let grid='';
 for(let n=1;n<6;n++)grid+='<path d="M'+w*n/6+' 0V'+h+' M0 '+h*n/6+'H'+w+'" stroke="#262933" stroke-width="1"/>';
 const {svg,selected}=CurveUI.handles(points,x,y,active,ease,min,max,visible,spacing);
 let dots=svg;
 points.forEach(([t,v],i)=>{
  if(visible(t))dots+='<circle data-p="'+i+'" cx="'+x(t)+'" cy="'+y(v)+'" r="4" fill="'+(selected.has(i)?'#73f5cf':'#16191c')+'" stroke="#73f5cf" stroke-width="2"><title>'+t+'f · '+v+unit+'</title></circle>'
 });
 el.innerHTML='<defs><linearGradient id="'+area+'" x2="0%" y2="100%"><stop offset="0%" stop-color="#55e5bb" stop-opacity=".23"/><stop offset="100%" stop-color="#55e5bb" stop-opacity="0"/></linearGradient></defs>'+grid+'<path d="'+path+' V'+h+'H0Z" fill="url(#'+area+')"/><path d="'+path+'" stroke="#6ef3cb" fill="none" stroke-width="2"/><line id="'+cursor+'" y1="0" y2="'+h+'" stroke="#ff826f" stroke-width="1" stroke-dasharray="3 3"/>'+dots
}
function graph(){
 const el=$('graph');if(!el)return;
 const c=live(sel()),w=el.clientWidth,h=el.clientHeight;if(w<30)return;
 let a=c.keys[prop]||[],values=a.map(p=>p[1]).concat([PARAMS[prop][3]]);
 const {pivot,segment}=CurveUI.active();
 for(let i=0;i<a.length-1;i++){
  if(i===segment||i===pivot-1||['bezier','over','back'].includes(a[i][2]?.mode)){
   const controls=Curves.controls(a[i],a[i+1],c.ease,PARAMS[prop][1],PARAMS[prop][2]);
   values.push(controls[1][1],controls[2][1])
  }
 }
 let low=Math.min(...values),high=Math.max(...values),b=Math.max((high-low)*.1,prop==='rot'?2:4);
 let lo=CurveUI.bounds?.lo??low-b,hi=CurveUI.bounds?.hi??high+b;el.bounds={lo,hi};
 const x=t=>13+t/(c.d-1)*(w-26),y=v=>h-13-(v-lo)/(hi-lo)*(h-26);
 const [,min,max,value,unit]=PARAMS[prop];
 drawCurvePlot(el,a,x,y,{ease:c.ease,min,max,value,unit,active:CurveUI.active(),cursor:'gc'});
 cursorLine();CurveUI.sync()
}
function propose(q){
 if(!proposal && cannotAdd('fx'))return;
 const id=proposal?proposal.id:sel().id;
 if(doc.lock.fx||doc.hide.fx){tell('请先解锁并显示运镜轨');return}
 stop();if(sel().id!==id)selectClip(id);let next=suggest(sel(),q);
 if(!next){panel='agent';buttons();inspect();dock('agent');tell('原型仅支持摇摆、缩放、旋转和淡入');return}
 proposal=next;draft=true;raw=false;mode='compare';prop=next.k;panel='agent';$('ask').value='';
 render();dock('main');tell('本地提案已生成 · 拖动分界线对比，在 AI 助手中确认')
}
function decide(apply){
 if(!proposal)return;
 stop();const ref=proposal;proposal=null;draft=true;if(sel().id!==ref.id)selectClip(ref.id);
 if(apply){checkpoint();keySelection=null;Object.assign(sel(),patched(sel(),ref))}
 mode='edit';prop=ref.k;panel='controls';raw=false;render();dock('main');tell(apply?'已应用，可撤销':'已放弃，保留上次编辑')
}
