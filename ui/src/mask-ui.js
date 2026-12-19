// The mask editor owns only an ID. Each change resolves the current picture again.
const MaskUI=(()=>{
 let target=null;
 const same=(a,b)=>a&&b&&a.id===b.id&&a.lane===b.lane;
 const reset=()=>{target=null};
 function editing(p){
  if(!same(target,p))return;
  const flash=target.markId&&doc.flashes?.find(e=>e.markId===target.markId&&e.clipId===p.id);
  if(target.markId&&!flash)return;
  const matte=flash?flash.mask||MaskModel.create('image',flash.maskId):p.source.mask;
  if(matte)return {...p,matte,flash}
 }
 function active(){
  if(!target||mode!=='edit'||panel!=='controls')return;
  const p=EditModel.item(doc,target);
  if(!p||f<p.start||f>=p.start+p.d)return;
  if(trackUI.selection?!same(p,trackUI.selection):p.lane!=='v'||p.id!==picture().c.id)return;
  return editing(p)
 }
 function update(project,p,mask){
  const key=p.flash?'flashes':p.lane==='v'?'clips':'parts';
  const base=p.flash||p.source,next={...base};
  if(mask)next.mask=mask;
  else delete next.mask;
  return {...project,schema:Layers.version,[key]:project[key].map(c=>c===base?next:c)}
 }
 function commit(p,mask){
  if(!p||toolPanel.pending||blocked(p.lane,...(p.flash?['fx']:[])))return false;
  const current=EditModel.item(doc,p);
  if(current?.source!==p.source||p.flash&&!doc.flashes.includes(p.flash))return false;
  if(mask&&!MaskModel.valid(mask,doc,MaskModel.references(doc)))return false;
  if(JSON.stringify(mask||null)===JSON.stringify((p.flash||p.source).mask||null)){paint();return false}
  if(!mask)reset();
  return mutate(()=>{doc=update(doc,p,mask)},p.lane)
 }
 function choose(p,markId){
  if(blocked()||toolPanel.pending)return false;
  stop();panel='controls';mode='edit';raw=false;
  trackUI.select(p.lane==='v'?null:p);
  target={lane:p.lane,id:p.id,markId};
  const flash=markId&&Layers.resolve(doc,Tracks.starts(doc).map).find(e=>e.markId===markId);
  if(flash)go(flash.start);
  else if(f<p.start||f>=p.start+p.d)go(p.start);
  $('stageZoom').value='0';canvasUI.show(true);
  return true
 }
 function open(p,markId){
  if(!choose(p,markId))return;
  inspect();buttons();paint();fit();$('inspector').scrollTop=0;
  if(markId)Connections.mount();else Connections.refresh()
 }
 function close(){
  if(!target)return false;
  const flash=target.markId;
  reset();inspect();fit();buttons();paint();if(flash)Connections.mount();else Connections.refresh();return true
 }
 function remove(){
  const p=active();
  if(p){
   if(p.flash){if(commit(p,null)){close();tell('保留闪色，已还原其蒙版')}}
   else commit(p,null);
   return true
  }
  return false
 }
 function block(p){
  const edit=editing(p),mask=edit?.matte;
  const flashes=p.lane==='v'?Layers.resolve(doc,Tracks.starts(doc).map).filter(e=>e.clipId===p.id):[];
  const primary=p.source.mask;
  const chips=flashes.map(e=>'<button class="flash-chip" data-edit-flash="'+e.markId+'">闪色 · '+e.start+' 帧</button>').join('');
  const head='<div class="block mask-block"><div class="row bt"><h3>'+ico('Blend')+(edit?.flash?'闪色蒙版':'蒙版')+'</h3>'+
   (edit?'<button id="leaveMask" class="subbtn">完成</button>':primary?'<button id="editMask" class="subbtn">编辑蒙版</button>':'')+'</div>';
  const images=(doc.masks||[]).map(m=>'<option value="'+m.id+'">'+esc(pool[m.asset].name)+'</option>').join('');
  const shapes='<div class="row mask-shapes"><button id="maskEllipse">'+ico('Circle')+'椭圆</button><button id="maskRect">'+ico('Square')+'矩形</button>'+
   '<button id="maskImage" title="导入灰度图">'+ico('ImagePlus')+'灰度图</button></div>'+
   '<input type="file" id="imageMaskFile" hidden accept="image/png,image/webp,image/jpeg">'+
   (images?'<select id="maskSource" aria-label="已有灰度蒙版"><option value="">选用已有灰度图…</option>'+images+'</select>':'');
  if(!mask)return head+shapes+chips+'</div>';
  const options=Tracks.items(doc,false).filter(q=>q.lane==='fx').sort((a,b)=>a.start-b.start)
   .map(q=>'<option value="'+q.id+'">运镜 · '+q.start+' 帧 · '+esc(q.source.fx||'自定义')+'</option>').join('');
  function number(k,label,unit=''){
   const [min,max]=MaskModel.limits[k];
   return '<div class="field">'+(k==='x'||k==='y'?k.toUpperCase():'')+
    '<input type="number" step=".1" id="maskValue-'+k+'" aria-label="蒙版'+label+'" min="'+min+'" max="'+max+'">'+unit+'</div>'
  }
  function slider(k,label,unit){
   const [min,max]=MaskModel.limits[k];
   return '<div class="param"><label for="mask-'+k+'">'+label+'</label>'+
    '<input type="range" class="fill" id="mask-'+k+'" min="'+min+'" max="'+max+'" step=".1">'+number(k,label,unit)+'</div>'
  }
  return head+(edit.flash?'':shapes)+
   '<label class="row follow-mask">'+ico('Link2')+'跟随<select id="maskFollow"><option value="clip">所在画面</option><option value="screen">固定在画布</option>'+options+'</select></label>'+
   '<div class="param"><label>位置 %</label><div class="kv">'+number('x','水平位置')+number('y','垂直位置')+'</div></div>'+
   slider('w','宽度','%')+slider('h','高度','%')+slider('rot','旋转','°')+slider('feather','羽化','px')+
   '<div class="row pose-actions"><button id="maskInvert">反选</button><button id="maskCenter">居中</button><button id="maskReset">重置</button>'+
   (edit.flash?'':'<button id="maskRemove">移除</button>')+'</div>'+
   '<p>'+(Number.isInteger(mask.follow)?'从这段画面的开头同步运镜，结束后保持最后一帧。':'拖动预览改变位置，拉角缩放。选择运镜，或拖时间轴上的黄色圆点连接运镜。')+'</p></div>'
 }
 function sync(p,value){
  if(!$('maskFollow'))return;
  $('maskFollow').value=value.follow;
  for(const k of Object.keys(MaskModel.limits)){
   const v=value[k],range=$('mask-'+k),num=$('maskValue-'+k);
   if(range){range.value=v;rangePaint(range)}
   if(document.activeElement!==num)num.value=v
  }
  on($('maskInvert'),value.invert)
 }
 function bind(p){
  const edit=editing(p),mask=edit?.matte;
  if($('leaveMask'))click('leaveMask',close);
  if($('editMask'))click('editMask',()=>open(p));
  for(const el of all('[data-edit-flash]'))el.onclick=()=>open(p,+el.dataset.editFlash);
  if(doc.lock[p.lane]||edit?.flash&&doc.lock.fx||proposal){
   for(const el of all('.mask-block :is(button,input,select):not(#leaveMask)'))el.disabled=true;
   return
  }
  function add(kind,id){
   const old=p.source.mask;
   if(old?.kind===kind&&id===old.maskId)return open(p);
   if(!choose(p))return;
   const value=MaskModel.create(kind,id);
   if(old){Object.assign(value,old,{kind});if(id)value.maskId=id;else delete value.maskId}
   commit(p,value);$('inspector').scrollTop=0
  }
  if(!edit?.flash){
   click('maskEllipse',()=>add('ellipse'));click('maskRect',()=>add('rect'));
   click('maskImage',()=>$('imageMaskFile').click());
   $('imageMaskFile').onchange=e=>{
    const file=e.target.files[0];if(!file||!choose(p))return;
    importMedia([file],true,p)
   };
   if($('maskSource')){
    $('maskSource').value=(mask||p.source.mask)?.maskId||'';
    $('maskSource').onchange=e=>{if(e.target.value)add('image',+e.target.value)}
   }
   for(const [k,id] of [['ellipse','maskEllipse'],['rect','maskRect'],['image','maskImage']])
    on($(id),(mask||p.source.mask)?.kind===k)
  }
  if(!mask)return;
  const apply=patch=>commit(edit,{...mask,...patch});
  click('maskInvert',()=>apply({invert:!mask.invert}));
  click('maskCenter',()=>apply({x:0,y:0}));
  click('maskReset',()=>commit(edit,MaskModel.create(mask.kind,mask.maskId)));
  if($('maskRemove'))click('maskRemove',remove);
  $('maskFollow').onchange=e=>{
   const v=e.target.value;
   commit(edit,MaskModel.follows(mask,Number(v)||v))
  };
  sync(edit,mask);
  for(const k of Object.keys(MaskModel.limits)){
   for(const field of [$('mask-'+k),$('maskValue-'+k)].filter(Boolean)){
    const valid=()=>Number.isFinite(field.valueAsNumber)&&field.validity.valid;
    const discard=()=>{field.value=mask[k];sync(edit,mask);paint();fit()};
    field.onfocus=()=>stop();
    field.oninput=()=>{
     if(blocked(p.lane)||!valid())return;
     const next={...mask,[k]:field.valueAsNumber},project=update(doc,edit,next);
     sync(edit,next);canvasUI.preview(project,edit,next);paint(project)
    };
    field.onchange=()=>{
     if(!valid()){discard();return tell('请输入 '+field.min+' 到 '+field.max+' 之间的数值')}
     if(!apply({[k]:field.valueAsNumber}))discard()
    };
    field.onkeydown=e=>{
     if(e.key==='Escape'){e.preventDefault();e.stopPropagation();discard();field.blur()}
     if(e.key==='Enter')field.blur()
    }
   }
  }
 }
 return {block,bind,active,editing,update,commit,open,close,reset,remove,sync}
})();
