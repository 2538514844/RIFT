let movieJob=null;
function openMovieDialog(){
 const total=span(doc), mix=Mixer.plan(doc,pool),vol=mix.hasAudio?volume():0;
 const choices=Object.entries(Movie.formats).map(([key,v])=>
  '<label><input type="radio" name="format" value="'+key+'" '+(key==='mp4'?'checked':'')+'>'+
  '<span><b>'+v.name+'</b>'+v.detail+'</span></label>').join('');
 dialog('导出视频',
  '<p id="movieSummary"></p>'+
  '<fieldset id="movieOptions"><div class="formats" role="radiogroup" aria-label="视频格式">'+choices+'</div>'+
  '<label class="row">导出范围<select id="movieRange"><option value="all">完整时间轴</option><option value="clip">当前画面片段</option><option value="custom">指定起止帧</option></select></label>'+
  '<div class="row" id="movieFrames" hidden><label>起始 <input type="number" min="0" max="'+(total-1)+'" step="1" value="0" id="movieFrom"></label>'+
  '<label>结束（含） <input type="number" min="0" max="'+(total-1)+'" step="1" value="'+(total-1)+'" id="movieThrough"></label></div>'+
  '<label class="row">分辨率<select id="movieSize"><option value="1080">1920 × 1080</option><option value="720">1280 × 720</option></select></label>'+
  '<label class="row">画质<select id="movieQuality"><option value="high">高画质</option><option value="standard">标准 · 文件较小</option><option value="lossless">无损 RGB · MOV</option></select></label>'+
  '<label class="row">'+(mix.parts.length?'声音混合':mix.practice?'练习音轨':'没有音频')+'<span class="row">'+(vol?'音量 '+Math.round(vol*100)+'%':'已静音')+
  '<input type="checkbox" id="movieAudio" '+(vol?'checked':'disabled')+'></span></label>'+
  '</fieldset><div id="movieInfo" role="status"></div>'+
  '<div id="movieProgress" hidden><div class="row"><span id="movieStage"></span><b id="moviePercent"></b></div>'+
  '<progress id="movieBar" aria-label="导出进度" value="0" max="'+total+'"></progress></div>'+
  '<button class="accent" id="makeMovie">'+ico('Download')+'开始导出</button>'+
  '<button id="cancelMovie" hidden>取消导出</button>'+
  '<div id="otherExports">'+entry('saveJson','FileJson','保存工程副本')+entry('png','Image','当前预览帧 · PNG  1920 × 1080')+'</div>');
 const format=()=>$('movieOptions').querySelector('input[name="format"]:checked').value;
 const sound=()=>$('movieAudio').checked?vol:0;
 function range(){
  const mode=$('movieRange').value;
  if(mode==='custom')return {start:$('movieFrom').valueAsNumber,end:$('movieThrough').valueAsNumber+1};
  if(mode==='clip'){const {c,start}=picture();return {start,end:start+c.d}}
  return {start:0,end:total}
 }
 function describe(e){
  const quality=$('movieQuality');
  if(quality.value==='lossless'){
   if(e?.target===quality)$('movieOptions').querySelector('[value="mov"]').checked=true;
   else if(format()!=='mov')quality.value='high'
  }
  const {start,end}=range(),valid=Movie.validRange(start,end,total);
  toggle('movieFrames',$('movieRange').value==='custom');
  $('makeMovie').disabled=!valid;
  const label=$('movieRange').value==='all'?'完整时间轴':'第 '+start+' – '+(end-1)+' 帧';
  set('movieSummary',valid?label+' · '+Number(((end-start)/FPS).toFixed(2))+' 秒 · '+(end-start)+' 帧 · '+FPS+' fps':'请填写 0 到 '+(total-1)+' 之间的整数帧，结束帧不能早于起始帧');
  $('movieSummary').classList.toggle('invalid',!valid);
  const info=$('movieInfo'), preset=Movie.formats[format()];
  info.classList.remove('invalid');
  const lossless=quality.value==='lossless';
  const soundInfo=sound()?' + '+preset.audioName+(mix.channels===2?' 立体声':''):' · 无声';
  const rate=($('movieSize').value==='1080'?10:5)*(quality.value==='high'?3:1);
  info.textContent=lossless?'PNG 逐帧'+soundInfo+' · 建议用 1080p 对照预览。适合后期，部分播放器不支持。文件上限 1 GiB，可分段导出。':
   preset.videoName+soundInfo+' · 目标 '+rate+' Mbps · 有损压缩，本地生成';
  if(doc.hide.v)info.append(document.createElement('br'),'主画面轨已隐藏，请确认后导出。')
 }
 function busy(value){
  $('movieOptions').disabled=value;
  for(const id of ['movieInfo','makeMovie','otherExports'])toggle(id,!value);
  toggle('movieProgress',value);
  toggle('cancelMovie',value);
  $(value?'cancelMovie':'makeMovie').focus()
 }
 function progress(done,count,bytes){
  $('movieBar').max=count;$('movieBar').value=done;
  set('moviePercent',Math.min(99,Math.floor(done/count*100))+'%');
  set('movieStage',done===count?'正在封装视频…':done?'正在编码 · '+done+' / '+count+' 帧'+(bytes?' · '+(bytes/1e6).toFixed(1)+' MB':''):'正在准备素材…')
 }
 $('movieOptions').oninput=$('movieOptions').onchange=describe;
 describe();
 click('cancelMovie',closeDlg);
 click('makeMovie',async()=>{
  if(movieJob)return;
  movieJob=new AbortController();
  const {signal}=movieJob, ext=format(), height=Number($('movieSize').value);
  const {start,end}=range();
  progress(0,end-start);
  busy(true);
  let blob;
  try{
   blob=await Movie.encode(copy(doc),pool.slice(),{format:ext,height,volume:sound(),quality:$('movieQuality').value,signal,progress,start,end});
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
