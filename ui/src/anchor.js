// Native source pixels and frames. Keep rift.anchor/1 unchanged on disk.
// The editor's support counts, temporal filter and second mode live outside it.
const Anchor25=(()=>{
 const TM=typeof module!=='undefined'?require('./time-map.js'):TimeMap;
 const finite=Number.isFinite,int=Number.isSafeInteger;
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(finite);
 const exact=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k));
 const unit=[[0,0],[1,0],[1,1],[0,1]];
 const center=q=>[0,1].map(i=>q.reduce((s,p)=>s+p[i],0)/4);
 const add=(a,b,k=1)=>a.map((v,i)=>v+b[i]*k);
 const delta=(x,y)=>((x-y+180)%360+360)%360-180;
 const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 function project(m,x,y){
  const w=m[6]*x+m[7]*y+m[8];
  return w>1e-8?[(m[0]*x+m[1]*y+m[2])/w,(m[3]*x+m[4]*y+m[5])/w]:[NaN,NaN]
 }
 function matches(m,q){
  return Array.isArray(m)&&m.length===9&&m.every(finite)&&m[8]===1&&
   unit.every(([x,y],i)=>project(m,x,y).every((v,j)=>Math.abs(v-q[i][j])<=1e-4))
 }
 // Unit square -> convex quad, row-major. Reject poles and folded edges.
 function matrix(q){
  if(!Array.isArray(q)||q.length!==4||!q.every(point))return null;
  for(let i=0;i<4;i++){
   const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4];
   if((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])<=1e-4)return null
  }
  const [[x,y],[u,v],[r,s],[a,b]]=q;
  const dx=x-u+r-a,dy=y-v+s-b,det=(u-r)*(b-s)-(a-r)*(v-s);
  const g=(dx*(b-s)-dy*(a-r))/det,h=(dy*(u-r)-dx*(v-s))/det;
  const m=[u*(1+g)-x,a*(1+h)-x,x,v*(1+g)-y,b*(1+h)-y,y,g,h,1];
  return matches(m,q)?m:null
 }
 function validTrack(track,asset){
  if(!exact(track,['version','mode','engine','reference','source','frames','manual'])||
     track.version!=='rift.anchor/1'||!['pin','plane'].includes(track.mode)||!['lk','cotracker3'].includes(track.engine))return false;
  const {source:s,reference,frames,manual}=track,pin=track.mode==='pin';
  if(!exact(s,['width','height','fps','start','end'])||!Object.values(s).every(int)||
     s.width<=0||s.height<=0||![30,60].includes(s.fps)||!int(reference)||s.start<0||
     reference<s.start||reference>=s.end||s.end-s.start>36000||
     !Array.isArray(frames)||frames.length!==s.end-s.start||!Array.isArray(manual)||manual.length>frames.length)return false;
  if(asset&&(asset.kind!=='video'||(asset.fps||30)!==s.fps||TM.count(asset)<s.end||
     asset.width!==undefined&&(asset.width!==s.width||asset.height!==s.height)))return false;
  const fields=pin?['frame','position','scale','rotation']:['frame','corners'];
  const auto=fields.concat('confidence','occluded','held',pin?[]:['matrix']);
  function geometry(p){
   return pin?point(p.position)&&finite(p.scale)&&p.scale>0&&finite(p.rotation):!!matrix(p.corners)
  }
  return frames.every((p,i)=>exact(p,auto)&&p.frame===s.start+i&&geometry(p)&&finite(p.confidence)&&
    p.confidence>=0&&p.confidence<=1&&typeof p.held==='boolean'&&typeof p.occluded==='boolean'&&
    (!p.held||p.confidence===0)&&(pin?p.frame!==reference||p.scale===100&&p.rotation===0:matches(p.matrix,p.corners)))&&
   manual.every((p,i)=>exact(p,fields)&&int(p.frame)&&p.frame>=(i?manual[i-1].frame+1:s.start)&&p.frame<s.end&&geometry(p))
 }
 function valid(binding,asset){
  if(binding?.v===3)return spatial.valid(binding,asset);
  const fields=['v','asset','mode','tracks'];
  if(binding?.v===2)fields.push('layout','refined');
  if(!exact(binding,fields)||![1,2].includes(binding.v)||!int(binding.asset)||!asset||
     !['pin','plane'].includes(binding.mode))return false;
  const t=binding.tracks;
  if(!t)return false;
  const {pin,plane,support,breaks}=t;
  const names=['pin','plane'];
  if(support!==undefined)names.push('support');
  if(binding.v===2&&breaks!==undefined)names.push('breaks');
  if(!exact(t,names))return false;
  if(!validTrack(pin,asset)||!validTrack(plane,asset)||pin.mode!=='pin'||plane.mode!=='plane'||
     pin.engine!==plane.engine||pin.reference!==plane.reference||
     Object.keys(pin.source).some(k=>pin.source[k]!==plane.source[k]))return false;
  if(binding.v===2&&(typeof binding.refined!=='boolean'||!validLayout(binding.layout,pin,plane)))return false;
  if(breaks!==undefined&&(!Array.isArray(breaks)||breaks.length>=pin.frames.length||
     !breaks.every((n,i)=>int(n)&&n>(i?breaks[i-1]:pin.source.start)&&n<pin.source.end)))return false;
  return support===undefined||Array.isArray(support)&&support.length===pin.frames.length&&support.every(q=>
   Array.isArray(q)&&(q.length===2||q.length===4&&q.slice(2).every(x=>finite(x)&&Math.abs(x)<=12))&&
   int(q[0])&&int(q[1])&&q[0]>=0&&q[0]<=96&&q[1]>=0&&q[1]<=100)
 }
 function imported(t,asset,width,height){
  // A standalone file contains only one pose family. Derive the other
  // without model access and leave the original samples and edits intact.
  const pin=t.mode==='pin',mode=pin?'plane':'pin',ref=t.frames[t.reference-t.source.start];
  const angle=q=>Math.atan2(q[1][1]-q[0][1],q[1][0]-q[0][0])*180/Math.PI;
  function convert(p){
   const {frame}=p;
   if(!pin){
    const q=p.corners;
    return {frame,position:project(matrix(q),.5,.5),scale:100*(length(q[0],q[1])/length(ref.corners[0],ref.corners[1])),
     rotation:delta(angle(q),angle(ref.corners))}
   }
   const a=p.rotation*Math.PI/180,c=Math.cos(a)*p.scale/100,s=Math.sin(a)*p.scale/100;
   const corners=unit.map(([u,v])=>{
    const x=(u-.5)*width,y=(v-.5)*height;
    return add(p.position,[x*c-y*s,x*s+y*c])
   });
   return {frame,corners}
  }
  const frames=t.frames.map(p=>{
   const q=convert(p);
   return {...q,confidence:p.confidence,held:p.held,occluded:p.occluded,...(pin?{matrix:matrix(q.corners)}:{})}
  });
  return {v:1,asset,mode:t.mode,tracks:{[t.mode]:t,[mode]:{...t,mode,frames,manual:t.manual.map(convert)}}}
 }
 const active=b=>b.v===3?spatial.active(b):b.tracks[b.mode];
 const setKey=(b,n,key)=>{
  const t=active(b),manual=t.manual.filter(p=>p.frame!==n);
  if(key)manual.push({...key,frame:n});
  manual.sort((a,b)=>a.frame-b.frame);
  return {...b,tracks:{...b.tracks,[b.mode]:{...t,manual}}}
 };
 function numbers(p){
  return p.corners?p.corners.flat():[...p.position,p.scale,p.rotation]
 }
 function difference(p,q){
  const a=add(numbers(p),numbers(q),-1);
  if(!p.corners)a[3]=delta(p.rotation,q.rotation);
  return a
 }
 function geometry(base,v,fallback=base){
  if(!v.every(finite))return fallback;
  if(!base.corners)return v[2]>0?{...base,position:v.slice(0,2),scale:v[2],rotation:v[3]}:fallback;
  const corners=unit.map((_,i)=>v.slice(i*2,i*2+2)),m=matrix(corners);
  return m?{...base,corners,matrix:m}:fallback
 }
 // A placement belongs to the whole shot. Its axes are relative to the
 // tracked background, never to the editing view or the current zoom.
 const defaults=level=>({plane:unit,pin:{x:0,y:0,scale:100,rotation:0,level,fixed:false}});
 // An imported JSON contains final frame samples. Legacy v1 projects keep
 // their historical screen-space filter, new imports must not run it again.
 function fromFile(t,asset,width,height){
  return {...imported(t,asset,width,height),v:2,refined:true,layout:defaults(false)}
 }
 function validLayout(layout,pin,plane){
  if(!exact(layout,['pin','plane'])||!exact(layout.pin,['x','y','scale','rotation','level','fixed']))return false;
  const {x,y,scale,rotation,level,fixed}=layout.pin;
  if(![x,y,rotation,scale].every(finite)||scale<=0||scale>10000||
     typeof level!=='boolean'||typeof fixed!=='boolean'||!matrix(layout.plane))return false;
  // Reject a move across the horizon on any frame, not just at the playhead.
  return plane.frames.every(p=>!!placed(layout.plane,p))&&pin.frames.every(p=>!!placed(layout.pin,p))
 }
 function turn(pt,angle,scale){
  const a=angle*Math.PI/180,c=Math.cos(a)*scale,s=Math.sin(a)*scale;
  return [pt[0]*c-pt[1]*s,pt[0]*s+pt[1]*c]
 }
 function uv(m,[x,y]){
  const a=m[0]-x*m[6],b=m[1]-x*m[7],c=x*m[8]-m[2],d=m[3]-y*m[6],e=m[4]-y*m[7],f=y*m[8]-m[5];
  const det=a*e-b*d;
  return [(c*e-b*f)/det,(a*f-c*d)/det]
 }
 function placed(layout,p){
  if(!layout)return p;
  if(p.corners){
   const corners=layout.map(([x,y])=>project(p.matrix,x,y)),m=matrix(corners);
   return m?{...p,corners,matrix:m}:null
  }
  const {x,y,level,fixed}=layout;
  const rotation=level?0:p.rotation,scale=fixed?1:p.scale/100;
  const position=add(p.position,turn([x,y],rotation,scale));
  const angle=rotation+layout.rotation,size=scale*layout.scale;
  return point(position)&&finite(angle)&&finite(size)&&size>0?{...p,position,scale:size,rotation:angle}:null
 }
 function parts(p){
  return p.corners?{corners:p.corners}:{position:p.position,scale:p.scale,rotation:p.rotation}
 }
 function relayout(b,value){
  const t=active(b),base=stabilize(t,b.tracks.support,b.refined),layout=b.layout||defaults(false);
  const manual=[];
  for(const key of t.manual){
   const p=base[key.frame-t.source.start],q=placed(value,p);
   if(!q)return null;
   const d=difference(key,placed(layout[b.mode],p)),moved=geometry(q,add(numbers(q),d),null);
   if(!moved)return null;
   manual.push({frame:key.frame,...parts(moved)})
  }
  return {...b,v:2,refined:!!b.refined,layout:{...layout,[b.mode]:value},tracks:{...b.tracks,[b.mode]:{...t,manual}}}
 }
 function place(b,n,target,options={}){
  const t=active(b),p=stabilize(t,b.tracks.support,b.refined)[n-t.source.start];
  if(!p)return null;
  const layout=b.layout||defaults(false),before=placed(layout[b.mode],p);
  const correction=difference(sample(b,n),before);
  const goal=geometry(before,add(numbers(target),correction,-1),null);
  if(!goal)return null;
  if(goal.corners){
   const corners=goal.corners.map(pt=>uv(p.matrix,pt));
   return matrix(corners)?relayout(b,corners):null
  }
  const pin={...layout.pin,...options},angle=pin.level?0:p.rotation,size=pin.fixed?1:p.scale/100;
  const [x,y]=turn(add(goal.position,p.position,-1),-angle,1/size);
  return relayout(b,{...pin,x,y,scale:goal.scale/size,rotation:delta(goal.rotation,angle)})
 }
 function resetPlacement(b){
  return relayout(b,defaults(true)[b.mode])
 }
 function reuse(b,mode){
  const cleared=t=>({...t,manual:[]});
  return {...b,v:2,mode,refined:!!b.refined,layout:defaults(true),
   tracks:{...b.tracks,pin:cleared(b.tracks.pin),plane:cleared(b.tracks.plane)}}
 }
 // V1 stores a single pose family. Its reference zoom and angle are
 // canonical. Absolute font size and style remain project properties.
 function exported(b){
  if(b.v===3)return spatial.exportTrack(b);
  const t=active(b);
  if(!b.layout)return t;
  const layout=b.layout[b.mode];
  const shape=p=>{
   if(p.corners)return {corners:p.corners,matrix:p.matrix};
   return {position:p.position,scale:p.scale/layout.scale*100,rotation:p.rotation-layout.rotation}
  };
  const frames=t.frames.map(p=>({...p,...shape(placed(layout,p))}));
  if(t.mode==='pin')Object.assign(frames[t.reference-t.source.start],{scale:100,rotation:0});
  const manual=t.manual.map(p=>p.corners?p:{...p,...shape(p)});
  return {...t,frames,manual}
 }
 const automatic=new WeakMap(),resolved=new WeakMap();
 // On almost stationary spans the weakest corner can wander while most
 // feature tracks barely move. Align neighbouring poses by measured median
 // motion before averaging. Stop on a missing step, fast pan or hold.
 function quiet(samples,i,support,radius){
  const p=samples[i],v=numbers(p);
  let weight=1;
  for(const dir of [-1,1]){
   let x=0,y=0,attenuation=1;
   for(let k=1;k<=radius;k++){
    const j=i+dir*k,q=samples[j],step=support[dir>0?j:j+1];
    if(!q||q.hold||step?.length!==4)break;
    x+=dir*step[2];y+=dir*step[3];
    attenuation*=Math.min(1,3/Math.max(.01,Math.hypot(step[2],step[3])));
    const d=difference(q,p),w=(1-k/(radius+1))*attenuation;
    for(let c=0;c<d.length;c++){
     if(p.corners||c<2)d[c]-=c%2?y:x;
     v[c]+=d[c]*w
    }
    weight+=w
   }
  }
  if(weight===1)return;
  const original=numbers(p);
  return geometry(p,v.map((a,k)=>original[k]+(a-original[k])/weight))
 }
 function largeStep(p,q,width){
  if(p.corners)return p.corners.some((pt,j)=>length(pt,q.corners[j])>width*.25);
  return length(p.position,q.position)>width*.25||Math.abs(delta(p.rotation,q.rotation))>40||
   p.scale/q.scale>1.65||p.scale/q.scale<.6
 }
 function stabilize(t,support,refined=false){
  const old=automatic.get(t.frames);
  if(old&&old.support===support&&old.refined===refined)return old.samples;
  const {frames,source}=t,ref=t.reference-source.start;
  const samples=[],initial=support?.[ref][0]||0;
  // Motion-compensated native estimates and explicit imports must not be
  // filtered a second time in screen space. Retain the old edit.28 filter
  // only for its existing projects.
  if(refined){
   for(const [i,p] of frames.entries()){
    const counts=support?.[i];
    const reason=p.held?'位置不可靠，已保持':
     counts&&(counts[0]<.5*initial||counts[1]<20)?'局部跟踪点不足':
     p.confidence<.7?'请复核位置':'';
    samples.push({...p,hold:p.held,reason})
   }
   automatic.set(frames,{support,samples,refined});
   return samples
  }
  for(const direction of [1,-1]){
   let stable=frames[ref];
   for(let i=ref;i>=0&&i<frames.length;i+=direction){
    const p=frames[i],last=i===ref?null:frames[i-direction],counts=support?.[i];
    const missing=counts&&(counts[0]<.55*initial||counts[1]<45||
     last&&counts[0]<.68*support[i-direction]?.[0]);
    const low=p.confidence<.7||p.confidence<last?.confidence-.22;
    // After a genuine cut/pan accept a new location only once corroborated.
    const reacquired=last&&last.confidence>=.7&&p.confidence>=.7&&!largeStep(p,last,source.width);
    const jump=largeStep(p,stable,source.width)&&!reacquired;
    const hold=p.held||p.confidence<.28||counts&&counts[0]<Math.max(6,initial*.12)||jump;
    const reason=hold?'位置不可靠，已保持':missing?'背景点骤减':low?'置信度下降':p.occluded&&!counts?'前景遮挡':'';
    if(!hold)stable=p;
    samples[i]={...stable,frame:p.frame,held:p.held,confidence:p.confidence,occluded:p.occluded,reason,hold:!!hold}
   }
  }
  // Symmetric, motion-limited filter on actual corners, never on matrix
  // coefficients. Constant velocity has no phase lag. Stop across a hold.
  const smoothed=samples.map((p,i)=>{
   const a=samples[i-1],z=samples[i+1];
   if(i===ref||p.hold)return p;
   const still=support&&quiet(samples,i,support,source.fps/10);
   if(still)return still;
   if(!a||!z||a.hold||z.hold)return p;
   const left=difference(a,p),right=difference(z,p);
   const peak=Math.max(...left.map(Math.abs),...right.map(Math.abs));
   const radius=Math.max(2,source.width*.003);
   const w=.28*Math.min(1,(radius/Math.max(peak,.01))**2);
   return geometry(p,add(numbers(p),add(left,right),w))
  });
  automatic.set(frames,{support,samples:smoothed,refined});
  return smoothed
 }
 // Blend *corrections* to a moving base, never absolute screen positions.
 // Nearby keys meet with zero slope. A lone key fades to zero in 0.30 s.
 function sample(b,n,aspect){
  if(b.v===3)return spatial.sample(b,n,aspect);
  const t=active(b),i=n-t.source.start;
  if(!int(i)||i<0||i>=t.frames.length)return;
  const base=stabilize(t,b.tracks.support,b.refined),layout=b.layout?.[b.mode],p=placed(layout,base[i]);
  if(!p)return;
  if(!t.manual.length)return p;
  let cache=resolved.get(t);
  const breaks=b.tracks.breaks;
  if(!cache||cache.base!==base||cache.layout!==layout||cache.breaks!==breaks){
   const edits=t.manual.map(key=>({key,d:difference(key,placed(layout,base[key.frame-t.source.start]))}));
   // Only an actual continuous match can carry a correction across frames.
   // A lost edge or cut splits both directions of manual interpolation.
   const segment=new Uint32Array(base.length);
   if(breaks?.length){
    let at=0;
    for(let j=0;j<base.length;j++){
     if(breaks[at]===t.source.start+j)at++;
     segment[j]=at
    }
   }
   resolved.set(t,cache={base,layout,edits,breaks,segment})
  }
  const {edits,segment}=cache;
  let l=0,r=edits.length;
  while(l<r){
   const j=(l+r)>>1;
   if(edits[j].key.frame<n)l=j+1;else r=j
  }
  const nearby=e=>e&&segment[e.key.frame-t.source.start]===segment[i]?e:undefined;
  const a=nearby(edits[l-1]),z=nearby(edits[l]);
  if(z?.key.frame===n){
   return {...p,...z.key,...(p.corners?{matrix:matrix(z.key.corners)}:{}),edited:true}
  }
  const span=t.source.fps*.3;
  const range=a&&z&&z.key.frame-a.key.frame<2*span?z.key.frame-a.key.frame:span;
  let v=numbers(p);
  for(const e of [a,z])if(e){
   const x=Math.abs(n-e.key.frame)/range;
   if(x<1){
    const d=e.d.slice();
    if(!p.corners&&a&&e===z&&range===z.key.frame-a.key.frame)d[3]=a.d[3]+delta(d[3],a.d[3]);
    v=add(v,d,1-x*x*(3-2*x))
   }
  }
  return geometry(p,v)
 }
 function frame(b,clip,local,asset,aspect){
  if(clip.asset!==b.asset||!asset||asset.kind!=='video')return;
  return sample(b,TM.frame(clip,local,asset),aspect)
 }
 const spatial=(typeof module!=='undefined'?require('./spatial.js'):createSpatial)({valid,matrix,project,center,uv,sample,count:TM.count});
 return {matrix,project,uv,center,validTrack,valid,active,imported,fromFile,setKey,sample,frame,defaults,place,resetPlacement,reuse,exported,spatial}
})();
if(typeof module!=='undefined')module.exports=Anchor25;
