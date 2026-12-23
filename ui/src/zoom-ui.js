function createZoomUI(){
 const viewport=$('viewport'),slider=$('zoom'),area=$('arrange'),resizer=$('resizeTimeline');
 let limit=4,windowStart=-1,viewWidth=0,resize;
 function sync(total,width){
  limit=TimeScale.maximum(total,width);
  zoom=clamp(zoom,1,limit);
  slider.value=TimeScale.value(zoom,limit);rangePaint(slider);
  const percent=Math.round(zoom*100)+'%',text=percent+' · 每帧 '+Number((width*zoom/total).toFixed(2))+' 像素';
  slider.title=text;slider.setAttribute('aria-valuetext',text);
  set('zoomLabel',zoom===1?'全片':Number(zoom.toFixed(1))+'×');
  $('zoomLabel').title=text;
  $('bigger').disabled=zoom>=limit;$('smaller').disabled=zoom<=1;
  windowStart=-1
 }
 function ticks(){
  const target=$('tickList'),width=viewport.clientWidth,scroll=viewport.scrollLeft;
  if(!target||!width||windowStart>=0&&width===viewWidth&&Math.abs(scroll-windowStart)<width*.35)return;
  viewWidth=width;windowStart=scroll;
  const total=span(doc),w=$('tracks').getBoundingClientRect().width;
  if(!w)return;
  target.innerHTML=TimeScale.ticks(total,w,scroll,width).map(({n,big})=>{
   const label=w/total>=6||n%30?tc(n).slice(3):tc(n).slice(3,8);
   return '<i class="tick '+(big?'big':'')+'" style="left:'+100*n/total+'%">'+
    (big?'<span style="'+(!n?'transform:none;left:7px':'')+'">'+label+'</span>':'')+'</i>'
  }).join('')
 }
 function change(value,mouse){
  if(blocked()||toolPanel.pending||resize){sync(span(doc),viewport.clientWidth);return}
  const old=zoom,width=viewport.clientWidth,next=clamp(value,1,limit);
  const before=$('tracks').getBoundingClientRect().width;
  const left=TimeScale.anchor(width,viewport.scrollLeft,before/width,before/width*next/old,f/span(doc),mouse);
  if(next!==old){zoom=next;timeline()}
  viewport.scrollLeft=left;ticks()
 }
 function fitSelection(){
  const ref=trackUI.selection,p=ref&&Tracks.find(doc,ref)||{start:picture().start,d:picture().c.d};
  const total=span(doc);
  change(total/Math.max(1,p.d)*.86);
  viewport.scrollLeft=viewport.clientWidth*((p.start+p.d/2)*zoom/total-.5);
  ticks()
 }
 function applyHeight(height){
  const max=Math.max(277,innerHeight-(innerWidth<=880?320:365));
  if(height===undefined)main.style.removeProperty('--b');
  else main.style.setProperty('--b',clamp(height,195,max)+'px');
  fit();graph();RhythmUI.sync();Connections.refresh()
 }
 function cancel(){
  if(!resize)return;
  const {start}=resize;resize=null;applyHeight(start)
 }
 slider.oninput=e=>change(TimeScale.ratio(+e.target.value,limit));
 slider.onchange=()=>slider.blur();
 click('smaller',()=>change(zoom/1.5));click('bigger',()=>change(zoom*1.5));
 click('fit',()=>change(1));click('zoomLabel',fitSelection);
 viewport.addEventListener('scroll',ticks,{passive:true});
 viewport.addEventListener('wheel',e=>{
  if(!e.ctrlKey&&!e.altKey)return;
  e.preventDefault();
  change(zoom*(e.deltaY>0?1/1.3:1.3),e.clientX-viewport.getBoundingClientRect().left)
 },{passive:false});
 resizer.onpointerdown=e=>{
  if(e.button!==0||blocked())return;
  e.preventDefault();resize={id:e.pointerId,y:e.clientY,start:$('bottom').getBoundingClientRect().height};
  resizer.setPointerCapture(e.pointerId)
 };
 resizer.onpointermove=e=>{if(resize?.id===e.pointerId)applyHeight(resize.start+resize.y-e.clientY)};
 resizer.onpointerup=()=>{resize=null};
 resizer.onlostpointercapture=resizer.onpointercancel=cancel;
 resizer.ondblclick=()=>applyHeight();
 resizer.onkeydown=e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();e.stopPropagation();
   applyHeight($('bottom').getBoundingClientRect().height+(e.key==='ArrowUp'?24:-24))
  }
 };
 window.addEventListener('blur',cancel);
 window.addEventListener('resize',()=>{cancel();if(main.style.getPropertyValue('--b'))applyHeight(parseInt(main.style.getPropertyValue('--b')))});
 return {sync,ticks,change,cancel,fitSelection,get resizing(){return !!resize}}
}
