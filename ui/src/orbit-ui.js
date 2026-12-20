// Author the closed band in plan view. Teal is near the camera, violet far.
const OrbitUI=(()=>{
 const T=Typography;
 const label=id=>id==='v'?'主画面':LaneUI.label(id);
 const item=id=>id==='v'?EditModel.item(doc,{lane:id,id:picture().c.id}):Tracks.active(doc,id,f);
 function sources(){
  return ['v',...LaneUI.layout().video.filter(lane=>!item(lane)?.source.adjustment)]
 }
 function matteOnly(id){
  return SceneFX.order(doc).some(lane=>{
   const p=item(lane);
   if(!p||doc.hide[lane])return false;
   const m=SceneFX.read(p).matte;
   return m?.only&&m.lane===id
  })
 }
 function subject(){
  return SceneFX.order(doc).slice().reverse().find(id=>{
   if(doc.hide[id]||Tracks.isTitle(id))return false;
   const p=item(id),m=p?.source.mask;
   return p&&!p.source.adjustment&&(m&&!m.invert||p.source.mix?.matte)&&!matteOnly(id)
  })||''
 }
 function enable(o){
  return {...o,layout:'orbit',...(!o.orbit3D?{orbit3D:Orbit3D.create()}:{}),
   ...(o.layout!=='orbit'&&!o.orbit3D?{angle:o.angle||90}:{}),subject:o.subject||subject()}
 }
 const labels={radiusX:'横向半径',radiusY:'纵深半径',speed:'速度 °/秒',angle:'起始角',size:'字号'};
 function block(o,pick,numbers){
  const q=o.orbit3D;
  const list=[['','自由中心 · 无遮挡'],...sources().map(id=>[id,label(id)+(item(id)?.source.mask?' · 蒙版':'')])];
  if(o.subject&&!list.some(([id])=>id===o.subject))list.push([o.subject,label(o.subject)+' · 暂不可用']);
  const target=pick('type-subject','中心与遮挡',list,o.subject)+
   '<div class="orbit-status"><p id="orbitHint"></p><div class="row">'+
   '<button class="subbtn" id="orbitExisting">绑定可见主体</button>'+
   '<button class="subbtn" id="orbitPick">点击指定主体</button><button class="subbtn" id="orbitAuto">一键选主体</button><button class="subbtn" id="orbitBox">框选并绑定</button>'+
   '<button class="subbtn" id="orbitEditMask">编辑主体蒙版</button>'+
   '<button class="subbtn" id="orbitVideo">逐帧跟踪人物</button><button class="subbtn" id="orbitTrack">快速跟踪主体</button></div></div>';
  const direction=pick('type-direction','方向',[[1,'正向'],[-1,'反向']],o.direction);
  const preset='<div class="row orbit-presets"><button id="typeCircle" class="subbtn">正圆</button><button id="typeEllipse" class="subbtn">椭圆</button>'+
   (q?'<button id="typeSquare" class="subbtn">圆角框</button><button id="typeRipple" class="subbtn">波浪</button>':'')+'</div>';
  if(!q)return target+'<button class="subbtn" id="upgradeOrbit">升级为 3D 环绕</button>'+preset+
   numbers(['radiusX','radiusY','tilt','speed','angle','perspective'])+direction;
  function sliders(keys){
   return keys.map(k=>{
    const nested=Object.hasOwn(Orbit3D.fields,k),[name,min,max]=(nested?Orbit3D.fields:T.fields)[k];
    const title=labels[k]||name,value=(nested?q:o)[k],step=k==='waves'?1:.1;
    const attr='min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"';
    return '<div class="orbit-slider"><label for="type-'+k+'">'+esc(title)+'</label>'+
     '<input type="range" class="fill" data-orbit-range="'+k+'" '+attr+' aria-label="'+esc(title)+'滑杆">'+
     '<input type="number" id="type-'+k+'" '+attr+'></div>'
   }).join('')
  }
  return target+preset+
   '<svg id="orbitShape" viewBox="-150 -79 300 158" aria-label="轨道俯视图，拖动八个控制点改变轮廓"></svg>'+
   '<p class="fx-help">俯视图 · 拖圆点局部塑形，青色为近侧。整体位置和缩放可在预览框调整。</p>'+
   sliders(['radiusX','radiusY','tilt','size','height','arc','angle','speed'])+direction+
   sliders(['thickness','power','wave','waves','perspective'])+
   '<label class="type-field">侧面颜色<input type="color" id="orbitSide" value="'+q.side+'"></label>'+
   '<label class="row orbit-check"><input id="orbitBack" type="checkbox" '+(q.readBack?'checked':'')+'> 远侧字正向可读</label>'+
   '<p class="fx-help">在「空间」调整 XYZ 旋转、深度和锚点。字距与颜色在「样式」中设置。</p>'
 }
 function sync(){
  if(!$('orbitHint'))return;
  const id=$('type-subject').value,p=item(id||'v'),s=p?.source;
  const available=id&&s&&!s.adjustment&&!doc.hide[id]&&!matteOnly(id);
  const hasMask=available&&s.mask;
  const canExtract=!!s&&!s.mask&&!s.adjustment&&!doc.hide[p.lane]&&!matteOnly(p.lane);
  const video=hasMask&&!hasMask.invert&&pool[s.asset]?.kind==='video'&&!TimeMap.frozen(s);
  const track=!video?'':hasMask.track?' 已按源帧跟踪。':
   hasMask.follow==='clip'?' 若人物移动，请自动跟踪主体。':' 要跟踪人物，请将蒙版跟随设为「所在画面」。';
  const status=!id?'尚未绑定。选择带蒙版的主体，或从主画面提取。':
   !available?'此帧没有可见主体，请检查时长、显隐和轨道遮罩。':
   hasMask?.invert?'当前是反选背景，请改绑保留人物的主体层。':
   hasMask||s.mix?.matte?'主体遮住远侧，近侧从主体前方经过。'+track:
   '此层没有蒙版。完全不透明的画面会遮住整段远侧文字。';
  if($('orbitHint').textContent!==status)set('orbitHint',status);
  $('orbitHint').classList.toggle('ready',!!available&&!hasMask?.invert&&!!(hasMask||s.mix?.matte));
  const existing=subject();
  toggle('orbitExisting',!!existing&&existing!==id);
  toggle('orbitPick',canExtract);toggle('orbitAuto',canExtract);toggle('orbitBox',canExtract);
  toggle('orbitEditMask',!!hasMask);
  toggle('orbitVideo',!!video&&hasMask.follow==='clip'&&!hasMask.track);
  toggle('orbitTrack',!!video&&hasMask.follow==='clip'&&!hasMask.track)
 }
 let drag=null;
 function cancel(){
  if(!drag)return;
  const old=drag;drag=null;
  if(old.svg.hasPointerCapture(old.id))old.svg.releasePointerCapture(old.id);
  if(old.svg.isConnected){old.draw(old.o);paint()}
 }
 function bind(p,o,write){
  const q=o.orbit3D;
  sync();
  click('orbitExisting',()=>{const id=subject();if(id)write({...o,subject:id})});
  click('orbitEditMask',()=>{const src=item(o.subject);if(src?.source.mask)MaskUI.open(src)});
  click('orbitVideo',()=>{
   if(blocked(p.lane)||toolPanel.pending||!o.subject)return;
   const src=item(o.subject);
   if(!src?.source.mask||f<p.start||f>=p.start+p.d)return tell('请将播放头移入文字和主体片段');
   VideoMatteUI.start({...src,matte:MaskModel.sample(src.source.mask,f-src.start)},'both',src.d>180?30:0)
  });
  click('orbitTrack',()=>{
   if(blocked(p.lane)||toolPanel.pending||!o.subject)return;
   if(f<p.start||f>=p.start+p.d)return tell('请将播放头移入文字片段');
   MaskTrackUI.linked(item(o.subject))
  });
  function extract(mode){
   const src=item(o.subject||'v');
   if(!src||src.source.mask||blocked(p.lane,src.lane)||toolPanel.pending)return;
   if(f<p.start||f>=p.start+p.d)return tell('请将播放头移入文字片段');
   PenUI.open(src,mode,mask=>{
    if(blocked(p.lane,src.lane)||toolPanel.pending)return;
    const result=EditModel.orbitSubject(doc,p,src,mask,LaneUI.layout());
    if(result.error)return tell(result.error);
    closeDlg();
    if(mutate(()=>{doc=result.doc;trackUI.selection=result.item},src.lane,p.lane)){
     LaneUI.reveal(result.subject.lane);
     tell('已提取透明主体并绑定环绕文字，可一次撤销')
    }
   })
  }
  click('orbitPick',()=>extract('pick'));click('orbitBox',()=>extract('box'));click('orbitAuto',()=>extract('auto'));
  function preset(radiusY,power,wave){
   const next={...o,radiusY};
   if(q)next.orbit3D={...q,radii:Array(8).fill(1),power,wave,waves:2};
   write(next)
  }
  click('typeCircle',()=>preset(o.radiusX,2,0));
  click('typeEllipse',()=>preset(Math.max(1,Math.round(o.radiusX*.6)),2,0));
  if(!q){click('upgradeOrbit',()=>write(enable(o)));return}
  click('typeSquare',()=>preset(o.radiusY,5,0));
  click('typeRipple',()=>preset(o.radiusY,2,Math.round(o.size*1.1)));
  function nested(patch){write({...o,orbit3D:{...q,...patch}})}
  $('orbitSide').onchange=e=>nested({side:e.target.value});
  $('orbitBack').onchange=e=>nested({readBack:e.target.checked});
  const svg=$('orbitShape');
  function scale(value){
   const max=Math.max(1,...value.orbit3D.radii);
   return Math.min(115/value.radiusX,59/value.radiusY)/max
  }
  function draw(value){
   const k=drag?.k||scale(value);
   function point(a){
    const [x,,z]=Orbit3D.point(value,a);
    return [k*x,k*z].map(n=>n.toFixed(2))
   }
   const curve=a=>'M'+Array.from({length:73},(_,i)=>point(a+i*2.5)).join(' L');
   svg.innerHTML='<path d="M-145 0H145M0 -71V71" stroke="#31343d" stroke-dasharray="3 5"/>'+
    '<path d="'+curve(180)+'" stroke="#b696ee" fill="none" stroke-width="2"/>'+
    '<path d="'+curve(0)+'" stroke="#60e9c7" fill="none" stroke-width="2"/>'+
    '<text x="-139" y="-56" fill="#b696ee">后</text><text x="-139" y="65" fill="#60e9c7">前</text>'+
    '<circle r="3" fill="#d0d5e0"/>'+value.orbit3D.radii.map((r,i)=>{
     const [x,z]=point(i*45);
     return '<circle data-radius="'+i+'" cx="'+x+'" cy="'+z+'" r="6" fill="'+(i>4?'#b696ee':'#60e9c7')+'" stroke="#101317" stroke-width="2"/>'
    }).join('')
  }
  draw(o);
  for(const slider of all('[data-orbit-range]')){
   const k=slider.dataset.orbitRange,number=$('type-'+k);
   rangePaint(slider);
   for(const input of [slider,number]){
    function update(preview){
     if(!input.validity.valid||!Number.isFinite(input.valueAsNumber)){
      if(!preview){tell('请检查数值范围和步长');inspect();paint()}return
     }
     const v=input.valueAsNumber;
     (input===slider?number:slider).value=v;rangePaint(slider);
     const value=Object.hasOwn(q,k)?{...o,orbit3D:{...q,[k]:v}}:{...o,[k]:v};
     if(['radiusX','radiusY','power'].includes(k))draw(value);
     write(value,preview)
    }
    input.onfocus=()=>stop();input.oninput=()=>update(true);input.onchange=()=>update(false);
    input.onkeydown=e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();number.value=slider.value=number.defaultValue;rangePaint(slider);draw(o);paint();input.blur()}
     if(e.key==='Enter')input.blur()
    }
   }
  }
  svg.onpointerdown=e=>{
   if(e.button||drag||e.target.dataset.radius==null||blocked(p.lane)||toolPanel.pending)return;
   stop();e.preventDefault();
   const i=+e.target.dataset.radius,k=scale(o),[x,,z]=Orbit3D.point(o,i*45);
   drag={o,svg,id:e.pointerId,i,k,x:k*x/q.radii[i],y:k*z/q.radii[i],draw,value:o};
   svg.setPointerCapture(e.pointerId)
  };
  svg.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   const v=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   const {i,x,y}=drag,radii=q.radii.slice();
   radii[i]=clamp(Math.round(1000*(x*v.x+y*v.y)/(x*x+y*y))/1000,.2,2);
   drag.value={...o,orbit3D:{...q,radii}};draw(drag.value);write(drag.value,true)
  };
  svg.onpointerup=e=>{
   if(drag?.id!==e.pointerId)return;
   const value=drag.value;drag=null;write(value)
  };
  svg.onpointercancel=svg.onlostpointercapture=cancel
 }
 window.addEventListener('blur',cancel);
 return {enable,block,bind,sync,cancel,get dragging(){return !!drag}}
})();
