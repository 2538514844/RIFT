function addImage(name,src){
 const img=new Image(),id=pool.length;
 pool.push({name,src,img});
 img.onload=()=>{if(picture().c.asset===id)paint()};
 img.src=src
}
function loadExamples(){files.forEach((url,i)=>addImage(names[i],url))}
function library(){
 all('#assetTabs button').forEach(b=>b.classList.toggle('active',tab===b.dataset.tab));
 const media=tab==='media',q=$('filter').value.trim().toLowerCase(),arr=media?pool.map(a=>a.name):tab==='fx'?FX:['夏夜漫游','18:36','未命名','再骑一圈'];
 $('list').hidden=!media;$('plus').hidden=!media;
 html('libcaption',({media:'项目素材',fx:'运镜预设',text:'片段标题'})[tab]+'<small>'+pad(arr.length)+'</small>');
 const lib=$('library');lib.classList.toggle('list',media&&lib.dataset.view==='list');lib.textContent='';
 arr.forEach((name,i)=>{
  if(!name.toLowerCase().includes(q))return;
  let item=document.createElement(media?'div':'button');
  if(media){
   item.className='asset';item.tabIndex=0;item.dataset.asset=i;item.draggable=true;
   const c=doc.clips.find(v=>v.asset===i);
   item.innerHTML='<div class="thumb"><img draggable="false">'+ico('Image')+'<span class="length">'+tc(c?c.d:90).slice(6)+'</span><button title="追加到末尾">'+ico('Plus')+'</button></div><div class="name">'+esc(name)+'</div>';
   item.querySelector('img').src=pool[i].src;
   item.title='单击定位或添加，双击追加，拖到画面轨替换';
   item.onclick=()=>{if(!c){append(i);return}selectClip(c.id);dock('main')};
   item.querySelector('button').onclick=e=>{e.stopPropagation();append(i)};
   item.ondblclick=()=>{if(c)append(i)};
   item.onkeydown=e=>{if(e.key==='Enter')item.click()};
   item.ondragstart=e=>{drag={asset:i};e.dataTransfer.setData('text/plain','asset'+i)};
   item.ondragend=()=>drag=null
  }else if(tab==='fx'){
   let paths=['M3 31 C22 30 22 4 40 5 S70 30 97 19','M3 20 Q18 -9 34 19 T65 20 T97 19','M3 31 C32 31 26 4 50 4 S70 31 97 31','M3 15 L24 25 L55 6 L82 30 L97 16','M3 31 C35 30 18 5 74 5 H97','M3 18 H97'];
   item.className='card';item.innerHTML='<svg viewBox="0 0 100 36"><path d="'+paths[i]+'" fill="none" stroke="#68efcb" stroke-width="2"/></svg>'+name;
   item.onclick=()=>{if(!cannotAdd('fx')&&mutate(()=>{effect(sel(),i);prop=['scale','x','scale','rot','opacity','scale'][i]},'fx')){panel='controls';dock('main');buttons();inspect()}}
  }else{
   item.className='txtcard';item.innerHTML='<span>'+name+'</span>';item.onclick=()=>setTitle(name)
  }
  lib.append(item)
 });
 if(tab==='text'){
  let el=document.createElement('div');el.className='libextra';el.innerHTML='<input id="caption" maxlength="40" placeholder="输入片段标题"><div class="row"><button class="subbtn" id="setTitle">设为标题</button><button id="delTitle">删除标题</button></div>';
  lib.append(el);$('caption').value=titleAt(doc,f);click('setTitle',()=>setTitle($('caption').value.trim()));click('delTitle',()=>setTitle(''))
 }
 assetState()
}
function assetState(){
 all('[data-asset]').forEach(el=>el.classList.toggle('current',+el.dataset.asset===picture().c.asset));
 if($('caption'))$('caption').value=titleAt(doc,f)
}
function setTitle(s){
 const active=Tracks.active(doc,'t',f);
 if(!active && (!s || cannotAdd('t')))return;
 if(mutate(()=>{
  if(active && !active.embedded && !s)doc.parts=doc.parts.filter(p=>p.id!==active.id);
  else (active?.source||picture().c).title=s
 },'t'))dock('main')
}
function append(asset){
 if(doc.clips.length>=120||span(doc)>17910)return tell('已达到原型的工程上限');
 if(mutate(()=>{f=span(doc);doc.clips.push({id:Tracks.nextId(doc),asset,d:90,keys:{},ease:'smooth',fx:'',title:''})},'v','t','fx'))dock('main')
}
