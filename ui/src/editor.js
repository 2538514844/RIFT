// Layout fallback for old embedded Chromium builds.
(function checkFlexGap(){
 const test=document.createElement('div');
 test.style.cssText='display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
 test.append(document.createElement('div'),document.createElement('div'));document.body.append(test);
 if(test.scrollHeight<1)document.documentElement.classList.add('nogap');
 test.remove()
})();
const $=id=>document.getElementById(id),all=s=>[...document.querySelectorAll(s)],click=(id,fn)=>$(id).onclick=fn;
const ico=n=>'<svg viewBox="0 0 24 24" class="ic" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(glyphs[n]||'')+'</svg>';
const icon=(id,n)=>$(id).innerHTML=ico(n);
all('[data-i]').forEach(e=>{e.innerHTML=ico(e.dataset.i);if(e.title)e.setAttribute('aria-label',e.title)});
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const on=(el,v)=>el.classList.toggle('on',!!v),toggle=(id,v)=>$(id).hidden=!v,html=(id,v)=>$(id).innerHTML=v;
const set=(id,v)=>$(id).textContent=v;
let doc=seed(),f=270,mode='edit',prop='scale',tab='media',panel='controls',playing=false,loop=false,bpm=true,snap=true,zoom=1,raw=false,wipe=.5,proposal=null,draft=true;
let pool=[],stack=[],future=[],notice,point=null,seqStart=0,seqEnd=0,ts=0,base=0,drag=null;
const main=$('app'), canvas=$('canvas'),g=canvas.getContext('2d');
const picture=()=>locate(doc,f);
function motionAt(project,frame){
 const fx=project.parts?.length && Tracks.active(project,'fx',frame);
 return fx?{c:fx.source,start:fx.start,local:frame-fx.start}:locate(project,frame)
}
const current=()=>motionAt(doc,f),sel=()=>current().c;
const titleAt=(project,frame)=>Tracks.active(project,'t',frame)?.source.title||'';
const motionSources=()=>doc.clips.concat((doc.parts||[]).filter(p=>p.lane==='fx'));
const motionSource=id=>motionSources().find(c=>c.id===id);
const assetFor=c=>c.asset??locate(doc,Tracks.find(doc,{lane:'fx',id:c.id}).start).c.asset;
const trackUI=createTrackUI();
const editorKeys={' ':'play',arrowleft:'back',arrowright:'next',s:'split',delete:'cutDelete',l:'loop',m:'mute',d:'mark',n:'snap',b:'markers',f:'expand',o:'original',k:'addKey',v:'cursor'};
let keySelection=null, previewClip=null;
const live=c=>previewClip?.id===c.id?previewClip:draft?patched(c,proposal):c;
const toolPanel=createToolPanel({
 editorKeys,
 remount(){stop();inspect();$('inspector').scrollTop=0},
 read:()=>({doc:sel().lane==='fx'?{...doc,clips:motionSources()}:doc,...current(),selection:keySelection}),
 select(range){keySelection=range},
 preview(clip){
  previewClip=clip;
  if(clip)raw=false;
  on($('original'),raw);
  set('viewName',clip?'工具预览':mode==='compare'?'对比预览':'预览');
  const lane=document.querySelector('.clip.fx[data-id="'+sel().id+'"] .fx-content');
  if(lane)lane.innerHTML=motionLabel(live(sel()));
  paint()
 },
 apply({clip,selection}){
  if(clip.id!==sel().id||blocked('fx')||cannotAdd('fx'))return false;
  stop();checkpoint();
  const list=sel().lane==='fx'?doc.parts:doc.clips;
  list[list.indexOf(sel())]=clip;
  keySelection=selection;
  this.preview(null);
  if(clip.fx && !document.querySelector('.clip.fx[data-id="'+clip.id+'"]'))timeline()
  return true
 }
});
function tell(s){set('toast',s);toggle('toast',true);clearTimeout(notice);notice=setTimeout(()=>toggle('toast',false),2700)}
function addImage(name,src){
 const img=new Image(),id=pool.length;
 pool.push({name,src,img});
 img.onload=()=>{if(picture().c.asset===id)paint()};
 img.src=src
}
files.forEach((url,i)=>addImage(names[i],url));
const rangePaint=el=>el.style.setProperty('--pct',100*(el.value-el.min)/(el.max-el.min)+'%');
const volume=()=>doc.mute?0:Number($('gain').value)/100;
function blocked(...lanes){
 if(trackUI.dragging)return true;
 if(toolPanel.dragging){tell('请先松手或按 Esc 取消拖动');return true}
 if(proposal){tell('请先应用或放弃 AI 提案');return true}
 if(lanes.some(l=>doc.lock[l])){tell('相关轨道已锁定');return true}return false
}
function cannotAdd(lane){
 const {c,start}=picture();
 if(!doc.parts?.length || Tracks.active(doc,lane,f))return false;
 if(!Tracks.items(doc,false).some(p=>p.lane===lane && Tracks.overlaps(p,{start,d:c.d})))return false;
 tell('这段画面已部分覆盖'+Tracks.labels[lane]+'，请先移动已有元素或分割画面');
 return true
}
function snapshot(){return {doc:copy(doc),f,keySelection,part:trackUI.selection}}
function checkpoint(){
 stack.push(snapshot());if(stack.length>80)stack.shift();future=[];
 set('saveState','未导出更改');buttons()
}
function mutate(action,...lanes){
 if(blocked(...lanes))return false;
 stop();checkpoint();action();f=clamp(f,0,span(doc)-1);point=null;
 if(lanes.includes('fx') && doc.parts)doc.parts=doc.parts.filter(p=>p.lane!=='fx'||p.fx||Object.keys(p.keys).length);
 if(lanes.includes('fx')||keySelection?.clipId!==sel().id)keySelection=null;
 render();return true
}
function historyStep(back){
 if(blocked())return;
 if(toolPanel.pending){toolPanel.discard();tell('已取消工具预览');return}
 let from=back?stack:future,to=back?future:stack;if(!from.length)return;
 stop();to.push(snapshot());let v=from.pop();doc=v.doc;f=v.f;keySelection=v.keySelection;trackUI.selection=v.part;point=null;set('saveState','未导出更改');render()
}
function buttons(){
 $('undo').disabled=!stack.length||!!proposal;$('redo').disabled=!future.length||!!proposal;
 $('cutDelete').disabled=!!proposal||trackUI.selection?.lane==='a'||(!trackUI.selection&&doc.clips.length===1);
 $('split').disabled=!!proposal;
 ['snap','markers','loop','original'].forEach((n,i)=>on($(n),[snap,bpm,loop,raw][i]));
 icon('mute',!volume()?'VolumeX':'Volume2');
 all('#modes button').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
 all('#insTabs button').forEach(b=>b.classList.toggle('active',b.dataset.panel===panel));
 document.querySelector('.notice').hidden=!proposal;
 main.classList.toggle('motion',mode==='motion');
 set('viewName',previewClip?'工具预览':mode==='compare'?'对比预览':proposal&&sel().id===proposal.id?(draft?'预览提案':'修改前'):'预览');
 if($('ab')){on($('ab'),mode==='compare');on($('before'),mode!=='compare'&&!draft);on($('listen'),mode!=='compare'&&draft)};
 set('target','@ '+pool[proposal?assetFor(motionSource(proposal.id)):picture().c.asset].name);
 $('ask').placeholder=proposal?'试听后可再输入一条指令':'告诉 AI 如何调整这个片段…';
 $('gain').disabled=doc.mute;Music.level(volume());rangePaint($('gain'));rangePaint($('zoom'))
}
function fit(){
 const w=$('monitor').clientWidth-(innerWidth<=880?12:28),h=$('monitor').clientHeight;
 const size=Math.min(w,h*16/9);$('screen').style.width=Math.max(0,size)+'px';$('screen').style.height=Math.max(0,size*9/16)+'px'
}
function paint(project=doc,frame=f){
 const {c}=locate(project,frame),{c:motion,local}=motionAt(project,frame),w=canvas.width,h=canvas.height;
 const title=titleAt(project,frame);
 const peek=mode==='compare'&&!raw,comparePrev=proposal&&proposal.id===motion.id;
 function layer(src,plain){
   g.save();g.fillStyle='#090b0d';g.fillRect(0,0,w,h);
   const im=pool[c.asset].img;
   if(im.naturalWidth&&!doc.hide.v){
    g.save();
    const ratio=Math.max(w/im.naturalWidth,h/im.naturalHeight),x=im.naturalWidth*ratio,y=im.naturalHeight*ratio;
    if(!plain&&!doc.hide.fx){
     let sc=at(src,'scale',local)/100;
     g.translate(w/2+at(src,'x',local)*w/1920,h/2+at(src,'y',local)*h/1080);
     g.rotate(at(src,'rot',local)*Math.PI/180);g.scale(sc,sc);g.translate(-w/2,-h/2);
     g.globalAlpha=at(src,'opacity',local)/100
    }
    g.drawImage(im,(w-x)/2,(h-y)*(c.asset===5?.68:.51),x,y);g.restore()
   }
   if(!plain&&!doc.hide.t&&title){g.save();g.font='600 60px Arial, sans-serif';g.fillStyle='#fcfaf7';g.shadowBlur=15;g.shadowColor='#000a';g.textAlign='center';g.fillText(title,w/2,h*.53,w*.83);g.restore()}
   g.restore()
 }
 layer(peek&&comparePrev?patched(motion,proposal):live(motion),raw);
 if(peek){g.save();g.beginPath();g.rect(0,0,w*wipe,h);g.clip();layer(motion,!comparePrev&&!previewClip);g.restore()}
 toggle('leftTag',peek||raw);toggle('rightTag',peek);toggle('wipe',peek);toggle('nosrc',doc.hide.v);
 set('leftTag',peek&&(comparePrev||previewClip)?'修改前':'原片');set('rightTag',previewClip?'工具预览':comparePrev?'AI 提案':'当前');$('wipe').style.left=wipe*100+'%'
}
function pointer(el,down,move,end){
 el.onpointerdown=e=>{
  if(e.button!==0||down(e)===false)return;
  e.preventDefault();el.setPointerCapture(e.pointerId);
  el.onpointermove=move;el.onpointerup=el.onpointercancel=ev=>{el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;if(end)end(ev)}
 }
}
pointer($('wipe'),()=>true,e=>{let r=canvas.getBoundingClientRect();wipe=clamp((e.clientX-r.left)/r.width,.03,.97);paint()});
function updateTime(){
 toolPanel.syncTime();
 const code=tc(f);set('now',code);set('total',tc(span(doc)));set('timecode',code);
 const p=$('ph');if(p){p.style.left=f/span(doc)*100+'%';let v=$('viewport'),x=p.offsetLeft;
  if(x<v.scrollLeft||x>=v.scrollLeft+v.clientWidth)v.scrollLeft=Math.max(0,x-v.clientWidth*.25)
 }
}
function go(frame){
 toolPanel.cancel();
 const prev=sel().id,oldVideo=picture().c.id;f=clamp(Math.round(frame),0,span(doc)-1);
 if(sel().id!==prev){
  toolPanel.reset();
  point=null;keySelection=null;buttons();inspect();assetState();highlight()
 }else if(oldVideo!==picture().c.id){buttons();assetState();highlight()}
 if($('caption') && document.activeElement!==$('caption'))$('caption').value=titleAt(doc,f);
 updateTime();paint();syncParams()
}
let animFrame;
function stop(){playing=false;cancelAnimationFrame(animFrame);Music.stop();icon('play','Play')}
function play(scope){
 if(playing){stop();return}
 if(span(doc)-1===f&&!loop&&!scope&&!toolPanel.pending)go(0);
 const p=scope||toolPanel.pending?current():loop?picture():null;
 seqStart=p?p.start:0;seqEnd=p?p.start+p.c.d:span(doc);
 if(scope)go(seqStart);
 playing=true;icon('play','Pause');base=f;Music.play(f,volume(),Tracks.audioStart(doc));ts=performance.now();animFrame=requestAnimationFrame(animate)
}
function animate(t){
 if(!playing)return;let dst=base+Math.floor(Math.max(0,t-ts)*FPS/1000);
 if(dst>=seqEnd){
  if(loop){ts=t;base=dst=seqStart;Music.play(dst,volume(),Tracks.audioStart(doc))}
  else{stop();go(seqEnd-1);return}
 }
 if(dst!==f)go(dst);animFrame=requestAnimationFrame(animate)
}
function dock(id){
 main.dataset.dock=id==='agent'?'right':id;
 all('#mob button').forEach(b=>b.classList.toggle('active',b.dataset.dock===id));
 if(id==='right' && panel==='tools' && $('toolSelect'))return;
 if(id==='agent'||id==='right'){panel=id==='agent'?'agent':'controls';inspect();buttons()}
}
function chooseMode(m){
 mode=m;raw=false;draft=true;if(mode==='motion')panel='controls';
 buttons();if(panel!=='tools')inspect();
 if(proposal)timeline();paint();fit()
}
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
function selectClip(id){
 stop();trackUI.select(null);
 const part=doc.parts?.find(p=>p.id===id && p.lane==='fx');
 if(part)return go(Tracks.find(doc,part).start+Math.floor(part.d*.42));
 let a=0;for(let c of doc.clips){if(c.id===id){go(a+Math.floor(c.d*.42));break}a+=c.d}
}
function motionLabel(c){
 const pts=c.keys[prop]||Object.values(c.keys)[0]||[];
 return '<i>fx</i>'+esc(c.fx)+pts.map(([t])=>'<em style="left:'+clamp(t/(c.d-1)*100,3,97)+'%"></em>').join('')
}
function timeline(){
 const total=span(doc),w=$('viewport').clientWidth*zoom,pct=d=>d/total*100+'%',style=(s,d)=>'left:'+pct(s)+';width:calc('+pct(d)+' - 2px)';
 let lanes='<div id="timecode" class="timecode"></div>',lines='',period=15;
 while(w/total*period<72)period*=2;
 for(let j=0;j<total;j+=period/4){
  lines+='<i class="tick '+(j%period===0?'big':'')+'" style="left:'+pct(j)+'">'+(j%period===0?'<span style="'+(!j?'transform:none;left:7px':'')+'">'+tc(j).slice(3,8)+(period===15&&j%30?'.5':'')+'</span>':'')+'</i>'
 }
 const layer=trackUI.layers(total,w,pct,style);
 let shape='<div class="ruler">'+lines+layer.m+'</div>';
 let s=0;
 for(let c of doc.clips){
   let html=' data-id="'+c.id+'" style="'+style(s,c.d)+'"',piece=html+'>';
   if(!c.fx&&!Object.keys(c.keys).length&&proposal?.id===c.id){
    layer.fx+='<div class="clip fx"'+piece+motionLabel(live(c))+'</div>'
   }
   const count=clamp(Math.round(w*c.d/total/76),1,16);
   layer.v+='<div class="clip vid" draggable="true"'+piece+'<div class="strip" data-src="'+c.asset+'">'+'<img draggable="false">'.repeat(count)+'</div><span class="vlabel">'+esc(pool[c.asset].name)+'</span><div class="handles"></div></div>';s+=c.d
 }
 for(let [id,label,icon,color] of [['t','文字','Type','#c3abf2'],['fx','运镜','Spline','#a5b9ff'],['v','画面','Film','#d7dce6'],['a','音乐','AudioLines','#68dfbf']]){
   let h=id==='a'?doc.mute:doc.hide[id];
   lanes+='<div class="lane"><div class="row"><i style="color:'+color+'">'+ico(icon)+'</i><span>'+label+'</span></div><button data-hide="'+id+'" title="切换'+label+'">'+ico(id==='a'?(h?'VolumeX':'Volume2'):(h?'EyeOff':'Eye'))+'</button><button class="'+(doc.lock[id]?'on':'')+'" data-lock="'+id+'" title="锁定'+label+'">'+ico(doc.lock[id]?'LockKeyhole':'LockKeyholeOpen')+'</button></div>';
   shape+='<div data-lane="'+id+'" class="tr '+(h?'off':'')+'">'+layer[id]+'</div>'
 }
 const audio=Tracks.audioStart(doc);
 if(bpm&&w*BEAT/total>5)for(let t=audio;t<total;t+=BEAT)if(t>0)shape+='<i class="beat '+((t-audio)%60===0?'strong':'')+'" style="left:'+pct(t)+'"></i>';
 shape+='<div class="playhead" id="ph"><b></b></div>';
 html('lanes',lanes);html('tracks',shape);$('tracks').style.width=zoom*100+'%';
 all('.strip').forEach(s=>{const src=filesFor(+s.dataset.src);for(let img of s.children)img.src=src});
 all('[data-hide]').forEach(b=>b.onclick=()=>{let n=b.dataset.hide;mutate(()=>{if(n==='a')doc.mute=!doc.mute;else doc.hide[n]=!doc.hide[n]},n)});
 all('[data-lock]').forEach(b=>b.onclick=()=>{let n=b.dataset.lock;mutate(()=>doc.lock[n]=!doc.lock[n])});
 all('.tr').forEach(e=>e.onclick=ev=>{
  if(ev.target.closest('[data-part]'))return;
  trackUI.select(null);stop();go(seekAt(ev,false));
 });
 all('.vid').forEach(el=>{
   let id=Number(el.dataset.id);
   el.ondragstart=e=>{
    if(blocked('v')||toolPanel.pending){e.preventDefault();return}
    stop();drag={id};e.dataTransfer.setData('text/plain','clip'+id);
    all('[data-owner="'+id+'"]').forEach(part=>part.classList.add('related'))
   };
   el.ondragend=()=>{drag=null;trackUI.select(trackUI.selection)};
   el.ondragover=e=>{if(drag){e.preventDefault();el.classList.add('drop')}};
   el.ondragleave=()=>el.classList.remove('drop');
   el.ondrop=e=>{
     el.classList.remove('drop');if(!drag||drag.id===id)return;e.preventDefault();
     const result=drag.asset!=null?null:Tracks.reorder(doc,drag.id,id);
     if(result?.error){drag=null;return tell(result.error)}
     mutate(()=>{
      if(result)doc=result.doc;
      else doc.clips.find(c=>c.id===id).asset=drag.asset;
      f=result?result.start:Tracks.starts(doc).map.get(id);trackUI.selection=null;keySelection=null
     },'v');drag=null
   }
 });
 for(let e of all('.ruler'))pointer(e,ev=>{trackUI.select(null);stop();go(seekAt(ev,true))},ev=>go(seekAt(ev,true)));
 trackUI.mount();
 highlight();updateTime()
}
function filesFor(i){return pool[i].src}
function seekAt(e,magnetic){
 const r=$('tracks').getBoundingClientRect(),a=(e.clientX-r.left)/r.width*span(doc),audio=Tracks.audioStart(doc),near=audio+Math.round((a-audio)/BEAT)*BEAT;
 return snap&&magnetic&&near>=audio&&Math.abs(a-near)*r.width/span(doc)<5?near:Math.floor(a)
}
function highlight(){
 all('.vid').forEach(el=>{
  const yes=+el.dataset.id===picture().c.id;
  el.classList.toggle('selected',yes);
  el.querySelector('.handles').innerHTML=yes?'<i class="grip in"></i><i class="grip out"></i>':''
 })
}
// Inspector. Each change starts from the same document used by the renderer.
const field=k=>'<div class="field">'+(k==='x'||k==='y'?k.toUpperCase():'')+'<input id="num'+k+'" type="number" step="0.1" aria-label="'+PARAMS[k][0]+'" min="'+PARAMS[k][1]+'" max="'+PARAMS[k][2]+'">'+(k==='x'||k==='y'?'':PARAMS[k][4])+'</div>';
const diamond=k=>'<button class="key" data-key="'+k+'" title="切换'+(k==='x'?'位置':PARAMS[k][0])+'关键帧">'+ico('Diamond')+'</button>';
function transformBlock(){
 let param=k=>'<div class="param"><label>'+PARAMS[k][0]+'</label><input type="range" class="fill" min="'+PARAMS[k][1]+'" max="'+PARAMS[k][2]+'" step=".1" id="sl'+k+'" aria-label="'+PARAMS[k][0]+'">'+field(k)+diamond(k)+'</div>';
 return '<div class="block"><div class="row bt"><h3>变换</h3><button id="reset" title="重设变换">'+ico('RotateCcw')+'</button></div><div class="param"><label>位置</label><div class="kv">'+field('x')+field('y')+'</div>'+diamond('x')+'</div>'+param('scale')+param('rot')+param('opacity')+'</div>'
}
function curveBlock(){
 return '<div class="block curve"><div class="row bt"><h3>关键帧曲线</h3><select id="prop" aria-label="曲线属性">'+Object.entries(PARAMS).map(([k,v])=>'<option value="'+k+'" '+(prop===k?'selected':'')+'>'+v[0]+'</option>').join('')+'</select></div><div class="graph"><svg id="graph" xmlns="http://www.w3.org/2000/svg"></svg></div><div class="row curvefoot"><div class="row"><button id="smooth" title="平滑插值">平滑</button><button id="linear" title="线性插值">线性</button></div><div class="row"><button id="pk" title="上一个关键帧">'+ico('ChevronLeft')+'</button><button id="kg" title="添加或删除当前关键帧">'+ico('Diamond')+'</button><button id="nk" title="下一个关键帧">'+ico('ChevronRight')+'</button></div></div></div>'
}
// Only show the affected parameter; keep the original values visible for review.
function deltaInfo(target,p){
 const unit=PARAMS[p.k][4],old=target.keys[p.k]||[],next=p.keys;
 const label={x:'最大横移',scale:'缩放峰值',rot:'最大转角',opacity:'起始不透明度'}[p.k];
 const metric=a=>p.k==='opacity'?(a.length?a[0][1]:100):a.length?Math.max(...a.map(q=>Math.abs(q[1]))):PARAMS[p.k][3];
 const fmt=n=>n+(unit==='px'?' px':unit);
 const t=new Set(old.concat(next).map(a=>a[0])),changed=[...t].filter(f=>old.find(q=>q[0]===f)?.[1]!==next.find(q=>q[0]===f)?.[1]).length;
 return '<div class="delta"><div class="cardline row"><span>'+label+'</span><b>'+fmt(metric(old))+' &nbsp;→&nbsp; <strong>'+fmt(metric(next))+'</strong></b></div><div class="cardline row"><span>关键帧变动</span><b>'+changed+' 处</b></div></div>'
}
function inspect(){
 toolPanel.reset();
 const c=sel(),target=proposal?motionSource(proposal.id):c,asset=assetFor(target);
 const who='<div class="row who"><img class="mini-img" src="'+filesFor(asset)+'"><b>'+esc(target.lane==='fx'?'运镜 · '+target.fx:pool[asset].name)+'</b><span class="dim">'+tc(target.d)+'</span></div>';
 let body=$('inspector');
 if(panel==='tools'){
  if(proposal)body.innerHTML=who+'<div class="block explain">预览提案中。请先到 AI 助手应用或放弃。</div>';
  else toolPanel.mount(body,who);
  return
 }
 if(panel==='agent'){
  const tips=['左右摇摆减半，缩放别动','按节拍推近到 118%','加一点旋转，结尾回正','让画面慢慢淡入'];
  body.innerHTML=who+'<div class="block proposal"><div class="bt row"><h3>'+ico('Sparkles')+(proposal?'运镜提案':'调整选中片段')+'</h3><span class="tag">本地规则演示</span></div>'+
   (proposal?'<div class="quote">'+esc(proposal.query)+'</div><p>'+proposal.note+'</p>'+deltaInfo(target,proposal)+'<div class="row review"><button id="ab" class="subbtn">'+ico('Columns2')+'分屏</button><button id="before" class="subbtn">'+ico('Play')+'原版</button><button id="listen" class="subbtn">'+ico('Play')+'提案</button></div><div class="row" style="margin-top:16px"><button class="accent" id="accept">应用提案</button><button id="reject">放弃</button></div>':'<p>点选一种指令，先试听，再决定是否修改关键帧。演示只识别下列几类指令，不会向模型发送文件。</p>')+
   '</div><div class="block proposal"><div class="bt row"><h3>试试这些指令</h3></div>'+tips.map(t=>'<button class="suggest">'+ico('ArrowUp')+t+'</button>').join('')+'</div>';
  all('.suggest').forEach(el=>el.onclick=()=>propose(el.textContent));
  if(proposal){
   click('ab',()=>{stop();if(sel().id!==target.id)selectClip(target.id);chooseMode(mode==='compare'?'edit':'compare');dock('main')});
   function audition(after){
    stop();selectClip(target.id);mode='edit';raw=false;draft=after;
    buttons();dock('main');timeline();paint();play(true)
   }
   click('before',()=>audition(false));click('listen',()=>audition(true));
   click('accept',()=>decide(true));click('reject',()=>decide(false));buttons()
  }
  return
 }
 body.innerHTML=who+(mode==='motion'?curveBlock()+transformBlock():transformBlock()+curveBlock())+(proposal?'<div class="block explain">预览提案中。请先到 AI 助手应用或放弃。</div>':'');
 $('prop').onchange=e=>{prop=e.target.value;point=null;graph();syncParams();timeline()};
 click('reset',()=>mutate(()=>{sel().keys={};sel().fx='';sel().ease='smooth'},'fx'));
 for(let k of Object.keys(PARAMS)){
  let sl=$('sl'+k),num=$('num'+k);
  num.onfocus=()=>stop();
  num.onchange=()=>{
   if(num.value===''||cannotAdd('fx')){num.blur();return syncParams()}
   if(!mutate(()=>{writeParam(k,+num.value)},'fx')){num.blur();syncParams()}
  };
  num.onkeydown=e=>{if(e.key==='Enter')num.blur()};
  if(sl){
   let pending=false;
   sl.oninput=()=>{if(!pending){if(blocked('fx')||cannotAdd('fx'))return syncParams();stop();checkpoint();keySelection=null;pending=true}
    writeParam(k,+sl.value);syncParams();paint();graph()};
   sl.onchange=()=>{pending=false;timeline()}
  }
 }
 all('[data-key]').forEach(el=>el.onclick=()=>key(el.dataset.key,el.dataset.key==='x'));
 ['linear','smooth'].forEach(k=>{on($(k),live(c).ease===k);click(k,()=>mutate(()=>sel().ease=k,'fx'))});
 click('kg',()=>key(prop));click('pk',()=>jump(-1));click('nk',()=>jump(1));
 const gr=$('graph');
 pointer(gr,e=>{
  if(blocked('fx'))return false;stop();
  let idx=e.target.dataset.p;
  if(idx==null){const r=gr.getBoundingClientRect();go(current().start+clamp(Math.round((e.clientX-r.left-13)/(r.width-26)*(c.d-1)),0,c.d-1));return false}
  checkpoint();keySelection=null;point={i:+idx,...gr.bounds};return true
 },ev=>{
  if(!point)return;
  const {i,lo,hi}=point,r=gr.getBoundingClientRect(),a=c.keys[prop],v=hi-(ev.clientY-r.top-13)/(r.height-26)*(hi-lo);
  const frame=clamp(Math.round((ev.clientX-r.left-13)/(r.width-26)*(c.d-1)),i?a[i-1][0]+1:0,i===a.length-1?c.d-1:a[i+1][0]-1);
  a[i]=[frame,clamp(Math.round(v*10)/10,PARAMS[prop][1],PARAMS[prop][2])];
  go(current().start+frame);graph()
 },()=>{point=null;graph();timeline()});
 syncParams();graph()
}
function writeParam(k,v){
 let {c,local}=current();prop=k;$('prop').value=prop;
 
 put(c,k,local,v);if(!c.fx)c.fx='自定变换'
}
function key(k,both=false){
 if(cannotAdd('fx'))return;
 mutate(()=>{
  let {c,local}=current();const remove=(c.keys[k]||[]).some(p=>p[0]===local);
  for(let name of both?['x','y']:[k]){
   if(remove){c.keys[name]=(c.keys[name]||[]).filter(p=>p[0]!==local);if(!c.keys[name].length)delete c.keys[name]}
   else put(c,name,local,at(c,name,local))
  }
  prop=k;c.fx=Object.keys(c.keys).length?c.fx||'自定变换':''
 },'fx')
}
function jump(dir){
 stop();const {c,start,local}=current();let a=(live(c).keys[prop]||[]).map(p=>p[0]),t=dir>0?a.find(v=>v>local):a.reverse().find(v=>v<local);
 if(t!=null)go(start+t)
}
function syncParams(){
 if(!$('prop'))return;
 const {c,local}=current(),view=live(c);
 for(let k of Object.keys(PARAMS)){
  let v=+at(view,k,local).toFixed(1),num=$('num'+k),sl=$('sl'+k);
  if(num!==document.activeElement)num.value=v;
  if(sl){sl.value=v;rangePaint(sl)}
 }
 all('[data-key]').forEach(el=>el.classList.toggle('has',(view.keys[el.dataset.key]||[]).some(p=>p[0]===local)));
 on($('kg'),(view.keys[prop]||[]).some(p=>p[0]===local));cursorLine()
}
function cursorLine(){if($('gc')){let {c,local}=current(),x=13+local/(c.d-1)*($('graph').clientWidth-26);$('gc').setAttribute('x1',x);$('gc').setAttribute('x2',x)}}
function curvePath(c,k,x,y,width){
 let from=x(0),height=y(at(c,k,0)),path='M0 '+height;
 for(const [t,v] of c.keys[k]||[]){
  const to=x(t),next=y(v),step=(to-from)/3;
  path+=' L'+from+' '+height+(c.ease==='linear'?' L'+to+' '+next:' C'+(from+step)+' '+height+' '+(to-step)+' '+next+' '+to+' '+next);
  from=to;height=next
 }
 return path+' L'+width+' '+height
}
function graph(){
 const el=$('graph');if(!el)return;
 const c=live(sel()),w=el.clientWidth,h=el.clientHeight;if(w<30)return;
 let a=c.keys[prop]||[],values=a.map(p=>p[1]).concat([PARAMS[prop][3]]),low=Math.min(...values),high=Math.max(...values),b=Math.max((high-low)*.1,prop==='rot'?2:4);
 let lo=point?point.lo:low-b,hi=point?point.hi:high+b;el.bounds={lo,hi};
 const x=t=>13+t/(c.d-1)*(w-26),y=v=>h-13-(v-lo)/(hi-lo)*(h-26);
 let grid='',path=curvePath(c,prop,x,y,w);
 for(let n=1;n<6;n++)grid+='<path d="M'+w*n/6+' 0V'+h+' M0 '+h*n/6+'H'+w+'" stroke="#262933" stroke-width="1"/>';
 let points='';a.forEach(([t,v],i)=>{
   let p=x(t),q=y(v);
   points+='<circle data-p="'+i+'" cx="'+p+'" cy="'+q+'" r="4" fill="#16191c" stroke="#73f5cf" stroke-width="2"><title>'+t+'f · '+v+PARAMS[prop][4]+'</title></circle>'
 });
 el.innerHTML='<defs><linearGradient id="area" x2="0%" y2="100%"><stop offset="0%" stop-color="#55e5bb" stop-opacity=".23"/><stop offset="100%" stop-color="#55e5bb" stop-opacity="0"/></linearGradient></defs>'+grid+'<path d="'+path+' V'+h+'H0Z" fill="url(#area)"/><path d="'+path+'" stroke="#6ef3cb" fill="none" stroke-width="2"/><line id="gc" y1="0" y2="'+h+'" stroke="#ff826f" stroke-width="1" stroke-dasharray="3 3"/>'+points;
 cursorLine()
}
function propose(q){
 if(!proposal && cannotAdd('fx'))return;
 const id=proposal?proposal.id:sel().id;
 if(doc.lock.fx||doc.hide.fx){tell('请先解锁并显示运镜轨');return}
 stop();if(sel().id!==id)selectClip(id);let next=suggest(sel(),q);
 if(!next){panel='agent';buttons();inspect();dock('agent');tell('原型仅支持摇摆、缩放、旋转和淡入');return}
 proposal=next;draft=true;raw=false;mode='compare';prop=next.k;panel='agent';$('ask').value='';
 render();dock('main');tell('本地提案已生成 · 拖动分界线对比，在 AI 助手中确认')
}
function decide(apply){
 if(!proposal)return;
 stop();const ref=proposal;proposal=null;draft=true;if(sel().id!==ref.id)selectClip(ref.id);
 if(apply){checkpoint();keySelection=null;Object.assign(sel(),patched(sel(),ref))}
 mode='edit';prop=ref.k;panel='controls';raw=false;render();dock('main');tell(apply?'已应用，可撤销':'已放弃，保留上次编辑')
}
function render(){buttons();library();fit();inspect();timeline();paint()}
function changeZoom(v){zoom=clamp(v,1,4);$('zoom').value=zoom*100;rangePaint($('zoom'));timeline()}
function markFrame(){
 mutate(()=>{const mark=Tracks.active(doc,'m',f);if(mark)doc.marks.splice(mark.id,1);else doc.marks.push(f);trackUI.selection=null},'a')
}
function split(){
 if(doc.clips.length>=120)return tell('已达到 120 个片段的上限');
 const {c,local}=picture();if(local<3||c.d-local<3)return tell('切点两边各需保留至少 3 帧');
 mutate(()=>{cutClip(doc,f,Tracks.nextId(doc));trackUI.selection=null},'v','t','fx')
}
function remove(){
 if(trackUI.selection)return trackUI.removeSelected();
 const {c,start}=picture(),result=Tracks.removeVideo(doc,c.id);
 if(result.error)return tell(result.error);
 mutate(()=>{doc=result.doc;f=start;keySelection=null},'v','a')
}
function dialog(title,body){
 toolPanel.cancel();
 stop();toggle('shade',true);html('dialog','<div class="row"><h2 id="dlgTitle">'+title+'</h2><button id="close" title="关闭">'+ico('X')+'</button></div>'+body);click('close',closeDlg)
}
function closeDlg(){toggle('shade',false)}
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
 stack=[];future=[];f=clamp(frame,0,span(doc)-1);proposal=null;point=null;mode='edit';zoom=1;$('zoom').value=100;
 prop='scale';tab='media';panel='controls';raw=false;$('filter').value='';closeDlg();render();dock('main')
}
function entry(id,n,text){return '<button class="entry" id="'+id+'">'+ico(n)+text+'</button>'}
function help(){
 dialog('键盘与操作','<p>示例使用照片和练习音轨，AI 由本地规则模拟。关闭前请保存工程。</p>'+
 '<p>横拖文字、运镜、音乐或标记可以单独移动。拖到画面片段上可对齐片头并绑定。按住 Shift 拖动保留绑定，按住 Alt 暂停吸附。选中后用上方菜单改绑或解绑，左右按钮逐帧微调。</p>'+
 '<p>在「工具」中选择工具。拖动刻度框选，起止帧从 0 开始，包含两端。移动选区时松手应用。调滑杆只会预览，点「应用」写入关键帧，Esc 取消。工具旁的键盘可改键，导入按钮可添加工具或预设。</p>'+
 [['播放 / 暂停','Space'],['前后逐帧','← / →'],['分割 / 删除画面','S / Delete'],['添加当前属性关键帧','K'],['循环选段 / 静音','L / M'],['吸附 / 节拍线 / 标记','N / B / D'],['原片 / 专注预览','O / F'],['撤销 / 重做','Ctrl Z / Ctrl Shift Z'],['导出工程','Ctrl S']].map(v=>'<p class="row">'+v[0]+'<kbd>'+v[1]+'</kbd></p>').join('')+'<p>拖动曲线上的点调整时机与数值。拖素材到画面替换图片，拖动时间轴上的片段可以重排。</p>')
}
click('projectMenu',()=>{
 dialog('夏夜漫游','<p>1920 × 1080 · 30 fps · 本地工程<br>打开或重置会替换当前工程，请先保存修改。</p>'+entry('saveJson','Save','保存工程副本')+entry('openJson','FolderOpen','打开工程文件')+entry('restore','RotateCcw','恢复示例工程'));
 click('saveJson',exportDoc);click('openJson',()=>$('load').click());click('restore',()=>{newDoc(seed(),[],270);set('saveState','演示工程')})
});
click('export',()=>{
 if(toolPanel.pending)return tell('请先应用工具或按 Esc 取消预览');
 dialog('导出','<p>原型可以保存工程或当前预览帧。视频编码待接入。工程中会包含新导入的图片，请留意隐私。</p>'+entry('saveJson','FileJson','工程文件 · JSON')+entry('png','Image','当前预览帧 · PNG  1280 × 720'));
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
$('shade').onclick=e=>{if(e.target===$('shade'))closeDlg()};
all('#assetTabs button').forEach(el=>el.onclick=()=>{tab=el.dataset.tab;$('filter').value='';library();$('library').scrollTop=0});
all('#insTabs button').forEach(el=>el.onclick=()=>{
 if(panel==='tools'&&el.dataset.panel===panel)return;
 panel=el.dataset.panel;
 if(panel==='tools'){stop();raw=false;paint()}
 $('inspector').scrollTop=0;buttons();inspect()
});
all('#modes button').forEach(el=>el.onclick=()=>chooseMode(el.dataset.mode));
all('#mob button').forEach(el=>el.onclick=()=>dock(el.dataset.dock));
click('list',()=>{let lib=$('library');lib.dataset.view=lib.dataset.view==='list'?'grid':'list';icon('list',lib.dataset.view==='list'?'LayoutGrid':'List');library()});
click('search',()=>{let input=$('filter');input.hidden=!input.hidden;if(input.hidden){input.value='';library()}else input.focus()});
$('filter').oninput=library;
click('plus',()=>$('files').click());click('help',help);
click('undo',()=>historyStep(true));click('redo',()=>historyStep(false));
click('cursor',()=>{chooseMode('edit');dock('main')});click('split',split);click('cutDelete',remove);
click('snap',()=>{snap=!snap;buttons();tell(snap?'吸附到邻近节拍':'已关闭吸附')});
click('markers',()=>{bpm=!bpm;buttons();timeline()});click('mark',markFrame);
click('original',()=>{raw=!raw;buttons();paint()});click('safe',()=>{toggle('guides',$('guides').hidden);on($('safe'),!$('guides').hidden)});
click('expand',()=>{main.classList.toggle('focus');icon('expand',main.classList.contains('focus')?'Minimize2':'Maximize2');fit()});
click('play',()=>play(false));click('next',()=>{stop();go(f+1)});click('back',()=>{stop();go(f-1)});
click('addKey',()=>key(prop));
click('loop',()=>{stop();loop=!loop;buttons();tell(loop?'循环选段 · 按空格播放':'循环已关闭')});
click('mute',()=>{if(!blocked('a')){checkpoint();doc.mute=!doc.mute;buttons();timeline()}});
$('gain').oninput=e=>{rangePaint(e.target);Music.level(volume())};
$('zoom').oninput=e=>changeZoom(+e.target.value/100);
click('smaller',()=>changeZoom(zoom-.3));click('bigger',()=>changeZoom(zoom+.3));click('fit',()=>changeZoom(1));
$('prompt').onsubmit=e=>{e.preventDefault();const q=$('ask').value.trim();$('ask').blur();
 if(main.classList.contains('focus'))$('expand').click();
 if(!q){panel='agent';buttons();inspect();dock('agent')}else propose(q)
};
document.onkeydown=e=>{
 if(trackUI.dragging){e.preventDefault();if(e.key==='Escape')trackUI.cancel();return}
 if(toolPanel.dragging){
  e.preventDefault();
  if(e.key==='Escape')toolPanel.cancel();
  return
 }
 if(e.key==='Escape'){
  if(!$('shade').hidden){closeDlg();return}
  if(toolPanel.pending){toolPanel.discard();return}
  if(trackUI.selection){trackUI.select(null);return}
  if(main.classList.contains('focus'))$('expand').click();dock('main');return
 }
 if(!$('shade').hidden||e.isComposing)return;
 if(e.target.matches('input:not([type="checkbox"]),select,textarea') && !e.target.matches('.move-tool input[type=range],#presetList'))return;
 if(panel==='tools'&&toolPanel.keydown(e))return;
 if(e.target.matches('#presetList') && !e.ctrlKey && !e.metaKey)return;
 if(e.target.matches('.move-tool input[type=range]') && e.key.startsWith('Arrow'))return;
 if(e.target.matches('input[type="checkbox"]')&&e.key===' ')return;
 if(e.ctrlKey||e.metaKey){
  const k=e.key.toLowerCase();if(k==='z'){e.preventDefault();historyStep(!e.shiftKey)}if(k==='s'){e.preventDefault();exportDoc()}return
 }
 const id=editorKeys[e.key.toLowerCase()];
 if(id){e.preventDefault();$(id).click()}
};
window.onresize=()=>{trackUI.cancel();toolPanel.cancel();fit();timeline();graph()};
window.addEventListener('blur',trackUI.cancel);
window.addEventListener('blur',toolPanel.cancel);
document.addEventListener('visibilitychange',()=>{if(document.hidden){toolPanel.cancel();stop()}});
render();
