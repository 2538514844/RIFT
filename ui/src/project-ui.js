function dialog(title,body){
 toolPanel.cancel();
 main.inert=true;
 stop();toggle('shade',true);html('dialog','<div class="row"><h2 id="dlgTitle">'+title+'</h2><button id="close" title="关闭">'+ico('X')+'</button></div>'+body);click('close',closeDlg)
}
function closeDlg(){
 if(movieJob){movieJob.abort();return}
 toggle('shade',false);
 main.inert=false
}
function download(url,name){
 let a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();closeDlg()
}
function exportDoc(){
 if(toolPanel.pending){closeDlg();return tell('请先应用工具或按 Esc 取消预览')}
 if(proposal){closeDlg();panel='agent';buttons();inspect();dock('agent');return tell('请先应用或放弃提案，再保存工程')}
 const data={doc,assets:pool.slice(8).map(({src,name})=>({name,src})),playhead:f};
 const ref=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));download(ref,'RIFT-summer.rift.json');setTimeout(()=>URL.revokeObjectURL(ref),10000);set('saveState','已导出工程')
}
function newDoc(newProject,assets,frame){
 toolPanel.reset();keySelection=null;
 stop();draft=true;pool.splice(8);assets.forEach(a=>addImage(a.name,a.src));doc=newProject;
 trackUI.selection=null;
 edits.clear();f=clamp(frame,0,span(doc)-1);proposal=null;point=null;mode='edit';zoom=1;$('zoom').value=100;
 prop='scale';tab='media';panel='controls';raw=false;$('filter').value='';closeDlg();render();dock('main')
}
function entry(id,n,text){return '<button class="entry" id="'+id+'">'+ico(n)+text+'</button>'}
function help(){
 dialog('键盘与操作','<p>示例使用照片和练习音轨，AI 由本地规则模拟。关闭前请保存工程。</p>'+
 '<p>横拖文字、运镜、音乐或标记可以单独移动。拖到画面片段上可对齐片头并绑定。按住 Shift 拖动保留绑定，按住 Alt 暂停吸附。选中后用上方菜单改绑或解绑，左右按钮逐帧微调。</p>'+
 '<p>在「工具」中选择工具。拖动刻度框选，起止帧从 0 开始，包含两端。移动选区时松手应用。调滑杆只会预览，点「应用」写入关键帧，Esc 取消。工具旁的键盘可改键，导入按钮可添加工具或预设。</p>'+
 [['播放 / 暂停','Space'],['前后逐帧','← / →'],['分割 / 删除画面','S / Delete'],['添加当前属性关键帧','K'],['循环选段 / 静音','L / M'],['吸附 / 节拍线 / 标记','N / B / D'],['原片 / 专注预览','O / F'],['撤销 / 重做','Ctrl Z / Ctrl Shift Z'],['导出工程','Ctrl S']].map(v=>'<p class="row">'+v[0]+'<kbd>'+v[1]+'</kbd></p>').join('')+'<p>拖动曲线上的点调整时机与数值。拖素材到画面替换图片，拖动时间轴上的片段可以重排。</p>')
}
function bindProjectUI(){
click('projectMenu',()=>{
 dialog('夏夜漫游','<p>1920 × 1080 · 30 fps · 本地工程<br>打开或重置会替换当前工程，请先保存修改。</p>'+entry('saveJson','Save','保存工程副本')+entry('openJson','FolderOpen','打开工程文件')+entry('restore','RotateCcw','恢复示例工程'));
 click('saveJson',exportDoc);click('openJson',()=>$('load').click());click('restore',()=>{newDoc(seed(),[],270);set('saveState','演示工程')})
});
click('export',()=>{
 if(toolPanel.pending)return tell('请先应用工具或按 Esc 取消预览');
 if(proposal)return tell('请先应用或放弃 AI 提案，再导出');
 openMovieDialog();
 click('saveJson',exportDoc);click('png',()=>{
  try{download(canvas.toDataURL(),'RIFT-'+f+'.png')}
  catch(error){
   if(error.name!=='SecurityError')throw error;
   tell('浏览器限制了本地图片导出。请保存工程，改用 RIFT.html 打开。')
  }
 })
});
$('load').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  if(file.size>45000000)throw Error();
  let a=JSON.parse(await file.text());if(!validate(a.doc,a.assets))throw Error();
  newDoc(a.doc,a.assets,Number.isInteger(a.playhead)?a.playhead:0);set('saveState','已载入工程')
 }catch(e){tell('无法读取，请使用本原型导出的 RIFT 工程')}
};
$('files').onchange=async e=>{
 let list=[...e.target.files];e.target.value='';
 let size=pool.slice(8).reduce((a,b)=>a+b.src.length,0);
 let ok=0;
 for(let file of list){
  if(!/^image\/(webp|png|jpeg)$/.test(file.type)||size+file.size*1.34>36000000||pool.length>=32)continue;
  let src=await new Promise(res=>{let r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>res(null);r.readAsDataURL(file)});
  if(!src)continue;
  const img=new Image();img.src=src;try{await img.decode()}catch(e){continue}
  size+=src.length;ok++;addImage(file.name.replace(/\.[^.]+$/,''),src)
 }
 if(ok){tab='media';$('filter').value='';library();$('library').scrollTop=$('library').scrollHeight;set('saveState','未导出更改')}
 tell('已导入 '+ok+' 张图片'+(ok<list.length?' · 部分超限或格式不支持':''))
};
$('shade').onclick=e=>{if(e.target===$('shade')&&!movieJob)closeDlg()};
}
