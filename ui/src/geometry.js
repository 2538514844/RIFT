// Scene coordinates use project pixels, with (0, 0) at the centre of a 1920 × 1080 frame.
const Geometry=(()=>{
 const width=1920,height=1080;
 const anchors={anchorX:[-3840,3840],anchorY:[-2160,2160]};
 const limits={...anchors,x:[-3840,3840],y:[-2160,2160],scale:[1,500],rot:[-180,180],opacity:[0,100]};
 const defaults={x:0,y:0,scale:100,rot:0,opacity:100};
 const pipLimits={...anchors,x:[0,100],y:[0,100],size:[5,100],rot:limits.rot,opacity:limits.opacity};
 const pip={x:94,y:94,size:32,opacity:100};
 const pose=(source,lane)=>lane==='ov'?{...pip,...source.box}:
  {...defaults,...(lane==='t'?source.titlePose:source.pose)};
 const round=n=>Math.round(n*10)/10;
 const clamp=(n,[min,max])=>Math.min(max,Math.max(min,n));
 const angle=n=>round(((n+180)%360+360)%360-180);
 const radians=deg=>deg*Math.PI/180;
 function valid(value,lane){
  if(value===undefined)return true;
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const overlay=lane==='ov',spec=overlay?pipLimits:limits;
  if(overlay&&!Object.keys(pip).every(k=>Object.hasOwn(value,k)))return false;
  return Object.entries(value).every(([k,v])=>{
   if(k==='flipX'||k==='flipY')return typeof v==='boolean';
   if(k==='color'&&lane==='t')return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v);
   return Object.hasOwn(spec,k)&&Number.isFinite(v)&&v===clamp(v,spec[k])
  })
 }
 function rotate(x,y,deg){
  const a=radians(deg),c=Math.cos(a),s=Math.sin(a);
  return {x:x*c-y*s,y:x*s+y*c}
 }
 // Convert local pixels to scene pixels and back, including mirrored source axes.
 function point(box,x,y){
  const p=rotate(box.flipX?-x:x,box.flipY?-y:y,box.rot);
  return {x:box.x+p.x,y:box.y+p.y}
 }
 function local(box,x,y){
  const p=rotate(x-box.x,y-box.y,-box.rot);
  return {x:box.flipX?-p.x:p.x,y:box.flipY?-p.y:p.y}
 }
 function contains(box,p){
  const a=local(box,p.x,p.y);
  return Math.abs(a.x)<=box.w/2&&Math.abs(a.y)<=box.h/2
 }
 function base(asset,cover){
  const w=asset.width||asset.img?.naturalWidth||width,h=asset.height||asset.img?.naturalHeight||height;
  const ratio=(cover?Math.max:Math.min)(width/w,height/h);
  return {w:w*ratio,h:h*ratio}
 }
 function framing(asset,rot,cover){
  const {w,h}=base(asset,asset.kind!=='video');
  const a=Math.abs(Math.cos(radians(rot))),b=Math.abs(Math.sin(radians(rot)));
  const scale=cover?Math.max((width*a+height*b)/w,(height*a+width*b)/h):
   Math.min(width/(w*a+h*b),height/(h*a+w*b));
  return clamp((cover?Math.ceil:Math.floor)(scale*1000+(cover?-1:1)*1e-8)/10,limits.scale)
 }
 function anchored(rect,factor){
  const ax=rect.anchorX||0,ay=rect.anchorY||0;
  if(!ax&&!ay)return rect;
  const offset=point(rect,-ax*factor,-ay*factor);
  return {...rect,x:offset.x+ax,y:offset.y+ay}
 }
 function picture(asset,clip,movement=defaults,plain=false){
  const p=plain?defaults:pose(clip,'v'),m=plain?defaults:movement;
  const {w,h}=base(asset,asset.kind!=='video');
  const factor=p.scale*m.scale/10000;
  const rect={...p,x:p.x+m.x,y:p.y+m.y,w:w*factor,h:h*factor,rot:p.rot+m.rot,
   opacity:p.opacity*m.opacity/100};
  // Keep the horizon of the original photographs at its historical position.
  const bias=asset.kind==='video'||clip.asset>=8?0:clip.asset===5 ? .18 : .01;
  return anchored({...rect,...point(rect,0,(height-h)*factor*bias)},factor)
 }
 function overlay(asset,clip){
  if(clip.pose)return picture(asset,clip);
  const p=pose(clip,'ov'),b=base(asset,false),w=b.w*p.size/100,h=b.h*p.size/100;
  return anchored({...p,x:(width-w)*(p.x-50)/100,y:(height-h)*(p.y-50)/100,w,h,rot:p.rot||0},p.size/100)
 }
 function title(source,textWidth){
  const p=pose(source,'t');
  return anchored({...p,w:Math.min(width*.83,textWidth)*p.scale/100,h:105*p.scale/100},p.scale/100)
 }
 function corners(box){
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>point(box,x*box.w/2,y*box.h/2))
 }
 return {width,height,limits,pipLimits,defaults,pip,pose,valid,round,clamp,angle,radians,rotate,point,local,contains,
  base,framing,picture,overlay,title,corners}
})();
if(typeof module!=='undefined')module.exports=Geometry;
