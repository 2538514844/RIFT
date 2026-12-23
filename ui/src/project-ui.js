function dialog(title,body){
 toolPanel.cancel();
 main.inert=true;
 stop();toggle('shade',true);html('dialog','<div class="row"><h2 id="dlgTitle">'+title+'</h2><button id="close" title="关闭">'+ico('X')+'</button></div>'+body);click('close',closeDlg)
}
function closeDlg(){
 AnchorUI.abort();
 if(mediaJob){mediaJob.abort();return}
 closeMediaPreview();
 if(movieJob){movieJob.abort();return}
 if($('penView')){SubjectUI.stop();$('dialog').replaceChildren()}
 if($('trackProgress')){MaskTrackUI.cancel();$('dialog').replaceChildren()}
 if($('precisionView')){PrecisionUI.close();$('dialog').replaceChildren()}
 toggle('shade',false);
 main.inert=false;canvasUI.refresh()
}
function download(url,name){
 let a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();closeDlg()
}
function exportDoc(){
 if(toolPanel.pending){closeDlg();return tell('请先应用工具或按 Esc 取消预览')}
 if(proposal){closeDlg();panel='agent';buttons();inspect();dock('agent');return tell('请先应用或放弃提案，再保存工程')}
 try{
  const {blob,ext}=ProjectFile.save(doc,pool,f);
  const ref=URL.createObjectURL(blob);
  download(ref,'RIFT-'+Date.now()+'.'+ext);setTimeout(()=>URL.revokeObjectURL(ref),30000);set('saveState','已导出工程')
 }catch(error){tell(error.message)}
}
function newDoc(newProject,assets,frame){
 PrecisionUI.reset();
 MaskUI.reset();toolPanel.reset();keySelection=null;canvasUI.show(false);$('stageZoom').value=100;
 stop();draft=true;thumbnails.clear();pool=pool.slice(0,8).concat(assets);doc=newProject;
 trackUI.selection=null;
 RhythmUI.selection=null;
 edits.clear();f=clamp(frame,0,span(doc)-1);proposal=null;mode='edit';zoom=1;$('zoom').value=0;$('arrange').scrollTop=0;
 prop='scale';tab='media';panel='controls';raw=false;$('filter').value='';closeDlg();render();$('inspector').scrollTop=0;dock('main')
}
function entry(id,n,text){return '<button class="entry" id="'+id+'">'+ico(n)+text+'</button>'}
function help(){
 dialog('键盘与操作','<p>把恒定 30 或 60 fps 视频拖进窗口，或点左侧「导入」。点视频，选「用它开始剪辑」。按 Ctrl+S 保存含素材的工程，点左上角工程名重新打开。</p>'+
 '<p>在「音乐剪辑」里，按回车播放或暂停。默认空格加振动，J 让整幅画面渐黑再变亮。点键盘图标可改键。点音乐卡点轨上的色块编辑曲线。三个倍速只改变试听和预览，退出后空格恢复播放功能。</p>'+
 '<p>选中视频，在「蒙版 → 框选并跟踪」框住主体，松手自动分析前后画面。用「收起」继续剪辑。检查轮廓后点「创建主体层」。精细跟踪请用 RIFT-Local.exe。</p>'+
 '<p>选主视频点「＋ 空间字」。贴墙时只框同一平面的纹理，悬空时点在空中，也可框选同距离的背景再移位。用「整段摆放」定位置，「逐帧试播」检查抖动，「局部修偏」只调附近。新跟踪请用 RIFT-Local.exe。</p>'+
 '<p>选主体层，在重拍处点「发光」「描边」或「闪色」。拖动曲线上的点调时间和数值，拖紫色手柄调缓动。用「＋卡点」再加一拍。「预设」能保存这组效果，下次按播放头位置套用。</p>'+
 '<p>在预览区输入工程帧号可直接跳转。拖动画面两端修剪，选中叠画、标题或运镜后同样可以拖动两端。按 S 分割选中的音视频。</p>'+
 '<p>点「＋轨道」叠放画面、音乐或文字，点轨道名可管理。Ctrl+D 复制到新轨道。时间轴用 +、− 或 Ctrl+滚轮缩放，按反斜杠查看全片，上下拖动分隔线调高度。</p>'+
 '<p>点预览上方「变换」拖动位置、四角和旋转柄。右侧可添加蒙版，拖时间轴的黄色圆点到运镜即可连接。选 1:1 检查细节。需保留完整 RGB 时选无损 MOV。</p>'+
 '<p>横拖文字、运镜、叠画、音乐或标记可以单独移动。拖到画面片段上可对齐片头并绑定。按住 Shift 拖动保留绑定，按住 Alt 暂停吸附。选中后用上方菜单改绑或解绑，左右按钮逐帧微调。</p>'+
 '<p>播放时按 D 添加或删除标记。在「工具」选「背景闪色」，导入灰度蒙版。白色保留，黑色换背景。</p>'+
 '<p>在「工具」中选择工具。拖动刻度框选，起止帧从 0 开始，包含两端。移动选区时松手应用。调滑杆只会预览，点「应用」写入关键帧，Esc 取消。工具旁的键盘可改键，导入按钮可添加工具或预设。</p>'+
 '<p>点「工具 → ＋组合」可试用「柔和卡点」，或把已有工具按顺序组合。点步骤名查看中间效果，完整预览后点「应用」，一次撤销整组。工具与预设只存在当前浏览器，可单独导出留存。</p>'+
 [['播放 / 暂停','Space'],['前后逐帧','← / →'],['分割 / 删除所选','S / Delete'],['添加当前属性关键帧','K'],['循环选段 / 静音','L / M'],['吸附 / 节拍线 / 标记','N / B / D'],['原片 / 专注预览','O / F'],['撤销 / 重做','Ctrl Z / Ctrl Shift Z'],['保存工程副本','Ctrl S']].map(v=>'<p class="row">'+v[0]+'<kbd>'+v[1]+'</kbd></p>').join('')+'<p>拖动曲线上的点调整时机与数值。拖素材到画面替换图片，拖动时间轴上的片段可以重排。</p>')
}
function bindProjectUI(){
// A file dropped from Explorer must not navigate away from the unsaved timeline.
document.addEventListener('dragover',e=>{
 if(e.dataTransfer.types.includes('Files'))e.preventDefault()
});
document.addEventListener('drop',e=>{
 if(!e.dataTransfer.types.includes('Files'))return;
 e.preventDefault();
 if(!$('shade').hidden)return;
 const list=[...e.dataTransfer.files];
 if(list.some(file=>/\.rift(?:\.json)?$/i.test(file.name)))
  return tell('请先保存当前修改，再点左上角工程名 → 打开工程文件');
 if(list.length)importMedia(list)
});
click('projectMenu',()=>{
 dialog(esc(document.querySelector('#projectMenu b').textContent),'<p>1920 × 1080 · 30 fps · 本地工程<br>打开或重置会替换当前工程，请先保存修改。</p>'+entry('saveJson','Save','保存工程副本')+entry('openJson','FolderOpen','打开工程文件')+entry('restore','RotateCcw','恢复示例工程'));
 click('saveJson',exportDoc);click('openJson',()=>$('load').click());click('restore',()=>{newDoc(seed(),[],270);set('saveState','演示工程')})
});
click('export',()=>{
 if(toolPanel.pending)return tell('请先应用工具或按 Esc 取消预览');
 if(proposal)return tell('请先应用或放弃 AI 提案，再导出');
 openMovieDialog();
 click('saveJson',exportDoc);click('png',async()=>{
  await previewFrames.ready();
  if($('shade').hidden||movieJob)return;
  if(!$('frameError').hidden)return tell('当前帧无法读取');
  try{download(canvas.toDataURL(),'RIFT-'+f+'.png')}
  catch(error){
   if(error.name!=='SecurityError')throw error;
   tell('浏览器限制了本地图片导出。请保存工程，改用 RIFT.html 打开。')
  }
 })
});
$('load').onchange=e=>{
 const file=e.target.files[0];e.target.value='';if(file)loadProject(file)
};
$('files').onchange=e=>{
 const list=[...e.target.files];e.target.value='';if(list.length)importMedia(list)
};
$('shade').onclick=e=>{if(e.target===$('shade')&&!movieJob)closeDlg()};
}
