// Edit source-time boundaries locally. Only confirmed edits enter history.
const TimeUI=(()=>{
 const num=(id,value,min,max,step=1)=>'<input type="number" id="'+id+'" value="'+value+'" min="'+min+'" max="'+max+'" step="'+step+'">';
 const short=n=>+n.toFixed(5);
 const label=(p,a)=>TimeMap.frozen(p.source)?'定格 · 源帧 '+TimeMap.frame(p.source,0,a):
  '源帧 '+TimeMap.frame(p.source,0,a)+' → '+TimeMap.frame(p.source,p.d-1,a);
 function block(p){
  const c=p.source,a=pool[c.asset];
  if(a?.kind!=='video'||Tracks.isAudio(p.lane))return '';
  if(TimeMap.frozen(c))return '<div class="block"><div class="row bt"><h3>定格时长</h3><div class="row time-small">'+
   num('freezeDuration',p.d,1,span(doc)-p.start)+' 帧<button class="subbtn" id="resizeFreeze">应用</button></div></div></div>';
  return '<div class="block time-controls"><div class="row bt"><h3>时间</h3><span class="dim">'+(a.fps||30)+' fps · '+(c.time?c.time.spans.length+' 段映射':'原速')+'</span></div>'+
   '<div class="row split-actions"><button class="subbtn" id="freezeFrame" title="当前源帧生成独立静音叠画">定格叠画</button>'+
   '<button class="subbtn" id="remapTime">变速与倒放</button></div></div>'
 }
 function apply(p,result){
  if(result.error)return tell(result.error);
  if(toolPanel.pending||blocked(p.lane))return;
  if(!$('shade').hidden)closeDlg();
  if(JSON.stringify(result.doc)===JSON.stringify(doc))return;
  mutate(()=>{doc=result.doc;trackUI.selection=result.item.lane==='v'?null:result.item;keySelection=null},p.lane)
 }
 function freeze(p){
  if(blocked(p.lane)||toolPanel.pending)return;
  const rect=mainBox(doc,f,pool);
  const a=pool[p.source.asset];
  rect.scale=rect.w*100/Geometry.base(a,false).w;
  const result=EditModel.freeze(doc,p,f,pool,LaneUI.layout(),rect);
  if(result.error)return tell(result.error);
  apply(p,result);LaneUI.reveal(result.item.lane);canvasUI.show(true);
  tell('定格 '+result.item.d+' 帧 · 已新建静音画面轨')
 }
 function editor(p){
  if(blocked(p.lane)||toolPanel.pending)return;
  const c=p.source,asset=pool[c.asset],list=TimeMap.spans(c),local=clamp(f-p.start,0,p.d-1);
  dialog('变速与时间重映射',
   '<div class="time-map"><p>按 30 fps 工程帧计时。片内和源时间都填写起点、终点边界，终点不含。源时间允许小数。选贝塞尔可拖紫色手柄调整速度。</p>'+
   '<div class="row"><label>时间段</label><select id="timeSpan">'+list.map(([a,b],i)=>'<option value="'+i+'" '+(a[0]<=local&&local<b[0]?'selected':'')+'>'+a[0]+' – '+b[0]+' 帧 · '+short((b[1]-a[1])/(b[0]-a[0]))+'×</option>').join('')+'</select><button id="splitTime" class="subbtn">在 '+local+' 帧分段</button></div>'+
   '<div class="row"><label>片内区间</label>'+num('timeStart',0,0,p.d-1)+' 至 '+num('timeEnd',p.d,1,p.d)+'</div>'+
   '<div class="row"><label>源时间</label>'+num('sourceStart',0,0,asset.frames,'any')+' 至 '+num('sourceEnd',p.d,0,asset.frames,'any')+'</div>'+
   '<div class="row"><label>插值</label><select id="timeEase">'+TimeMap.modes.map(k=>'<option value="'+k+'">'+Curves.modes[k]+'</option>').join('')+'</select>'+
    '<button id="reverseTime" class="subbtn">交换首尾</button></div>'+
   '<svg id="speedGraph" viewBox="0 0 360 68" aria-label="横向为工程时间，纵向为源时间"></svg>'+
   '<div class="row"><label>恒定倍速</label>'+num('speedValue',.5,.01,100,'any')+
   '<button class="subbtn" id="speedSet">设定</button><button class="subbtn" id="timeReverse">区间倒放</button></div>'+
   '<label class="row"><input type="checkbox" id="speedFit">整段按倍速改变时长，后续主画面随之移动</label>'+
   '<p id="timeNote">局部设置保持总时长和区间外的内容。分离原声仍对齐时同步变速，音调随速度变化。</p>'+
   '<div class="row"><button id="timeReset">恢复原速</button><button class="accent" id="timeApply">应用映射</button></div></div>');
  const read=id=>$(id).valueAsNumber;
  const fail=msg=>{set('timeNote',msg);$('timeNote').classList.add('warn')};
  const get=()=>list[+$('timeSpan').value];
  const mode=()=>$('timeEase').value;
  let custom,drag;
  function mapping(){
   const a=read('timeStart'),b=read('timeEnd'),x=read('sourceStart'),y=read('sourceEnd');
   if(![a,b].every(Number.isInteger)||a<0||b<=a||b>p.d||![x,y].every(Number.isFinite)||Math.min(x,y)<0||Math.max(x,y)>asset.frames)return;
   const map=TimeMap.replace(c,a,b,x,y,mode());
   if(mode()==='bezier'){
    const s=map.spans.find(([q])=>q[0]===a),prior=get();
    s[0][2].out=custom?.[0]||prior[0][2]?.out||[.25,0];s[1][2]={in:custom?.[1]||prior[1][2]?.in||[.25,0]};
    // Clip handles to the source interval, including after reversal.
    for(const [q,side] of [[s[0],'out'],[s[1],'in']]){
     const [t,v]=q[2][side];q[2][side]=[t,clamp(q[1]+v,Math.min(x,y),Math.max(x,y))-q[1]]
    }
   }
   return map
  }
  function draw(){
   const map=mapping();
   if(!map)return html('speedGraph','');
   let path='',handles='';
   const selected=read('timeStart'),manual=mode()==='bezier';
   const d0=manual?selected:0,d1=manual?read('timeEnd'):p.d;
   const low=manual?Math.min(read('sourceStart'),read('sourceEnd')):0;
   const high=manual?Math.max(read('sourceStart'),read('sourceEnd')):asset.frames;
   const pos=q=>[8+(q[0]-d0)/(d1-d0)*344,60-(q[1]-low)/(high-low||1)*52].join(' ');
   for(const [a,b] of map.spans){
    const ctrl=Curves.controls(a,b,'linear',0,asset.frames);
    if(manual){
     if(a[0]!==selected)continue;
     for(const i of [1,2]){
      const [x,y]=pos(ctrl[i]).split(' ');
      handles+='<path d="M'+pos(ctrl[i===1?0:3])+' L'+pos(ctrl[i])+'" stroke="#baa3f6"/>'+
       '<circle cx="'+x+'" cy="'+y+'" data-control="'+i+'" r="5" fill="#baa3f6"/>'
     }
    }
    path+='M'+pos(a)+' C'+ctrl.slice(1).map(pos).join(' ')
   }
   html('speedGraph','<path d="'+path+'" stroke="#68efcb" stroke-width="2" fill="none"/>'+handles)
  }
  const graph=$('speedGraph');
  graph.onpointerdown=e=>{
   if(!e.target.dataset.control||e.button!==0)return;
   const s=mapping()?.spans.find(([a])=>a[0]===read('timeStart'));
   if(!s)return;
   drag={id:e.pointerId,which:+e.target.dataset.control,prior:custom};
   custom=[s[0][2].out,s[1][2].in];graph.setPointerCapture(e.pointerId)
  };
  graph.onpointermove=e=>{
   if(!drag||e.pointerId!==drag.id)return;
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(graph.getScreenCTM().inverse());
   const x=clamp((p.x-8)/344,0,1),y=clamp((60-p.y)/52,0,1);
   const from=read('sourceStart'),to=read('sourceEnd'),v=Math.min(from,to)+y*Math.abs(from-to);
   if(drag.which===1)custom[0]=[x,v-from];else custom[1]=[1-x,v-to];
   draw()
  };
  graph.onpointerup=()=>{drag=null};
  graph.onpointercancel=graph.onlostpointercapture=()=>{if(drag){custom=drag.prior;drag=null;draw()}};
  const sources=()=>{
   custom=null;
   const a=read('timeStart'),b=read('timeEnd');
   if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>p.d||a>=b)return;
   $('sourceStart').value=TimeMap.bounds(c,a)[0];$('sourceEnd').value=TimeMap.bounds(c,b-1)[1];
   draw()
  };
  function load(){
   const [a,b]=get();
   $('timeStart').value=a[0];$('timeEnd').value=b[0];$('timeEase').value=a[2]?.mode||'linear';sources()
  }
  for(const id of ['timeStart','timeEnd'])$(id).oninput=sources;
  for(const id of ['timeEase','sourceStart','sourceEnd'])$(id).oninput=draw;
  $('timeSpan').onchange=load;load();
  function write(map,d){
   if(!map&&map!==null)return fail('请检查时间区间及源时间，素材边界为 0 至 '+asset.frames);
   const result=EditModel.remap(doc,p,pool,map,d);
   if(result.error)return fail(result.error);
   apply(p,result)
  }
  function reverse(){
   const a=$('sourceStart'),b=$('sourceEnd');[a.value,b.value]=[b.value,a.value];draw()
  }
  click('reverseTime',reverse);
  click('timeReverse',()=>{reverse();$('timeEase').value='linear';write(mapping())});
  click('splitTime',()=>write(TimeMap.split(c,local)));
  $('splitTime').disabled=list.some(s=>s[0][0]===local);
  click('speedSet',()=>{
   const speed=read('speedValue');
   if(!(speed>=.01&&speed<=100))return fail('速度需在 0.01 到 100 倍之间');
   if($('speedFit').checked){
    const x=list[0][0][1],y=list.at(-1)[1][1],d=Math.round(Math.abs(y-x)/speed);
    if(d<3||d>18000)return fail('变速后需保留 3 到 18000 帧');
    return write({v:1,spans:[TimeMap.segment(0,d,x,y)]},d)
   }
   const x=read('sourceStart');
   $('sourceEnd').value=x+(read('timeEnd')-read('timeStart'))*speed;
   $('timeEase').value='linear';
   write(mapping())
  });
  click('timeApply',()=>write(mapping()));
  click('timeReset',()=>write(null,Math.min(p.d,asset.frames-c.sourceIn)))
 }
 function bind(p){
  if($('freezeFrame')){
   click('freezeFrame',()=>freeze(p));click('remapTime',()=>editor(p))
  }
  if($('resizeFreeze'))click('resizeFreeze',()=>apply(p,EditModel.trim(doc,p,0,$('freezeDuration').valueAsNumber-p.d,pool)))
 }
 return {block,bind,label,freeze}
})();
