let movieJob=null;
function openMovieDialog(){
 const total=span(doc), mix=Mixer.plan(doc,pool),vol=mix.hasAudio?volume():0;
 const choices=Object.entries(Movie.formats).map(([key,v])=>
  '<label><input type="radio" name="format" value="'+key+'" '+(key==='mp4'?'checked':'')+'>'+
  '<span><b>'+v.name+'</b>'+v.detail+'</span></label>').join('');
 dialog('导出视频',
  '<p>完整时间轴 · '+Number((total/FPS).toFixed(2))+' 秒 · '+total+' 帧 · '+FPS+' fps</p>'+
  '<fieldset id="movieOptions"><div class="formats" role="radiogroup" aria-label="视频格式">'+choices+'</div>'+
  '<label class="row">分辨率<select id="movieSize"><option value="1080">1920 × 1080</option><option value="720">1280 × 720</option></select></label>'+
  '<label class="row">'+(mix.parts.length?'声音混合':mix.practice?'练习音轨':'没有音频')+'<span class="row">'+(vol?'音量 '+Math.round(vol*100)+'%':'已静音')+
  '<input type="checkbox" id="movieAudio" '+(vol?'checked':'disabled')+'></span></label>'+
  '</fieldset><div id="movieInfo" role="status"></div>'+
  '<div id="movieProgress" hidden><div class="row"><span id="movieStage"></span><b id="moviePercent"></b></div>'+
  '<progress id="movieBar" aria-label="导出进度" value="0" max="'+total+'"></progress></div>'+
  '<button class="accent" id="makeMovie">'+ico('Download')+'开始导出</button>'+
  '<button id="cancelMovie" hidden>取消导出</button>'+
  '<div id="otherExports">'+entry('saveJson','FileJson','保存工程副本')+entry('png','Image','当前预览帧 · PNG  1280 × 720')+'</div>');
 const format=()=>$('movieOptions').querySelector('input[name="format"]:checked').value;
 const sound=()=>$('movieAudio').checked?vol:0;
 function describe(){
  const info=$('movieInfo'), preset=Movie.formats[format()];
  info.classList.remove('invalid');
  info.textContent=preset.videoName+(sound()?' + '+preset.audioName:' · 无声')+' · 本地生成，完成后自动下载';
  if(doc.hide.v)info.append(document.createElement('br'),'画面轨已隐藏，视频将使用深色背景。')
 }
 function busy(value){
  $('movieOptions').disabled=value;
  for(const id of ['movieInfo','makeMovie','otherExports'])toggle(id,!value);
  toggle('movieProgress',value);
  toggle('cancelMovie',value);
  $(value?'cancelMovie':'makeMovie').focus()
 }
 function progress(done,count){
  $('movieBar').value=done;
  set('moviePercent',Math.min(99,Math.floor(done/count*100))+'%');
  set('movieStage',done===count?'正在封装视频…':done?'正在编码 · '+done+' / '+count+' 帧':'正在准备素材…')
 }
 $('movieOptions').onchange=describe;
 describe();
 click('cancelMovie',closeDlg);
 click('makeMovie',async()=>{
  if(movieJob)return;
  movieJob=new AbortController();
  const {signal}=movieJob, ext=format(), height=Number($('movieSize').value);
  progress(0,total);
  busy(true);
  let blob;
  try{
   blob=await Movie.encode(copy(doc),pool.slice(),{format:ext,height,volume:sound(),signal,progress});
  }catch(error){
   busy(false);
   if(signal.aborted){
    describe();
    tell('已取消导出，没有生成文件')
   }else{
    $('movieInfo').classList.add('invalid');
    set('movieInfo',error instanceof Movie.ExportError?error.message:
     error.name==='SecurityError'?'请用根目录 RIFT.html 打开工程后导出。':'视频生成失败，请尝试 720p 或其他格式。');
    console.warn(error)
   }
   return
  }finally{movieJob=null}
  const url=URL.createObjectURL(blob);
  const stamp=new Date().toISOString().replace(/[-:.TZ]/g,'');
  download(url,'RIFT-'+stamp+'-'+height+'p.'+ext);
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  tell('已生成 '+Movie.formats[ext].name+' · '+(blob.size/1e6).toFixed(1)+' MB，请查看浏览器下载')
 })
}
