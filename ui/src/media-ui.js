let mediaJob=null,previewUrl=null;
function closeMediaPreview(){
 if(!previewUrl)return;
 const player=$('sourcePreview');
 if(player){player.pause();player.removeAttribute('src');player.load()}
 URL.revokeObjectURL(previewUrl);previewUrl=null
}
function startMediaJob(title){
 dialog(title,'<p id="mediaStatus" role="status">正在读取本地文件…</p>'+entry('cancelMedia','X','取消'));
 mediaJob=new AbortController();
 click('cancelMedia',closeDlg);
 return mediaJob.signal
}
async function loadProject(file){
 if(mediaJob)return;
 const signal=startMediaJob('打开工程');
 try{
  const result=await ProjectFile.load(file,signal,name=>set('mediaStatus','检查素材 · '+name));
  signal.throwIfAborted();mediaJob=null;
  newDoc(result.doc,result.pool,result.frame);
  set('saveState','已载入工程')
 }catch(error){
  mediaJob=null;closeDlg();
  tell(signal.aborted?'已取消打开':error instanceof MediaFiles.Problem?error.message:'工程不完整或格式不支持，已保留当前工程')
 }
}
async function importMedia(list,asMask=false,maskTarget){
 if(mediaJob||blocked())return;
 if(toolPanel.pending)return tell('请先应用或取消工具预览');
 const signal=startMediaJob('导入素材'),items=[],errors=[];
 for(const file of list){
  set('mediaStatus','检查 '+(items.length+errors.length+1)+' / '+list.length+' · '+file.name);
  if(asMask&&!/^image\/(webp|png|jpeg)$/.test(file.type)){errors.push('蒙版请选择 PNG、JPEG 或 WebP 灰度图');continue}
  try{items.push(await MediaFiles.open(file,pool.slice(8).concat(items),signal))}
  catch(err){errors.push(file.name+' · '+err.message)}
  if(signal.aborted)break
 }
 mediaJob=null;closeDlg();
 if(signal.aborted)return tell('已取消导入，工程未修改');
 if(items.length){
  tab='media';$('filter').value='';
  mutate(()=>{
   pool.push(...items);
   if(items.some(a=>a.file))doc.schema=Layers.mediaSchema(doc);
   if(asMask)doc=Layers.register(doc,pool.length-1).doc;
   if(maskTarget)doc=MaskUI.update(doc,maskTarget,MaskModel.create('image',doc.masks.at(-1).id))
  });
  $('library').scrollTop=$('library').dataset.view==='list'?$('library').scrollHeight:0
 }
 const result='已导入 '+items.length+' 份素材';
 if(errors.length){
  dialog(result,'<p>以下文件未导入</p>'+errors.map(s=>'<p class="media-note">'+esc(s)+'</p>').join('')+entry('mediaDone','Check','知道了'));
  click('mediaDone',closeDlg)
 }else tell(result)
}
function assetUses(i){
 return doc.clips.concat(doc.parts||[],doc.masks||[]).filter(c=>c.asset===i||c.anchor25?.asset===i)
}
function removeAsset(i){
 if(i<8||assetUses(i).length)return tell('请先移除使用这份素材的片段');
 closeDlg();
 mutate(()=>{
  pool.splice(i,1);
  for(const item of doc.clips.concat(doc.parts||[],doc.masks||[])){
   if(item.asset>i)item.asset--;
   if(item.anchor25?.asset>i){
    const b=item.anchor25,asset=b.asset-1;
    item.anchor25={...b,asset,...(b.v===3&&b.base?{base:{...b.base,asset}}:{})}
   }
  }
 })
}
function showAsset(i){
 const a=pool[i],audio=a.kind==='audio',video=a.kind==='video';
 const tag=audio?'audio':'video', inUse=assetUses(i).length;
 const detail=[audio?'音频':a.width+' × '+a.height,video?(a.fps===60?'60 fps → 30 fps':'30 fps')+' · '+a.codec.toUpperCase():'',
  a.frames?tc(a.frames)+' · '+a.frames+' 帧':'图片',
  a.audio?a.audio.codec.toUpperCase()+' · '+a.audio.rate+' Hz · '+(a.audio.pcm.length===2?'立体声':'单声道'):video?'无声':''].filter(Boolean).join('　');
 dialog('素材详情','<h3 class="media-note">'+esc(a.name)+'</h3>'+
  (a.file?'<'+tag+' id="sourcePreview" controls playsinline></'+tag+'>':'<img id="imagePreview">')+
  '<p>'+esc(detail)+'</p><div id="mediaActions"></div>'+
  entry('removeAsset','Trash2',inUse?'使用中 · '+inUse+' 处引用':'从工程移除'));
 if(a.file){previewUrl=URL.createObjectURL(a.file);$('sourcePreview').src=previewUrl}
 else $('imagePreview').src=a.src;
 if(audio){
  html('mediaActions','<p>从播放头开始，超出画面的部分会先裁掉。</p>');
  LaneUI.assetButtons(i,true)
 }else{
  html('mediaActions','<button class="accent" id="startAsset">用它开始剪辑</button>'+
   '<p>替换整条时间轴，保留素材库，可撤销。</p>'+entry('appendAsset','Plus','追加到末尾'));
  LaneUI.assetButtons(i,false);
  click('startAsset',()=>startWith(i));
  click('appendAsset',()=>{closeDlg();append(i)})
 }
 if(!a.file){
  const mask=doc.masks?.find(m=>m.asset===i);
  $('mediaActions').insertAdjacentHTML('beforeend',entry('useMask','Layers3',mask?'取消蒙版用途':'用作灰度蒙版'));
  click('useMask',()=>registerMask(i,mask));
 }
 $('removeAsset').disabled=!!inUse;
 click('removeAsset',()=>removeAsset(i))
}
function mediaCard(item,i){
 const a=pool[i],audio=a.kind==='audio',video=a.kind==='video',imported=i>=8;
 const c=doc.clips.find(v=>v.asset===i);
 item.className='asset';item.tabIndex=0;item.dataset.asset=i;item.draggable=true;
 if(imported)item.style.order=-1;
 const ext=a.file?.type?.split('/')[1];
 const suffix=ext?'.'+({quicktime:'mov',mpeg:'mp3','x-wav':'wav'}[ext]||ext):'';
 const iconName=audio?'Music2':video?'Film':'Image';
 item.innerHTML='<div class="thumb">'+(audio?'<div class="sound-card">'+ico('AudioLines')+'</div>':'<img draggable="false">')+
  ico(iconName)+'<span class="length">'+tc(a.frames||c?.d||90).slice(3)+'</span>'+
  (audio?'':'<button title="追加到末尾">'+ico('Plus')+'</button>')+'</div>'+
  '<div class="name">'+esc(a.name+suffix)+'</div>'+
  (imported?'<button class="asset-info" title="素材详情与移除">详情</button>':'');
 if(!audio)item.querySelector('img').src=a.src;
 if(imported)item.querySelector('.asset-info').onclick=e=>{e.stopPropagation();showAsset(i)};
 item.title=a.file?'查看或试听素材':'单击定位或添加，双击追加，拖到画面轨替换';
 item.onclick=()=>{
  if(a.file)return showAsset(i);
  if(!c){append(i);return}
  selectClip(c.id);dock('main')
 };
 if(!audio){
  item.querySelector('.thumb button').onclick=e=>{e.stopPropagation();append(i)};
  if(!a.file)item.ondblclick=()=>{if(c)append(i)};
 }
 item.ondragstart=e=>{drag={asset:i};e.dataTransfer.setData('text/plain','asset'+i)};
 item.ondragend=()=>drag=null;
 item.onkeydown=e=>{if(e.target===item&&e.key==='Enter')item.click()}
}
