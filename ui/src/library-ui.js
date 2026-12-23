function addImage(name,src){
 const img=new Image(),id=pool.length;
 pool.push({name,src,img});
 img.onload=()=>{if(picture().c.asset===id)paint()};
 img.src=src
}
function loadExamples(){files.forEach((url,i)=>addImage(names[i],url))}
function library(){
 all('#assetTabs button').forEach(b=>b.classList.toggle('active',tab===b.dataset.tab));
 const media=tab==='media',q=$('filter').value.trim().toLowerCase(),arr=media?pool.map(a=>a.name):tab==='fx'?FX.concat(Object.values(Rhythm.names)):['夏夜漫游','18:36','未命名','再骑一圈'];
 $('list').hidden=!media;$('plus').hidden=!media;
 html('libcaption',({media:'项目素材',fx:'效果预设',text:'片段标题'})[tab]+'<small>'+pad(arr.length)+'</small>');
 const lib=$('library');lib.classList.toggle('list',media&&lib.dataset.view==='list');lib.textContent='';
 arr.forEach((name,i)=>{
  if(!name.toLowerCase().includes(q))return;
  let item=document.createElement(media?'div':'button');
  if(media){
   mediaCard(item,i)
  }else if(tab==='fx'&&i>=FX.length){
   const kind=Object.keys(Rhythm.names)[i-FX.length];
   item.className='card rhythm-card '+kind;item.innerHTML=RhythmUI.card(kind);
   item.title='在播放头添加'+name+'并打开音乐剪辑';
   item.onclick=e=>RhythmUI.add(kind,e)
  }else if(tab==='fx'){
   let paths=['M3 31 C22 30 22 4 40 5 S70 30 97 19','M3 20 Q18 -9 34 19 T65 20 T97 19','M3 31 C32 31 26 4 50 4 S70 31 97 31','M3 15 L24 25 L55 6 L82 30 L97 16','M3 31 C35 30 18 5 74 5 H97','M3 18 H97'];
   item.className='card';item.innerHTML='<svg viewBox="0 0 100 36"><path d="'+paths[i]+'" fill="none" stroke="#68efcb" stroke-width="2"/></svg>'+name;
   item.onclick=()=>{if(!cannotAdd('fx')&&!(i===5&&cannotRemoveMotion(sel().id))&&mutate(()=>{effect(sel(),i);prop=['scale','x','scale','rot','opacity','scale'][i]},'fx')){panel='controls';dock('main');buttons();inspect()}}
  }else{
   item.className='txtcard';item.innerHTML='<span>'+name+'</span>';item.onclick=()=>setTitle(name)
  }
  lib.append(item)
 });
 if(tab==='text'){
  let el=document.createElement('div');el.className='libextra';el.innerHTML=(LaneUI.layout().text.length>1?'<select id="titleLane" aria-label="文字目标轨道">'+LaneUI.options(LaneUI.layout().text)+'</select>':'')+'<input id="caption" maxlength="40" placeholder="输入片段标题"><div class="row"><button class="subbtn" id="setTitle">设为标题</button><button id="delTitle">删除标题</button></div>';
  lib.append(el);
  if($('titleLane')){
   $('titleLane').value=LaneUI.textLane();
   $('titleLane').onchange=e=>{$('caption').value=titleAt(doc,f,e.target.value)}
  }
  $('caption').value=titleAt(doc,f,LaneUI.textLane());click('setTitle',()=>setTitle($('caption').value.trim()));click('delTitle',()=>setTitle(''))
 }
 assetState()
}
function assetState(){
 all('[data-asset]').forEach(el=>el.classList.toggle('current',+el.dataset.asset===picture().c.asset));
 if($('caption'))$('caption').value=titleAt(doc,f,$('titleLane')?.value)
}
function setTitle(s){
 const lane=$('titleLane')?.value||'t',active=Tracks.active(doc,lane,f);
 if(!active&&!s)return;
 if(!active&&lane!=='t'){
  const result=EditModel.addText(doc,lane,f,s);
  if(result.error)return tell(result.error);
  if(mutate(()=>{doc=result.doc;trackUI.selection=result.item;panel='controls'},lane)){
   LaneUI.reveal(lane);canvasUI.show(true);dock('main')
  }
  return
 }
 if(!active&&cannotAdd('t'))return;
 if(mutate(()=>{
  if(active && !active.embedded && !s)doc.parts=doc.parts.filter(p=>p.id!==active.id);
  else {
   const source=active?.source||picture().c;
   source.title=s;if(!s){delete source.titlePose;delete source.titleMix;delete source.typography;delete source.anchor25}
  }
 },lane))dock('main')
}
function newPicture(asset,id){
 const source=pool[asset];
 return {id,asset,d:source.frames||90,keys:{},ease:'smooth',fx:'',title:'',
  ...(source.kind==='video'?{sourceIn:0}:{})}
}
function startWith(asset){
 if(blocked(...Object.keys(doc.lock))||toolPanel.pending)return tell('请先处理预览或解锁轨道');
 const first=newPicture(asset,1);
 closeDlg();
 if(mutate(()=>{
  doc={schema:'rift-ui/0.5',fps:FPS,clips:[first],marks:[],mute:false,hide:{},lock:{},practice:false,master:100,...(doc.masks?{masks:doc.masks}:{})};
  f=0;trackUI.selection=null;keySelection=null;raw=false;mode='edit';panel='controls'
 },'v')){dock('main');tell('已从这份素材开始剪辑 · 可撤销')}
}
function append(asset){
 const c=newPicture(asset,Tracks.nextId(doc));
 if(doc.clips.length>=120||span(doc)+c.d>18000)return tell('工程最多 120 个片段、10 分钟');
 if(mutate(()=>{f=span(doc);doc.clips.push(c);trackUI.selection=null},'v'))dock('main')
}
