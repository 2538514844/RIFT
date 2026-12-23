/* RIFT interaction model 0.1 · integer frames, [start, end). No IO here. */
const LayerModel=typeof module!=='undefined'?require('./layers.js'):Layers;
const RhythmModel=typeof module!=='undefined'?require('./rhythm.js'):Rhythm;
const CurveModel=typeof module!=='undefined'?require('./curves.js'):Curves;
const SourceTime=typeof module!=='undefined'?require('./time-map.js'):TimeMap;
const AnchorModel=typeof module!=='undefined'?require('./anchor.js'):Anchor25;
const FPS=30, BEAT=15;
const Tracks=typeof module!=='undefined'?require('./tracks.js'):TrackModel;
const PARAMS={
 scale:['缩放',65,170,100,'%'], x:['水平位置',-400,400,0,'px'],y:['垂直位置',-300,300,0,'px'],
 rot:['旋转',-45,45,0,'°'], opacity:['不透明度',0,100,100,'%']
};
const FX=['节拍推近','横向摇摆','呼吸缩放','轻微旋转','渐显','静止'];
const files=['01','02','03','04','05','06','07','08'].map(i=>'media/'+i+'.webp');
const names=['远处的楼','橙色单车','高架桥下','河岸芦苇','蓝调跑道','路灯下','田野烟花','街角'];
const copy=o=>JSON.parse(JSON.stringify(o)),clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
const pad=n=>('0'+n).slice(-2), tc=f=>[Math.floor(f/108000),Math.floor(f/1800)%60,Math.floor(f/30)%60,f%30].map(pad).join(':');
function span(doc){return doc.clips.reduce((s,c)=>s+c.d,0)}
function locate(doc,f){
 let start=0;for (let c of doc.clips){if(f<start+c.d)return {c,start,local:f-start};start+=c.d}
 const c=doc.clips[doc.clips.length-1];return {c,start:start-c.d,local:c.d-1}
}
function at(c,k,f){
 const [,lo,hi,initial]=PARAMS[k];
 return CurveModel.sample(c.keys[k],f,c.ease,initial,lo,hi)
}
function sliceKeys(c,start,d){
 const keys={};
 for(const [k,points] of Object.entries(c.keys)){
  const [,lo,hi,initial]=PARAMS[k];
  if(points.length)keys[k]=CurveModel.slice(points,start,d,c.ease,initial,lo,hi)
 }
 return keys
}
function extendedKeys(keys){return Object.values(keys).some(a=>a.some(p=>p.length>2))}
function put(c,k,f,v){
 const points=c.keys[k]||[],op=PARAMS[k];
 const point=points.find(p=>p[0]===f);
 c.keys[k]=points.filter(p=>p[0]!==f).concat([[f,clamp(Math.round(v*10)/10,op[1],op[2]),...(point?.slice(2)||[])]]).sort((a,b)=>a[0]-b[0])
}
function seq(c,k,values){
 c.keys[k]=[];values.forEach((v,i)=>put(c,k,Math.round(i*(c.d-1)/(values.length-1)),v))
}
function effect(c,id){
 if(id===0)seq(c,'scale',[100,119,106,114,100]);
 if(id===1){seq(c,'x',[0,-55,48,-24,0]);seq(c,'scale',[108,117,110,115,108])}
 if(id===2)seq(c,'scale',[100,109,100]);
 if(id===3)seq(c,'rot',[0,4,-4,2,0]);
 if(id===4)seq(c,'opacity',[0,100,100,100]);
 if(id===5)c.keys={};
 c.fx=id===5?'':FX[id];return c
}
function seed(){
 let order=[6,3,4,5,2,1,7,0],ds=[90,60,75,120,60,105,75,135];
 const clips=order.map((asset,i)=>({id:i+1,asset,d:ds[i],keys:{},ease:'smooth',fx:'',title:i===0?'夏夜漫游':i===7?'再骑一圈':''}));
 effect(clips[0],2);effect(clips[3],1);effect(clips[5],0);effect(clips[7],2);
 clips[3].keys.scale=[[0,104],[27,121],[59,108],[89,117],[119,104]];
 return {schema:'rift-ui/0.1',fps:FPS,clips,marks:[90,150,225,285,345,405,510,585],mute:false,hide:{},lock:{}}
}
function cutClip(doc,f,id){
 const {c,local}=locate(doc,f);if(local<3||c.d-local<3)return false;
 if(doc.lock.v||doc.clips.length>=120||Tracks.splitIssue(doc,c,local))return false;
 if(!LayerModel.split(doc,c.id,id,f,Tracks.starts(doc).map))return false;
 let r=LayerModel.scene.shift(copy(c),local);
 r=LayerModel.masks.offset(r,local,r.mask?.follow===c.id);
 if(r.mask?.follow===c.id)r.mask.follow=id;
 r.id=id;r.d-=local;
 if(c.sourceIn!==undefined)Object.assign(r,SourceTime.offset(c,local,r.d));
 r.keys=sliceKeys(c,local,r.d);
 c.keys=sliceKeys(c,0,local);
 if(extendedKeys(r.keys)||extendedKeys(c.keys))doc.schema=LayerModel.version;
 Tracks.splitLinks(doc,c.id,r.id,local);
 if(c.time)c.time=SourceTime.trim(c,0,local);
 if(doc.flashes)doc.flashes=doc.flashes.map(e=>e.clipId===id&&e.mask?.follow===c.id?{...e,mask:{...e.mask,follow:id}}:e);
 c.d=local;doc.clips.splice(doc.clips.indexOf(c)+1,0,r);return r
}
// Demonstration adapter. A production adapter returns a constrained patch only.
function suggest(c,query){
 const next=copy(c);let k='scale',note='',change=1;
 if(/摇|平移|晃|左右/.test(query)){
   k='x';const existing=c.keys.x||[];
   change=/减半|一半|50%/.test(query)? .5 :/轻|收|弱|少|小/.test(query)? .7 :/大|强|猛/.test(query)?1.4:1;
   if(existing.length>1&&change!==1)next.keys.x=existing.map(([t,v,...info])=>[t,clamp(Math.round(v*change*10)/10,-400,400),...info]);
   else seq(next,k,[0,-60*change,46*change,-22*change,0]);
   note='只调整水平位移，保留缩放、旋转和切点。'
 }else if(/推|缩放|拉近|放大|呼吸/.test(query)){
   const a=query.match(/(\d{2,3})\s*[%％]/);
   const max=a?clamp(+a[1],101,170):/轻|弱|小|呼吸/.test(query)?108:121;
   next.keys.scale=[];let pts=[0];for(let t=BEAT;t<c.d-1&&pts.length<30;t+=BEAT)pts.push(t);
   pts.push(c.d-1);if(pts.length===2)pts.splice(1,0,Math.floor(c.d/2));
   pts.forEach((t,i)=>put(next,k,t,i%2&&i<pts.length-1?max:100));
   note='以片段起点为第一拍，每 15 帧交替推近和回落。峰值 '+max+'%。'
 }else if(/旋转|倾斜/.test(query)){k='rot';seq(next,k,[0,-3,2,-1,0]);note='轻微左右旋转，首尾回正。'}
 else if(/透明|淡入|渐显/.test(query)){k='opacity';seq(next,k,[0,100,100,100]);note='前 1/3 段逐渐显现。'}
 else return null;
 return {id:c.id,query,k,keys:next.keys[k],note}
}
function patched(c,p){return !p||p.id!==c.id?c:{...c,fx:'AI · '+PARAMS[p.k][0],keys:{...c.keys,[p.k]:p.keys}}}
function validCurve(k,pts,d){
 if(!Object.hasOwn(PARAMS,k)||!Array.isArray(pts)||pts.length>5000)return false;
 return pts.every((p,i)=>Array.isArray(p)&&CurveModel.valid(p,PARAMS[k][2]-PARAMS[k][1])&&Number.isInteger(p[0])&&p[0]>=0&&p[0]<d&&
  (!i||p[0]>pts[i-1][0])&&Number.isFinite(p[1])&&p[1]>=PARAMS[k][1]&&p[1]<=PARAMS[k][2])
}
// Validate JSON before building a project. Unknown media and invalid key orders are rejected.
function validate(doc,assets){
 const isRecord=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
 const flags=o=>isRecord(o)&&Object.entries(o).every(([n,v])=>(['v','fx','a'].includes(n)||
  n==='rhythm'&&doc.schema===LayerModel.version||Tracks.lanes.exists(doc,n))&&typeof v==='boolean');
 if(!isRecord(doc)||!Tracks.lanes.valid(doc,LayerModel.supports(doc,3))||typeof doc.mute!=='boolean'||!flags(doc.lock)||!flags(doc.hide))return false;
 if(!['rift-ui/0.1','rift-ui/0.3.1'].includes(doc.schema)&&!LayerModel.modern(doc)||doc.fps!==FPS||!Array.isArray(doc.clips)||!doc.clips.length||doc.clips.length>120||!Array.isArray(doc.marks)||!doc.lock||!doc.hide||!Array.isArray(assets)||assets.length>24)return false;
 const modern=LayerModel.modern(doc);
 if(doc.master!==undefined&&(!modern||!Number.isInteger(doc.master)||doc.master<0||doc.master>100))return false;
 if(doc.tempo!==undefined&&(!modern||!Number.isInteger(doc.tempo?.bpm)||doc.tempo.bpm<30||doc.tempo.bpm>300||!Number.isInteger(doc.tempo.start)||doc.tempo.start<0||doc.tempo.start>=18000))return false;
 if(doc.practice!==undefined&&(!modern||typeof doc.practice!=='boolean'))return false;
 for(const a of assets){
  if(!isRecord(a)||typeof a.name!=='string'||a.name.length>512)return false;
  if((a.fps!==undefined||a.nativeFrames!==undefined)&&
    (a.kind!=='video'||![30,60].includes(a.fps)||!Number.isInteger(a.nativeFrames)||Math.ceil(a.nativeFrames*30/a.fps)!==a.frames))return false;
  if(a.kind!==undefined){
   if(!modern||!['video','audio'].includes(a.kind)||!Number.isInteger(a.frames)||a.frames<(a.kind==='video'?3:1)||a.frames>18000||
     !Number.isSafeInteger(a.bytes)||a.bytes<1||a.bytes>1024**3||typeof a.type!=='string'||a.type.length>256)return false;
  }else if(typeof a.src!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.src))return false;
 }
 if(!LayerModel.scene.validStack(doc)||!LayerModel.validate(doc,assets))return false;
 function validMedia(c){
  if(c.inheritMotion!==undefined&&(!LayerModel.supports(doc,4)||!Tracks.isOverlay(c.lane)||!c.pose||typeof c.inheritMotion!=='boolean'))return false;
  if(!LayerModel.validPlacement(doc,c))return false;
  if(c.adjustment)return true;
  if(!Number.isInteger(c.asset)||c.asset<0||c.asset>=8+assets.length)return false;
  const source=assets[c.asset-8];
  if(c.mask?.track){
   const t=c.mask.track;
   if(!Array.isArray(t.samples))return false;
   if(source?.kind==='video'){
    if(!(t.samples.at(-1)?.[0]<SourceTime.count(source)))return false
   }else if(!source?.src||t.v!==3||!t.refine||t.samples.length!==1||t.samples[0]?.[0]!==0)return false
  }
  if(c.gain!==undefined&&(!modern||!Number.isInteger(c.gain)||c.gain<0||c.gain>200))return false;
  if(Tracks.isAudio(c.lane)?!source?.kind:source?.kind==='audio')return false;
  if(c.time!==undefined)return LayerModel.supports(doc,4)&&SourceTime.valid(c,source,Tracks.isOverlay(c.lane));
  if(source?.kind)return Number.isInteger(c.sourceIn)&&c.sourceIn>=0&&c.sourceIn+c.d<=source.frames;
  return c.sourceIn===undefined
 }
 let ids=new Set;
 for(let c of doc.clips){
  if(!isRecord(c)||c.lane!==undefined||c.id>1e9||!Number.isSafeInteger(c.id)||c.id<=0||ids.has(c.id)||!Number.isInteger(c.d)||c.d<3||c.d>18000||!Number.isInteger(c.asset)||c.asset<0||c.asset>=8+assets.length||typeof c.title!=='string'||typeof c.fx!=='string')return false;
  if(!validMedia(c))return false;
  ids.add(c.id);
  if(!validCurves(c))return false;
 }
 function validCurves(c){
  if(!isRecord(c.keys)||!['linear','smooth'].includes(c.ease))return false;
  return (LayerModel.supports(doc,4)||!Object.values(c.keys).some(a=>Array.isArray(a)&&a.some(p=>p?.length>2)))&&Object.entries(c.keys).every(([k,pts])=>validCurve(k,pts,c.d));
 }
 const total=span(doc);
 if(total>18000||!RhythmModel.valid(doc,total)||doc.marks.length>=20000||!Tracks.validate(doc,ids,validCurves,validMedia))return false;
 return [...doc.clips,...(doc.parts||[])].every(c=>c.anchor25===undefined||
  LayerModel.supports(doc,4)&&!c.adjustment&&(Tracks.isOverlay(c.lane)||c.title&&(!c.lane||Tracks.isTitle(c.lane)))&&
  c.typography?.layout!=='orbit'&&AnchorModel.valid(c.anchor25,assets[c.anchor25?.asset-8]))
}
if(typeof module!=='undefined')module.exports={seed,at,sliceKeys,extendedKeys,put,cutClip,suggest,patched,locate,span,validate,validCurve,tc,PARAMS}
