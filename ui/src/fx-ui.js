// Host-owned inspector for a visual layer. The same parameter descriptions
// drive controls, validation and the data-only tool interface.
const FXUI=(()=>{
 const FX=SceneFX;
 let expanded=false,activeIndex=0,clipboard=null,selection=null;
 const options=(values,current)=>Object.entries(values).map(([v,s])=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(s)+'</option>').join('');
 const name=id=>id==='v'?'主画面':LaneUI.label(id);
 const stamp=p=>p.lane+':'+p.id;
 function layerOrder(){
  if(blocked()||toolPanel.pending)return;
  const stack=FX.order(doc);
  dialog('合成层级','<p>上层遮挡下层。将主体移到文字或黑框上面，即可越过它们。调整层只处理它下面的画面。</p>'+
   stack.slice().reverse().map((id,i)=>'<div class="row order-entry"><span>'+esc(name(id))+
    (doc.lock[id]?' · 已锁':'')+(doc.hide[id]?' · 已隐藏':'')+'</span>'+
    [1,-1].map(dir=>{
     const target=stack[stack.length-1-i+dir];
     return '<button class="subbtn" data-stack="'+id+'" data-dir="'+dir+'" '+(!target||doc.lock[id]||doc.lock[target]?'disabled':'')+'>'+(dir>0?'上移':'下移')+'</button>'
    }).join('')+'</div>').join('')+'<button class="accent" id="orderDone">完成</button>');
  click('orderDone',closeDlg);
  all('[data-stack]').forEach(el=>el.onclick=()=>{
   const result=FX.reorder(doc,el.dataset.stack,+el.dataset.dir);
   if(result.error)return tell(result.error);
   closeDlg();if(mutate(()=>{doc=result.doc}))layerOrder()
  })
 }
 function adjustment(){
  if(blocked()||toolPanel.pending)return;
  const result=EditModel.adjustment(doc,LaneUI.layout(),f,Math.min(90,span(doc)-f));
  if(result.error)return tell(result.error);
  closeDlg();MaskUI.reset();expanded=true;activeIndex=0;
  if(mutate(()=>{doc=result.doc;trackUI.selection=result.item;mode='edit';panel='controls';raw=false})){
   LaneUI.reveal(result.item.lane);$('inspector').scrollTop=0;canvasUI.show(false)
  }
 }
 function row(e,i){
  const btn=(action,title,content)=>'<button data-op="'+action+'" title="'+title+'" aria-label="'+title+'">'+content+'</button>';
  return '<div class="row fx-row '+(activeIndex===i?'current':'')+(e.enabled?'':' muted')+'" data-effect="'+i+'">'+
   btn('toggle',e.enabled?'停用':'启用',ico(e.enabled?'Eye':'EyeOff'))+btn('open','编辑参数',esc(FX.specs[e.kind].name))+
   btn('up','提前处理','↑')+btn('down','延后处理','↓')+btn('copy','复制特效及关键帧',ico('Copy'))+btn('delete','删除特效',ico('Trash2'))+'</div>'
 }
 function fields(e){
  const spec=FX.specs[e.kind];
  return '<div class="fx-params">'+Object.entries(spec.params).map(([k,s])=>{
   const args=' min="'+s.min+'" max="'+s.max+'" step="'+s.step+'"';
   if(k==='mirror')return '<div class="param fx-param" data-attr="'+k+'"><label for="fxValue-'+k+'">'+esc(s.label)+'</label><select id="fxValue-'+k+'"><option value="1">开启</option><option value="0">关闭</option></select><button class="key" data-fxkey="'+k+'" title="切换补边关键帧">'+ico('Diamond')+'</button></div>';
   return '<div class="param fx-param" data-attr="'+k+'"><label for="fxValue-'+k+'" title="'+esc(s.label+(s.unit?' · '+s.unit:''))+'">'+esc(s.label)+'</label>'+
    (s.color?'<input id="fxValue-'+k+'" type="color">':'<input id="fxRange-'+k+'" class="fill" type="range"'+args+'><div class="field"><input id="fxValue-'+k+'" type="number"'+args+'></div>')+
    '<button class="key" data-fxkey="'+k+'" title="切换'+esc(s.label)+'关键帧">'+ico('Diamond')+'</button></div>'
  }).join('')+'<div class="row fx-time"><span id="fxLocal" class="dim"></span><select id="fxJump" aria-label="特效关键帧"></select>'+
   '<select id="fxInterpolation" aria-label="当前帧各参数的插值">'+options({linear:'线性',hold:'保持',smooth:'缓入缓出',in:'缓入',out:'缓出',over:'过冲',back:'回弹'})+'</select></div></div>'
 }
 function block(p){
  const mix=FX.read(p),m=mix.matte;
  if(selection!==stamp(p)){selection=stamp(p);activeIndex=0}
  activeIndex=clamp(activeIndex,0,Math.max(0,mix.effects.length-1));
  const layout=LaneUI.layout();
  const sources=FX.order(doc).filter(id=>(id==='v'||layout.video.includes(id)||layout.text.includes(id))&&id!==p.lane&&!doc.parts?.some(q=>q.lane===id&&q.adjustment));
  const matteSources={'':'无轨道遮罩',...Object.fromEntries(sources.map(id=>[id,name(id)]))};
  const groups=Object.fromEntries(Object.entries(FX.specs).map(([id,s])=>[id,s.name]));
  return '<details class="block fx-block" id="fxBlock" '+(expanded||p.source.adjustment?'open':'')+'><summary>合成与特效 <span>'+mix.effects.length+'</span></summary>'+
    '<div class="row fx-pick"><button class="subbtn" id="layerOrder">层级</button><button class="subbtn" id="addAdjustment">＋调整层</button>'+
    '<select id="fxBlend" aria-label="混合模式">'+options(FX.blends,mix.blend)+'</select></div>'+
    (p.source.adjustment?'<div class="row fx-pick"><label>时长 · 帧</label><input id="adjustDuration" type="number" min="3" max="18000" value="'+p.d+'"><button id="resizeAdjustment" class="subbtn">应用</button></div>':'')+
    '<div class="row fx-pick"><label>层透明度</label><input type="range" class="fill" id="mixOpacity" min="0" max="100" value="'+(mix.opacity??100)+'"><output id="mixVal">'+(mix.opacity??100)+'%</output></div>'+
    '<div class="row fx-pick"><select id="fxMatte" aria-label="遮罩来源轨道">'+options(matteSources,m?.lane)+'</select>'+
    '<select id="fxMatteMode" aria-label="轨道遮罩模式" '+(!m?'disabled':'')+'>'+options(FX.mattes,m?.mode)+'</select></div>'+
    (m?'<label class="row fx-only"><input type="checkbox" id="matteOnly" '+(m.only?'checked':'')+'>来源仅作遮罩</label>':'')+
    '<div class="row fx-pick"><select id="effectType" aria-label="选择特效">'+options(groups)+'</select>'+
    '<button id="addEffect" class="subbtn">添加</button><button id="pasteEffect" class="subbtn" '+(!clipboard?'disabled':'')+'>粘贴</button></div>'+
    mix.effects.map((e,i)=>row(e,i)+(activeIndex===i?fields(e):'')).join('')+
    (mix.effects.some(e=>e.kind==='motion')?'<p class="fx-help">先放镜头运动或震动，再放轨迹运动模糊。整组运动请在调整层添加。</p>':'')+'</details>'
 }
 function sync(){
  const root=$('fxBlock'),handle=root?.handle;
  if(!handle||!root.open)return;
  const {p,e}=handle;if(!e)return;
  const local=f-p.start,t=local+(e.offset||0),times=new Set();
  let mode;
  for(const [k,s] of Object.entries(FX.specs[e.kind].params)){
   const value=FX.at(e,k,local),number=$('fxValue-'+k),range=$('fxRange-'+k);
   if(number!==document.activeElement)number.value=s.color?value:+value.toFixed(3);
   if(range){range.value=value;rangePaint(range)}
   const pts=e.keys[k]||[],point=pts.find(q=>q[0]===t);
   if(point)mode??=point[2]?.mode||'linear';
   for(const q of pts)times.add(q[0]-(e.offset||0));
   const btn=root.querySelector('[data-fxkey="'+k+'"]');
   btn.classList.toggle('has',!!point);btn.disabled=doc.lock[p.lane]||local<0||local>=p.d
  }
  set('fxLocal',local>=0&&local<p.d?local+' 帧':'片外');
  const choices=[...times].filter(v=>v>=0&&v<p.d).sort((a,b)=>a-b);
  if($('fxJump').dataset.count!==String(choices.length)){
   $('fxJump').dataset.count=choices.length;
   html('fxJump','<option value="">'+choices.length+' 帧</option>'+choices.map(t=>'<option value="'+t+'">第 '+t+' 帧</option>').join(''))
  }
  $('fxJump').value=choices.includes(local)?local:'';
  $('fxInterpolation').disabled=!mode||doc.lock[p.lane];
  $('fxInterpolation').value=mode||'linear'
 }
 function bind(p){
  const root=$('fxBlock');if(!root)return;
  const mix=FX.read(p),list=mix.effects,e=list[activeIndex];
  root.handle={p,e};root.ontoggle=()=>{if(root.isConnected){expanded=root.open;sync()}};
  click('layerOrder',layerOrder);click('addAdjustment',adjustment);
  if(doc.lock[p.lane]||proposal||toolPanel.pending){
   root.querySelectorAll('input,button,select').forEach(el=>el.disabled=true);sync();return
  }
  const apply=(patch,preview=false)=>{
   if(blocked(p.lane)||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source)return;
   const next={...mix,...patch};
   if(JSON.stringify(next)===JSON.stringify(mix)){paint();return}
   const result=EditModel.compose(doc,p,next);
   if(result.error)return tell(result.error);
   if(preview){stop();paintDraft(result.doc);return}
   expanded=true;
   mutate(()=>{doc=result.doc},p.lane)
  };
  if($('resizeAdjustment'))click('resizeAdjustment',()=>trimUI.apply(EditModel.trim(doc,p,0,$('adjustDuration').valueAsNumber-p.d,pool),'in'));
  $('fxBlend').onchange=ev=>apply({blend:ev.target.value});
  $('mixOpacity').oninput=ev=>{set('mixVal',ev.target.value+'%');rangePaint(ev.target);apply({opacity:+ev.target.value},true)};
  $('mixOpacity').onchange=ev=>apply({opacity:+ev.target.value});rangePaint($('mixOpacity'));
  function setMatte(){
   const lane=$('fxMatte').value;
   apply({matte:lane?{lane,mode:$('fxMatteMode').value,only:$('matteOnly')?.checked??true}:undefined})
  }
  for(const id of ['fxMatte','fxMatteMode','matteOnly'])if($(id))$(id).onchange=setMatte;
  function add(item){
   activeIndex=list.length;apply({effects:[...list,item]})
  }
  click('addEffect',()=>add(FX.create($('effectType').value)));
  click('pasteEffect',()=>{if(clipboard)add(structuredClone(clipboard))});
  all('.fx-row button').forEach(btn=>btn.onclick=()=>{
   const op=btn.dataset.op,i=+btn.closest('[data-effect]').dataset.effect,a=list.slice();
   if(op==='copy'){clipboard=structuredClone(a[i]);$('pasteEffect').disabled=false;return tell('已复制，可粘贴到其他图层')}
   if(op==='open'){activeIndex=i;expanded=true;inspect();return}
   if(op==='delete')a.splice(i,1);
   if(op==='toggle')a[i]={...a[i],enabled:!a[i].enabled};
   if(op==='up'||op==='down'){
    const j=i+(op==='up'?-1:1);if(!a[j])return;
    [a[i],a[j]]=[a[j],a[i]];activeIndex=j
   }
   apply({effects:a})
  });
  if(!e)return;
  const replace=(next,preview)=>apply({effects:list.map((q,i)=>i===activeIndex?next:q)},preview);
  const local=()=>clamp(f-p.start,0,p.d-1);
  function put(k,v,key,preview){
   if((key||e.keys[k]?.length)&&(f<p.start||f>=p.start+p.d))return tell('请将播放头移入所选图层');
   try{replace(FX.put(e,k,local(),v,key?'key':'value'),preview)}catch(err){tell(err.message);sync()}
  }
  for(const [k,s] of Object.entries(FX.specs[e.kind].params)){
   const num=$('fxValue-'+k),range=$('fxRange-'+k);
   root.querySelector('[data-fxkey="'+k+'"]').onclick=()=>put(k,FX.at(e,k,local()),true);
   for(const field of [num,range].filter(Boolean)){
    const value=()=>s.color?field.value:k==='mirror'?+field.value:field.valueAsNumber;
    field.onfocus=()=>stop();
    field.oninput=()=>{
     if(!FX.good(s,value()))return;
     if(field===range){num.value=value();rangePaint(range)}
     put(k,value(),false,true)
    };
    field.onchange=()=>{
     if(!field.validity.valid||!FX.good(s,value())){sync();paint();return tell('请检查参数范围和步长')}
     put(k,value())
    };
    field.onkeydown=ev=>{
     if(ev.key==='Enter')field.blur();
     if(ev.key==='Escape'){ev.stopPropagation();field.value=FX.at(e,k,local());field.blur();sync();paint()}
    }
   }
  }
  $('fxJump').onchange=ev=>{if(ev.target.value!=='')go(p.start+Number(ev.target.value))};
  $('fxInterpolation').onchange=ev=>{
   const t=local()+(e.offset||0),next=structuredClone(e);
   for(const points of Object.values(next.keys)){
    const q=points.find(p=>p[0]===t);if(q)(q[2]??={}).mode=ev.target.value
   }
   replace(next)
  };
  sync()
 }
 return {block,bind,sync,adjustment,layerOrder}
})();
