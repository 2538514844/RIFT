// One instance per clip or flash. Reusable image IDs point to the read-only mask library.
// Position and size are percentages of the reference rectangle, centred at (0, 0).
const MaskModel=(()=>{
 const G=typeof module!=='undefined'?require('./geometry.js'):Geometry;
 const tracking=typeof module!=='undefined'?require('./mask-track.js'):MaskTrack;
 const contours=typeof module!=='undefined'?require('./video-matte.js'):VideoMatte;
 const limits={x:[-300,300],y:[-300,300],w:[1,400],h:[1,400],rot:[-180,180],feather:[0,200],expand:[-160,160]};
 const shapes=['rect','ellipse','image','polygon'];
 const fields=['x','y','w','h','rot','feather','expand','points','strokes','region'];
 const scalar=fields.slice(0,7);
 const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(v=>finite(v,-8,9));
 const shape=m=>Object.fromEntries(fields.filter(k=>m[k]!==undefined).map(k=>[k,m[k]]));
 function validShape(m,kind){
  if(!m||typeof m!=='object'||Array.isArray(m))return false;
  if(!scalar.every(k=>k==='expand'&&m[k]===undefined||finite(m[k],...limits[k])))return false;
  if(m.strokes!==undefined&&(!Array.isArray(m.strokes)||m.strokes.length>512||
   !m.strokes.every(s=>s&&Object.keys(s).every(k=>['erase','size','points'].includes(k))&&typeof s.erase==='boolean'&&
    finite(s.size,1,640)&&Array.isArray(s.points)&&s.points.length>0&&s.points.length<=4096&&s.points.every(point))))return false;
  if(m.region!==undefined&&!validRegion(m.region))return false;
  if(kind!=='polygon')return m.points===undefined;
  return Array.isArray(m.points)&&m.points.length<=1024&&m.points.every(point)&&
   (m.points.length>=3||!m.points.length&&(!!m.region||m.strokes?.some(s=>!s.erase)))
 }
 // Alpha runs are in mask-local coordinates. They are data, never image URLs.
 function validRegion(r){
  if(r?.alpha!==undefined)return contours.validAlpha(r);
  if(!r||!Number.isInteger(r.w)||!Number.isInteger(r.h)||r.w<1||r.h<1||r.w*r.h>1048576||
    Object.keys(r).some(k=>!['w','h','runs'].includes(k))||!Array.isArray(r.runs)||r.runs.length>262144||r.runs.length%2)return false;
  let last=0;
  for(let i=0;i<r.runs.length;i+=2){
   const start=r.runs[i],length=r.runs[i+1];
   if(!Number.isInteger(start)||!Number.isInteger(length)||length<1||start<last||start+length>r.w*r.h)return false;
   last=start+length
  }
  return true
 }
 function sample(mask,local){
  if(!mask?.frames?.length)return mask;
  const t=local+(mask.phase||0),keys=mask.frames;
  const next=keys.findIndex(q=>q.t>=t);
  const a=keys[next<0?keys.length-1:Math.max(0,next-1)],b=keys[next]||a;
  const result={...mask};
  for(const k of fields)delete result[k];
  if(a===b||t===b.t)return Object.assign(result,b.shape);
  const u=(t-a.t)/(b.t-a.t),mix=(x,y)=>x+(y-x)*u;
  Object.assign(result,a.shape);
  for(const k of scalar)result[k]=mix(a.shape[k]||0,b.shape[k]||0);
  if(a.shape.points?.length===b.shape.points?.length&&a.shape.points)
   result.points=a.shape.points.map((p,i)=>p.map((v,j)=>mix(v,b.shape.points[i][j])));
  return result
 }
 function key(mask,local,remove=false,draft=false){
  const t=local+(mask.phase||0),out={...mask},frames=(mask.frames||[]).filter(q=>q.t!==t);
  if(!remove)frames.push({t,shape:draft?shape(mask):structuredClone(shape(mask))});
  if(frames.length)out.frames=frames.sort((a,b)=>a.t-b.t);
  else {delete out.frames;delete out.phase}
  return out
 }
 function staticAt(mask,t){
  const out={...sample(mask,t)};
  delete out.frames;delete out.phase;
  return out
 }
 function create(kind,maskId){
  const image=kind==='image'||kind==='polygon';
  return {kind,...(kind==='image'?{maskId}:kind==='polygon'?{points:[]}:{}),x:0,y:0,w:image?100:kind==='ellipse'?45:65,h:image?100:80,
   rot:0,feather:0,invert:false,follow:'clip'}
 }
 const references=doc=>new Set([
  ...doc.clips.filter(c=>c.fx||Object.keys(c.keys||{}).length),
  ...(doc.parts||[]).filter(p=>p.lane==='fx')
 ].map(c=>c.id));
 function valid(m,doc,ids){
  if(!m||typeof m!=='object'||!shapes.includes(m.kind)||typeof m.invert!=='boolean')return false;
  if(m.kind==='image'?!doc.masks?.some(s=>s.id===m.maskId):m.maskId!==undefined)return false;
  if(!['screen','clip'].includes(m.follow)&&!ids.has(m.follow))return false;
  if(m.offset!==undefined&&(!Number.isSafeInteger(m.offset)||Math.abs(m.offset)>18000||!Number.isInteger(m.follow)))return false;
  if(m.frames!==undefined&&(!Array.isArray(m.frames)||!m.frames.length||m.frames.length>512||
   !m.frames.every((q,i)=>Number.isInteger(q?.t)&&Math.abs(q.t)<=54000&&(!i||q.t>m.frames[i-1].t)&&
     validShape(q.shape,m.kind)&&Object.keys(q.shape).every(k=>fields.includes(k))&&
     Object.keys(q).every(k=>k==='t'||k==='shape'))))return false;
  if(m.phase!==undefined&&(!m.frames||!Number.isInteger(m.phase)||Math.abs(m.phase)>36000))return false;
  if(m.track!==undefined&&!tracking.valid(m.track))return false;
  if(contours.isTrack(m.track)&&(m.kind!=='polygon'||!m.region||m.points?.length||m.strokes?.length))return false;
  if(m.track?.v===3&&(m.region.w!==m.track.w||m.region.h!==m.track.h||m.region.alpha===undefined))return false;
  return !!validShape(m,m.kind)&&Object.keys(m).every(k=>fields.includes(k)||
   ['kind','maskId','follow','offset','invert','frames','phase','track'].includes(k))
 }
 function check(doc,canMask,isVisual){
  const ids=references(doc);
  for(const c of [...doc.clips,...(doc.parts||[]),...(doc.flashes||[])]){
   if(c.mask===undefined)continue;
   if(doc.schema!=='rift-ui/0.6-edit'&&(c.mask?.kind==='polygon'||['expand','strokes','region','frames','phase','track'].some(k=>c.mask?.[k]!==undefined)))return false;
   if(c.mask?.track&&c.markId!==undefined)return false;
   if(!canMask||!valid(c.mask,doc,ids)||c.lane&&!isVisual(c.lane))return false;
   if(c.markId!==undefined&&(c.mask.kind!=='image'||c.mask.maskId!==c.maskId))return false
  }
  return true
 }
 function follows(mask,follow){
  const m={...mask,follow};delete m.offset;
  return m
 }
 function withoutTrack(mask){
  if(!mask?.track)return mask;
  const out={...mask};delete out.track;
  return out
 }
 function offset(c,frames,own=false){
  if(!c.mask||!c.mask.frames&&(own||!Number.isInteger(c.mask.follow)))return c;
  const m={...c.mask};
  if(m.frames)m.phase=G.clamp((m.phase||0)+frames,[-36000,36000]);
  if(!own&&Number.isInteger(m.follow))m.offset=G.clamp((m.offset||0)+frames,[-18000,18000]);
  return {...c,mask:m}
 }
 // Change references on a draft only. A removed motion returns the mask to its picture.
 function relink(doc,from,to){
  const ids=references(doc);
  for(const key of ['clips','parts','flashes']){
   if(!doc[key]?.some(c=>Number.isInteger(c.mask?.follow)))continue;
   doc[key]=doc[key].map(c=>{
    const ref=c.mask?.follow;
    if(!Number.isInteger(ref))return c;
    if(from===ref&&to)return {...c,mask:{...c.mask,follow:to}};
    return ids.has(ref)?c:{...c,mask:follows(c.mask,'clip')}
   })
  }
  return doc
 }
 function basis(mask,rect,base,motion){
  if(mask.follow==='clip')return rect;
  if(mask.follow==='screen')return {x:0,y:0,w:1920,h:1080,rot:0};
  const m=motion||G.defaults;
  return {...base,x:base.x+m.x,y:base.y+m.y,w:base.w*m.scale/100,h:base.h*m.scale/100,rot:base.rot+m.rot}
 }
 function box(mask,parent){
  const sign=!!parent.flipX===!!parent.flipY?1:-1;
  return {...G.point(parent,mask.x*parent.w/100,mask.y*parent.h/100),w:mask.w*parent.w/100,h:mask.h*parent.h/100,
   rot:parent.rot+sign*mask.rot,flipX:parent.flipX,flipY:parent.flipY,opacity:100,parent,sign}
 }
 function translate(m,b,dx,dy){
  const p=G.local(b.parent,b.x+dx,b.y+dy);
  return {...m,x:G.clamp(G.round(p.x*100/b.parent.w),limits.x),y:G.clamp(G.round(p.y*100/b.parent.h),limits.y)}
 }
 function resize(m,ratio){
  const k=G.clamp(ratio,[1/Math.min(m.w,m.h),400/Math.max(m.w,m.h)]);
  return {...m,w:G.round(m.w*k),h:G.round(m.h*k)}
 }
 return {limits,create,shape,sample,key,staticAt,validRegion,valid,check,references,follows,withoutTrack,offset,relink,basis,box,translate,resize}
})();
if(typeof module!=='undefined')module.exports=MaskModel;
