// One instance per clip or flash. Reusable image IDs point to the read-only mask library.
// Position and size are percentages of the reference rectangle, centred at (0, 0).
const MaskModel=(()=>{
 const G=typeof module!=='undefined'?require('./geometry.js'):Geometry;
 const limits={x:[-300,300],y:[-300,300],w:[1,400],h:[1,400],rot:[-180,180],feather:[0,200]};
 const shapes=['rect','ellipse','image'];
 function create(kind,maskId){
  const image=kind==='image';
  return {kind,...(image?{maskId}:{}),x:0,y:0,w:image?100:kind==='ellipse'?45:65,h:image?100:80,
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
  return Object.entries(limits).every(([k,range])=>Number.isFinite(m[k])&&G.clamp(m[k],range)===m[k])&&
   Object.keys(m).every(k=>Object.hasOwn(limits,k)||['kind','maskId','follow','offset','invert'].includes(k))
 }
 function check(doc,canMask,isVisual){
  const ids=references(doc);
  for(const c of [...doc.clips,...(doc.parts||[]),...(doc.flashes||[])]){
   if(c.mask===undefined)continue;
   if(!canMask||!valid(c.mask,doc,ids)||c.lane&&!isVisual(c.lane))return false;
   if(c.markId!==undefined&&(c.mask.kind!=='image'||c.mask.maskId!==c.maskId))return false
  }
  return true
 }
 function follows(mask,follow){
  const m={...mask,follow};delete m.offset;
  return m
 }
 function offset(c,frames){
  if(!Number.isInteger(c.mask?.follow))return c;
  const m={...c.mask,offset:G.clamp((c.mask.offset||0)+frames,[-18000,18000])};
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
 return {limits,create,valid,check,references,follows,offset,relink,basis,box,translate,resize}
})();
if(typeof module!=='undefined')module.exports=MaskModel;
