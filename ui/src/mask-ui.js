// The mask editor owns only an ID. Each change resolves the current picture again.
const MaskUI=(()=>{
 let target=null,inspectAlpha=false;
 const alphaViews=new Map();
 const same=(a,b)=>a&&b&&a.id===b.id&&a.lane===b.lane;
 const reset=()=>{target=null;inspectAlpha=false;alphaViews.clear()};
 function solo(ctx,project,frame,decoded,gesture){
  if(!inspectAlpha||frame!==f)return false;
  const ref=active();
  if(!ref||ref.flash||project.hide[ref.lane])return false;
  const p=EditModel.item(project,ref),mask=p&&pictureMask(p,frame,pool);
  if(!mask)return false;
  const main=p.lane==='v',img=decoded[main?'main':p.lane]||pool[p.source.asset].img;
  if(!img?.width)return false;
  const rect=main?mainBox(project,frame,pool):overlayBox(project,frame,pool,p);
  const box=maskBox(project,frame,pool,p,mask);
  const w=gesture?640:1920,h=w*9/16;
  if(!alphaViews.has(w))alphaViews.set(w,new OffscreenCanvas(w,h).getContext('2d'));
  const view=alphaViews.get(w);
  view.clearRect(0,0,w,h);view.save();view.setTransform(w/1920,0,0,w/1920,w/2,h/2);
  Composite.paint(view,img,{...rect,opacity:100},[{mask,box}],pool,project);
  view.restore();view.save();view.globalCompositeOperation='source-in';view.fillStyle='white';view.fillRect(0,0,w,h);view.restore();
  ctx.save();ctx.fillStyle='black';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.drawImage(view.canvas,0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();
  return true
 }
 function editing(p){
  if(!same(target,p))return;
  const flash=target.markId&&doc.flashes?.find(e=>e.markId===target.markId&&e.clipId===p.id);
  if(target.markId&&!flash)return;
  const sourceMask=flash?flash.mask||MaskModel.create('image',flash.maskId):p.source.mask;
  const matte=MaskModel.sample(sourceMask,f-p.start);
  if(matte)return {...p,matte,sourceMask,flash}
 }
 function active(){
  if(!target||mode!=='edit'||panel!=='controls')return;
  const p=EditModel.item(doc,target);
  if(!p||f<p.start||f>=p.start+p.d)return;
  if(trackUI.selection?!same(p,trackUI.selection):p.lane!=='v'||p.id!==picture().c.id)return;
  return editing(p)
 }
 function update(project,p,mask,draft=false){
  const key=p.flash?'flashes':p.lane==='v'?'clips':'parts';
  const base=p.flash||p.source,next={...base};
  if(mask)next.mask=draft&&mask.frames?MaskModel.key(mask,f-p.start,false,true):autokey(p,mask);
  else delete next.mask;
  return {...project,schema:Layers.version,[key]:project[key].map(c=>c===base?next:c)}
 }
 function autokey(p,mask){
  if(mask?.frames&&p.matte&&JSON.stringify(MaskModel.shape(mask))!==JSON.stringify(MaskModel.shape(p.matte)))
   return MaskModel.key(mask,f-p.start);
  return mask
 }
 function commit(p,mask){
  if(!p||toolPanel.pending||blocked(p.lane,...(p.flash?['fx']:[])))return false;
  const current=EditModel.item(doc,p);
  if(current?.source!==p.source||p.flash&&!doc.flashes.includes(p.flash))return false;
  if(mask&&!MaskModel.valid(autokey(p,mask),doc,MaskModel.references(doc))){tell('请检查蒙版点数、图形与关键帧范围');return false}
  if(JSON.stringify(mask||null)===JSON.stringify((p.flash||p.source).mask||null)){paint();return false}
  if(!mask)reset();
  return mutate(()=>{doc=update(doc,p,mask)},p.lane)
 }
 function choose(p,markId){
  if(blocked()||toolPanel.pending)return false;
  stop();panel='controls';mode='edit';raw=false;
  trackUI.select(p.lane==='v'?null:p);
  if(!same(target,p)||markId)reset();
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
   (edit?(edit.flash?'':'<button id="maskSolo" class="subbtn" aria-pressed="'+inspectAlpha+'" title="白色保留，黑色透明。仅用于检查边缘。">黑白检查</button>')+
    '<button id="leaveMask" class="subbtn">完成</button>':primary?'<button id="editMask" class="subbtn">编辑蒙版</button>':'')+'</div>';
  const images=(doc.masks||[]).map(m=>'<option value="'+m.id+'">'+esc(pool[m.asset].name)+'</option>').join('');
  const shapes='<div class="row mask-shapes"><button id="maskEllipse">'+ico('Circle')+'椭圆</button><button id="maskRect">'+ico('Square')+'矩形</button>'+
   '<button id="maskImage" title="导入灰度图">'+ico('ImagePlus')+'灰度图</button></div>'+
   '<input type="file" id="imageMaskFile" hidden accept="image/png,image/webp,image/jpeg">'+
   (images?'<select id="maskSource" aria-label="已有灰度蒙版"><option value="">选用已有灰度图…</option>'+images+'</select>':'');
  const extra='<div class="row mask-shapes pen-row"><button id="maskPick" title="本机 RITM 分割，左键指定人物，右键排除其他物体">指定主体 · 点击识别</button></div>'+
   '<div class="row mask-shapes pen-row"><button id="maskPen">钢笔多边形</button><button id="maskBrush">画笔</button><button id="maskReuse">复用</button></div>'+
   '<div class="row mask-shapes pen-row"><button id="maskAuto" title="本机识别画面主体，视频可结合相邻帧识别运动目标，素材不离开电脑">一键选主体</button>'+
   '<button id="maskBox" title="拖一次范围，在范围内用本机图割找轮廓">框选主体</button><button id="maskSmart" title="在前景或背景上点击或直接拖划">点选 / 划选</button></div>';
  if(!mask)return head+PrecisionUI.button(p)+shapes+extra+chips+'</div>';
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
  const time=f-p.start+(mask.phase||0),keyed=mask.frames?.some(k=>k.t===time);
  const keys='<div class="row shape-keys"><button class="subbtn" id="shapeKey">'+ico('Diamond')+(keyed?'删除形状帧':'记录形状')+'</button>'+
   '<select id="shapeJump" aria-label="形状关键帧"><option value="">'+(mask.frames?.length||0)+' 个形状帧</option>'+
   (mask.frames||[]).map(k=>k.t-(mask.phase||0)).filter(t=>t>=0&&t<p.d).map(t=>'<option value="'+t+'">片内 '+t+' 帧</option>').join('')+'</select></div>';
  return head+(edit.flash?'':PrecisionUI.button(p)+shapes+extra+keys+
    '<div class="row split-actions isolate"><button id="extractSubject" class="subbtn" title="恢复原画面，将选区复制到独立透明画面轨">提取主体</button>'+
    '<button id="separateSubject" class="subbtn" title="原层改用反选蒙版">主体与背景分层</button></div>')+
   '<label class="row follow-mask">'+ico('Link2')+'跟随<select id="maskFollow"><option value="clip">所在画面</option><option value="screen">固定在画布</option>'+options+'</select></label>'+
   '<div class="param"><label>位置 %</label><div class="kv">'+number('x','水平位置')+number('y','垂直位置')+'</div></div>'+
   (edit.flash?'':MaskTrackUI.block(p,mask))+
   slider('w','宽度','%')+slider('h','高度','%')+slider('rot','旋转','°')+slider('expand','扩缩','px')+slider('feather','羽化','px')+
   '<div class="row pose-actions"><button id="maskInvert">反选</button><button id="maskCenter">居中</button><button id="maskReset">重置</button>'+
   (edit.flash?'':'<button id="maskRemove">移除</button>')+'</div>'+
   '<p>'+(Number.isInteger(mask.follow)?'从这段画面的开头同步运镜，结束后保持最后一帧。':'拖动预览改变位置，拉角缩放。选择运镜，或拖时间轴上的黄色圆点连接运镜。')+'</p></div>'
 }
 function sync(p,value){
  if(!$('maskFollow'))return;
  $('maskFollow').value=value.follow;
  for(const k of Object.keys(MaskModel.limits)){
   const v=value[k]??0,range=$('mask-'+k),num=$('maskValue-'+k);
   if(range){range.value=v;rangePaint(range)}
   if(document.activeElement!==num)num.value=v
  }
  on($('maskInvert'),value.invert)
 }
 function bind(p){
  const edit=editing(p),mask=edit?.matte;
  if($('leaveMask'))click('leaveMask',close);
  if($('maskSolo')){
   const show=()=>{on($('maskSolo'),inspectAlpha);$('maskSolo').setAttribute('aria-pressed',String(inspectAlpha))};
   show();click('maskSolo',()=>{stop();inspectAlpha=!inspectAlpha;show();paint()})
  }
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
   if(old&&old.kind!=='polygon'){Object.assign(value,old,{kind});if(id)value.maskId=id;else delete value.maskId}
   commit(p,value);$('inspector').scrollTop=0
  }
  if(!edit?.flash){
   if($('precisionOpen'))click('precisionOpen',()=>PrecisionUI.open(p));
   click('maskPick',()=>PenUI.open(edit||p,'pick'));
   click('maskSmart',()=>PenUI.open(edit||p,'fore'));
   click('maskBox',()=>PenUI.open(edit||p,'box'));
   click('maskAuto',()=>PenUI.open(edit||p,'auto'));
   click('maskPen',()=>PenUI.open(edit||p,'pen'));
   click('maskBrush',()=>PenUI.open(edit||p,'paint'));
   click('maskReuse',()=>reuse(edit||p));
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
  if(!edit.flash){
   MaskTrackUI.bind(edit);
   click('shapeKey',()=>{
    const local=f-p.start,keyed=mask.frames?.some(k=>k.t===local+(mask.phase||0));
    commit(edit,MaskModel.key(mask,local,keyed))
   });
   $('shapeJump').onchange=e=>{if(e.target.value!=='')go(p.start+Number(e.target.value))};
   for(const [id,pair] of [['extractSubject',false],['separateSubject',true]])click(id,()=>{
    if(blocked(p.lane)||toolPanel.pending)return;
    const result=EditModel.isolate(doc,p,LaneUI.layout(),pair);
    if(result.error)return tell(result.error);
    if(mutate(()=>{reset();doc=result.doc;trackUI.selection=result.item},p.lane)){
     LaneUI.reveal(result.item.lane);canvasUI.show(true);$('inspector').scrollTop=0; tell(pair?'主体与反选背景已分层':'已创建透明主体层')
    }
   })
  }
  const apply=patch=>commit(edit,{...mask,...patch});
  click('maskInvert',()=>apply({invert:!mask.invert}));
  click('maskCenter',()=>apply({x:0,y:0}));
  click('maskReset',()=>{
   const value=MaskModel.create(mask.kind,mask.maskId);
   if(mask.kind==='polygon')Object.assign(value,{points:mask.points,strokes:mask.strokes,region:mask.region});
   commit(edit,value)
  });
  if($('maskRemove'))click('maskRemove',remove);
  $('maskFollow').onchange=e=>{
   const v=e.target.value;
   commit(edit,MaskModel.follows(mask,Number(v)||v))
  };
  sync(edit,mask);
  for(const k of Object.keys(MaskModel.limits)){
   for(const field of [$('mask-'+k),$('maskValue-'+k)].filter(Boolean)){
    const valid=()=>Number.isFinite(field.valueAsNumber)&&field.validity.valid;
    const discard=()=>{field.value=mask[k]??0;sync(edit,mask);paint();fit()};
    field.onfocus=()=>stop();
    field.oninput=()=>{
     if(blocked(p.lane)||!valid())return;
     const next={...mask,[k]:field.valueAsNumber},project=update(doc,edit,next,true);
     sync(edit,next);canvasUI.preview(project,edit,next);paintDraft(project)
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
 function reuse(p){
  const sources=[...doc.clips,...(doc.parts||[])].filter(q=>q.mask&&q!==p.source);
  if(!sources.length)return tell('还没有其他画面蒙版');
  dialog('复用蒙版','<p>复制其他图层的轮廓、笔触、形状帧与跟随设置。两层可以独立修改。</p>'+
   sources.map((q,i)=>entry('reuseMask'+i,'Blend',esc(LaneUI.label(q.lane||'v')+' · '+pool[q.asset].name+' · '+EditModel.item(doc,{lane:q.lane||'v',id:q.id}).start+' 帧'))).join(''));
  sources.forEach((q,i)=>click('reuseMask'+i,()=>{
   closeDlg();if(!choose(p))return;commit({...p,matte:null},structuredClone(q.asset===p.source.asset?q.mask:MaskModel.withoutTrack(q.mask)))
  }))
 }
 return {choose,block,bind,active,editing,update,commit,open,close,reset,remove,sync,solo}
})();
