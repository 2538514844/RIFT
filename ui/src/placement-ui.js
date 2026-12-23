// Placement applies to a whole element. Animation stays on its own track.
const Placement=(()=>{
 const type=p=>Tracks.isOverlay(p.lane)&&!p.source.pose?'ov':Tracks.isTitle(p.lane)?'t':'v';
 const key=p=>({ov:'box',t:'titlePose',v:'pose'})[type(p)];
 const name={v:'画面',ov:'画中画',t:'文字'};
 const prefix=lane=>lane==='ov'?'pip':lane==='t'?'text':'picture';
 let clipboard;
 function box(project,p,frame){
  if(p.matte)return maskBox(project,frame,pool,p,p.matte);
  if(p.lane==='v')return mainBox(project,frame,pool);
  if(Tracks.isOverlay(p.lane))return overlayBox(project,frame,pool,p);
  if(p.source.typography)return TypeRender.box(g,p.source,project,frame,pool);
  return titleBox(g,p.source)
 }
 function update(project,p,value){
  const field=key(p),source={...p.source};
  if(value)source[field]=value;
  else if(field==='pose'&&Tracks.isOverlay(p.lane))source.pose={};
  else delete source[field];
  const list=p.lane==='v'||p.embedded?'clips':'parts';
  return {...project,schema:Layers.version,[list]:project[list].map(item=>item===p.source?source:item)}
 }
 function commit(p,value){
  if(!p||toolPanel.pending||blocked(p.lane))return false;
  const before=Geometry.pose(p.source,type(p));
  if(value&&!Geometry.valid(value,type(p)))return false;
  if(!value?!p.source[key(p)]:JSON.stringify(value)===JSON.stringify(before)){paint();return false}
  if(!doc.clips.includes(p.source)&&!doc.parts?.includes(p.source))return false;
  return mutate(()=>{doc=update(doc,p,value)},p.lane)
 }
 function block(p){
  const lane=type(p),id=prefix(lane),overlay=lane==='ov';
  const ranges=overlay?Geometry.pipLimits:Geometry.limits;
  const title=name[lane],disabled=doc.lock[p.lane]||proposal?' disabled':'';
  function number(k,label,unit=''){
   const [min,max]=ranges[k];
   return '<div class="field">'+(k==='x'||k==='y'?k.toUpperCase():'')+
    '<input type="number" step="0.1" id="'+id+'Value-'+k+'" aria-label="'+title+label+'" min="'+min+'" max="'+max+'"'+disabled+'>'+unit+'</div>'
  }
  function slider(k,label,unit){
   const [min,max]=ranges[k];
   return '<div class="param"><label for="'+id+'-'+k+'">'+label+'</label>'+
    '<input class="fill" type="range" min="'+min+'" max="'+max+'" step=".1" id="'+id+'-'+k+'"'+disabled+'>'+number(k,label,unit)+'</div>'
  }
  const action=(id,label,icon)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'"'+disabled+'>'+ico(icon)+'</button>';
  const position=overlay?slider('x','水平','%')+slider('y','垂直','%'):
   '<div class="param"><label>位置</label><div class="kv">'+number('x','水平位置')+number('y','垂直位置')+'</div></div>';
  return '<div class="block placement" data-target="'+lane+'"><div class="row bt"><h3>'+title+'变换</h3><div class="row mini-actions">'+
   action('copyPose','复制变换','Copy')+action('pastePose','粘贴变换','Paste')+
   action(id+'Reset','重置'+title+'变换','RotateCcw')+'</div></div>'+
   position+'<div class="param" title="相对原始中心的像素，旋转与缩放共用"><label>锚点</label><div class="kv">'+number('anchorX','锚点 X',' X')+number('anchorY','锚点 Y',' Y')+'</div></div>'+slider(overlay?'size':'scale','缩放','%')+slider('rot','旋转','°')+slider('opacity','不透明度','%')+
   '<div class="row pose-actions">'+action('rotate90','顺时针旋转 90°','Rotate90')+action('flipX','水平翻转','FlipX')+action('flipY','垂直翻转','FlipY')+
   (lane==='v'?'<button id="aspectFit"'+disabled+'>适应</button><button id="aspectFill"'+disabled+'>铺满</button>':
    lane==='t'?'<label>颜色 <input id="titleColor" type="color" aria-label="文字颜色"'+disabled+'></label>':'')+
   '<button id="centerPose"'+disabled+'>居中</button></div></div>'
 }
 function sync(p,value){
  const id=prefix(type(p));
  if(!$(id+'-rot'))return;
  for(const k of Object.keys(type(p)==='ov'?Geometry.pipLimits:Geometry.limits)){
   const v=value[k]??0,range=$(id+'-'+k),num=$(id+'Value-'+k);
   if(range){range.value=v;rangePaint(range)}
   if(document.activeElement!==num)num.value=v
  }
  if($('titleColor'))$('titleColor').value=value.color||'#fcfaf7';
  on($('flipX'),value.flipX);on($('flipY'),value.flipY)
 }
 function bind(p){
  const lane=type(p),id=prefix(lane),value=Geometry.pose(p.source,lane);
  const anchor=AnchorRender.binding(p);
  if(anchor){
   const fields=['x','y','anchorX','anchorY'];
   if(anchor.mode==='plane')fields.push('scale','size');
   for(const k of fields){
    for(const el of [$(id+'-'+k),$(id+'Value-'+k)])if(el){el.disabled=true;el.title='请在预览里拖动 2.5D 锚点'}
   }
   $('centerPose').disabled=true
  }
  const apply=patch=>commit(p,{...value,...patch});
  click(id+'Reset',()=>commit(p,null));
  click('rotate90',()=>apply({rot:Geometry.angle((value.rot||0)+90)}));
  for(const k of ['flipX','flipY'])click(k,()=>apply({[k]:!value[k]}));
  click('centerPose',()=>apply(lane==='ov'?{x:50,y:50}:{x:0,y:0}));
  if(lane==='v')for(const [button,cover] of [['aspectFit',false],['aspectFill',true]])
   click(button,()=>apply({x:0,y:0,scale:Geometry.framing(pool[p.source.asset],value.rot,cover)}));
  if($('titleColor'))$('titleColor').onchange=e=>apply({color:e.target.value});
  click('copyPose',()=>{
   clipboard={lane,value};
   $('pastePose').disabled=false;
   tell('已复制'+name[lane]+'变换，可粘贴到同类片段')
  });
  $('pastePose').disabled=!!(doc.lock[p.lane]||proposal||clipboard?.lane!==lane);
  click('pastePose',()=>{if(clipboard?.lane===lane)commit(p,{...clipboard.value})});
  sync(p,value);
  for(const k of Object.keys(lane==='ov'?Geometry.pipLimits:Geometry.limits)){
   const range=$(id+'-'+k),num=$(id+'Value-'+k);
   const reset=()=>{num.value=value[k]??0;sync(p,value);paint()};
   function preview(input){
    if(!Number.isFinite(input.valueAsNumber)||!input.validity.valid)return;
    const next={...value,[k]:input.valueAsNumber};
    if(blocked(p.lane))return;
    stop();sync(p,next);
    const project=update(doc,p,next);
    paintDraft(project);canvasUI.preview(project,p,next)
   }
   for(const input of [range,num].filter(Boolean)){
    input.onfocus=()=>stop();
    input.oninput=()=>preview(input);
    input.onchange=()=>{
     if(!input.validity.valid||!Number.isFinite(input.valueAsNumber)){reset();return tell('请输入 '+num.min+' 到 '+num.max+' 之间的数值')}
     if(!apply({[k]:input.valueAsNumber}))reset()
    };
    input.onkeydown=e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();reset();input.blur()}
     if(e.key==='Enter')input.blur()
    }
   }
  }
 }
 return {box,update,commit,block,bind,sync,key,type}
})();
