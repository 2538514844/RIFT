// Stable source and marker IDs keep effects independent of array order.
const Layers=(()=>{
 const lanes=typeof module!=='undefined'?require('./lanes.js'):LaneModel;
 const geometry=typeof module!=='undefined'?require('./geometry.js'):Geometry;
 const scene=typeof module!=='undefined'?require('./scene-fx.js'):SceneFX;
 const masks=typeof module!=='undefined'?require('./mask.js'):MaskModel;
 const versions=['rift-ui/0.5','rift-ui/0.5.8','rift-ui/0.5.9','rift-ui/0.5.10','rift-ui/0.6-edit'];
 const version=versions.at(-1),supports=(doc,n)=>versions.indexOf(doc.schema)>=n;
 const modern=doc=>supports(doc,0);
 const mediaSchema=doc=>modern(doc)?doc.schema:'rift-ui/0.5';
 const fields=geometry.pipLimits;
 const box=c=>geometry.pose(c,'ov');
 const id=n=>Number.isSafeInteger(n)&&n>0&&n<=1e9;
 const maxDuration=300;
 const validColor=s=>typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s);
 function validBox(c){
  return c.box===undefined||lanes.isOverlay(c.lane)&&geometry.valid(c.box,'ov')
 }
 function validPlacement(doc,c){
  if(!scene.validSource(c,doc))return false;
  if(!supports(doc,4)&&[c.pose,c.titlePose,c.box].some(p=>p&&(p.anchorX!==undefined||p.anchorY!==undefined)))return false;
  if(c.pose!==undefined&&(!supports(doc,1)||c.lane&&(!supports(doc,3)||!lanes.isOverlay(c.lane)||c.box!==undefined)||!geometry.valid(c.pose,'v')))return false;
  if(c.titlePose!==undefined&&(!supports(doc,1)||!c.title||(c.lane&&!lanes.isTitle(c.lane))||!geometry.valid(c.titlePose,'t')))return false;
  if(c.box!==undefined&&(!validBox(c)||!supports(doc,1)&&
    Object.keys(c.box).some(k=>!Object.hasOwn(geometry.pip,k)||!Number.isInteger(c.box[k]))))return false;
  return true
 }
 function markerId(doc){
  const used=new Set(doc.marks.map(m=>m?.uid));
  let n=1;
  while(used.has(n))n++;
  return n
 }
 function register(doc,asset){
  const masks=doc.masks||[];
  if(masks.some(m=>m.asset===asset))return {error:'这张图片已在蒙版列表中'};
  let n=1;
  while(masks.some(m=>m.id===n))n++;
  const used=new Set(doc.marks.map(m=>m?.uid));
  let k=1;
  const marks=doc.marks.map(m=>{
   if(m?.uid)return m;
   while(used.has(k))k++;
   return {...(typeof m==='number'?{bind:null,start:m}:m),uid:k++}
  });
  return {doc:{...doc,schema:mediaSchema(doc),masks:[...masks,{id:n,asset}],marks}}
 }
 function resolve(doc,starts){
  if(!doc.flashes?.length)return [];
  const times=new Map(doc.marks.map(m=>[m.uid,m.bind===null?m.start:starts.get(m.bind)+m.start]));
  return doc.flashes.map(effect=>({...effect,start:times.get(effect.markId)}))
 }
 function conflict(doc,starts){
  if(!doc.flashes?.length)return;
  const groups=resolve(doc,starts).sort((a,b)=>a.start-b.start);
  let end=-1;
  for(const p of groups){
   const clip=doc.clips.find(c=>c.id===p.clipId),offset=p.start-starts.get(p.clipId);
   if(!clip||!Number.isInteger(offset)||offset<0||offset+p.d>clip.d)return '闪色将超出目标片段，请移动标记或缩短闪色';
   if(!doc.masks?.some(m=>m.id===p.maskId))return '找不到对应的灰度蒙版';
   if(p.start<end)return '闪色会与已有闪色重叠';
   end=p.start+p.d
  }
 }
 function validate(doc,assets){
  if(doc.masks===undefined&&doc.flashes===undefined)return true;
  if(!modern(doc)||!Array.isArray(doc.masks)||doc.masks.length>24)return false;
  const ids=new Set(),sources=new Set();
  for(const m of doc.masks){
   if(!id(m?.id)||ids.has(m.id)||!Number.isInteger(m.asset)||sources.has(m.asset)||
    !assets[m.asset-8]||assets[m.asset-8].kind!==undefined)return false;
   ids.add(m.id);sources.add(m.asset)
  }
  if(doc.flashes===undefined)return true;
  return Array.isArray(doc.flashes)&&doc.flashes.length<=480&&
   doc.flashes.every(e=>id(e?.clipId)&&id(e.markId)&&ids.has(e.maskId)&&validColor(e.color)&&Number.isInteger(e.d)&&e.d>=1&&e.d<=maxDuration)
 }
 function preview(doc,refs,d,color,starts){
  if(doc.lock.v||doc.lock.fx)return {error:'请解锁画面和运镜轨'};
  const {clipId,markId,maskId}=refs||{};
  if(!doc.clips.some(c=>c.id===clipId))return {error:'请选择目标画面'};
  if(!id(markId)||!doc.marks.some(m=>m.uid===markId))return {error:'请先按 D 标记一帧'};
  if(!id(maskId)||!doc.masks?.some(m=>m.id===maskId))return {error:'请先选择灰度蒙版'};
  if(!validColor(color)||!Number.isInteger(d)||d<1||d>maxDuration)return {error:'请检查闪色参数'};
  const effect={clipId,markId,maskId,d,color};
  const old=doc.flashes?.find(e=>e.markId===markId);
  if(old?.mask)effect.mask=old.maskId===maskId?old.mask:{...old.mask,maskId};
  const flashes=(doc.flashes||[]).filter(e=>e.markId!==markId).concat(effect);
  if(flashes.length>480)return {error:'已达到 480 组闪色上限'};
  const next={...doc,flashes},error=conflict(next,starts);
  if(error)return {error};
  const start=resolve(next,starts).at(-1).start;
  return {doc:next,effect,start,count:d,changed:!old||Object.keys(effect).some(k=>old[k]!==effect[k])}
 }
 function removeMark(doc,index){
  const uid=doc.marks[index]?.uid;
  if(uid&&doc.flashes)doc.flashes=doc.flashes.filter(p=>p.markId!==uid);
  doc.marks.splice(index,1)
 }
 function split(doc,left,right,frame,starts){
  if(!doc.flashes?.length)return true;
  const effects=resolve(doc,starts);
  if(effects.some(e=>e.clipId===left&&e.start<frame&&e.start+e.d>frame))return false;
  doc.flashes=doc.flashes.map((e,i)=>e.clipId===left&&effects[i].start>=frame?{...e,clipId:right}:e);
  return true
 }
 return {scene,version,maxDuration,supports,masks,modern,mediaSchema,validPlacement,fields,box,validBox,validColor,markerId,register,resolve,conflict,validate,preview,removeMark,split}
})();
if(typeof module!=='undefined')module.exports=Layers;
