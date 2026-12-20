// Glyph layout in project pixels. Z increases towards the camera.
const Typography=(()=>{
 const orbit=typeof module!=='undefined'?require('./orbit-3d.js'):Orbit3D;
 const fields={
  size:['字号',6,600,90],spacing:['字距',-120,360,0],stroke:['描边',0,48,0],
  shadowBlur:['阴影模糊',0,180,15],shadowX:['阴影 X',-400,400,0],shadowY:['阴影 Y',-400,400,6],
  shadowAlpha:['阴影浓度',0,100,60],delay:['逐字间隔',0,180,2],duration:['进场帧数',1,600,12],
  lift:['进入距离',-1000,1000,85],radiusX:['横半径',1,3000,570],radiusY:['纵半径',1,3000,410],
  tilt:['倾角',-90,90,20],speed:['角速度 °/秒',0,1440,110],angle:['起始角',-360,360,0],
  perspective:['焦距',200,10000,2400],depth:['深度',-5000,3500,0],rx:['X 旋转',-360,360,0],
  ry:['Y 旋转',-360,360,0],rz:['Z 旋转',-360,360,0],
  ax:['锚点 X',-3840,3840,0],ay:['锚点 Y',-2160,2160,0],az:['锚点 Z',-5000,5000,0],
  pathOffset:['路径偏移 %',-100,100,0]
 };
 const letters={x:['偏移 X',-3840,3840,0],y:['偏移 Y',-2160,2160,0],z:['深度',-5000,3000,0],
  rot:['字旋转',-360,360,0],scale:['字缩放 %',0,800,100],opacity:['字透明 %',0,100,100],delay:['额外延迟',-600,600,0]};
 const defaults=spec=>Object.fromEntries(Object.entries(spec).map(([k,a])=>[k,a[3]]));
 const letter=()=>defaults(letters);
 function create(){
  return {...defaults(fields),font:'Arial',weight:700,strokeColor:'#121827',shadowColor:'#000000',
   layout:'line',entrance:'none',direction:1,subject:'',path:[[-650,130],[-260,-390],[310,-390],[650,130]],
   chars:{},offset:0}
 }
 const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const good=(o,spec)=>Object.entries(spec).every(([k,[,lo,hi]])=>Number.isFinite(o[k])&&o[k]>=lo&&o[k]<=hi);
 const validFont=s=>typeof s==='string'&&s.trim().length>0&&s.length<=64&&/^[\p{L}\p{M}\p{N} ._-]+$/u.test(s);
 function valid(o,lanes){
  return !!(record(o)&&Object.keys(o).every(k=>k==='orbit3D'||Object.hasOwn(create(),k))&&good(o,fields)&&
   (o.orbit3D===undefined||orbit.valid(o.orbit3D))&&
   validFont(o.font)&&[300,400,500,600,700,800,900].includes(o.weight)&&
   ['strokeColor','shadowColor'].every(k=>typeof o[k]==='string'&&/^#[a-f0-9]{6}$/i.test(o[k]))&&
   ['line','path','orbit'].includes(o.layout)&&['none','rise','pop','spin','wave'].includes(o.entrance)&&
   [1,-1].includes(o.direction)&&(o.subject===''||lanes.includes(o.subject))&&
   Number.isInteger(o.offset)&&Math.abs(o.offset)<=54000&&
   Array.isArray(o.path)&&o.path.length===4&&o.path.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=4000))&&
   record(o.chars)&&Object.entries(o.chars).every(([k,p])=>/^(?:[0-9]|[1-3][0-9])$/.test(k)&&record(p)&&
    good(p,letters)&&Object.keys(p).every(key=>Object.hasOwn(letters,key))))
 }
 const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;
 const glyphs=text=>segmenter?Array.from(segmenter.segment(text),s=>s.segment):Array.from(text);
 const font=o=>o.weight+' '+o.size+'px "'+o.font+'", "Microsoft YaHei", sans-serif';
 const rad=n=>n*Math.PI/180;
 function rotate([x,y,z],rx,ry,rz){
  const a=rad(rx),b=rad(ry),c=rad(rz);
  const u=y*Math.cos(a)-z*Math.sin(a),v=y*Math.sin(a)+z*Math.cos(a);
  const w=x*Math.cos(b)+v*Math.sin(b);
  return [w*Math.cos(c)-u*Math.sin(c),w*Math.sin(c)+u*Math.cos(c),v*Math.cos(b)-x*Math.sin(b)]
 }
 function project(o,[x,y,z=0]){
  const q=rotate([x-o.ax,y-o.ay,z-o.az],o.rx,o.ry,o.rz);
  const depth=q[2]+o.az+o.depth;
  const scale=o.perspective/Math.max(1,o.perspective-depth);
  return {x:(q[0]+o.ax)*scale,y:(q[1]+o.ay)*scale,z:depth,scale,visible:depth<o.perspective*.96}
 }
 function path(o){
  const [a,b,c,d]=o.path,table=[];
  let length=0;
  for(let n=0;n<=192;n++){
   const t=n/192,s=1-t;
   const [x,y]=a.map((v,i)=>s**3*v+3*s*s*t*b[i]+3*s*t*t*c[i]+t**3*d[i]);
   const prev=table[n-1];
   if(n)length+=Math.hypot(x-prev.x,y-prev.y);
   table.push({x,y,length})
  }
  function at(distance){
   const i=Math.max(1,table.findIndex(q=>q.length>=distance));
   const a=table[i-1],b=table[i],t=(distance-a.length)/(b.length-a.length||1);
   return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI}
  }
  return {length,at}
 }
 function band(o,widths,local){
  if(o.layout==='orbit'&&o.orbit3D)return orbit.band(o,widths,local+o.offset,project)
 }
 function layout(o,widths,local,ring=band(o,widths,local)){
  const n=widths.length,t=local+o.offset,curve=o.layout==='path'?path(o):null;
  const total=widths.reduce((sum,w)=>sum+w,0)+o.spacing*(n-1);
  let cursor=-total/2;
  const result=[];
  for(let i=0;i<n;i++){
   const q=o.chars[i]||letter(),w=widths[i],mid=cursor+w/2;
   let x=mid,y=0,z=0,rot=q.rot,scale=q.scale/100,opacity=q.opacity/100,visible=true;
   if(o.layout==='orbit'&&!ring){
    const a=rad(o.angle+o.direction*o.speed*t/30-360*i/n-o.spacing*i/Math.max(1,o.radiusX)*180/Math.PI);
    // Compress edge-on glyphs to keep adjacent characters legible at tangencies.
    scale*=.55+.45*Math.abs(Math.sin(a));
    x=o.radiusX*Math.cos(a);y=o.radiusY*Math.sin(a)*Math.sin(rad(o.tilt));z=o.radiusY*Math.sin(a)*Math.cos(rad(o.tilt))
   }else if(curve){
    const distance=curve.length*(.5+o.pathOffset/100)+mid;
    visible=distance>=0&&distance<=curve.length;
    const pos=curve.at(Math.max(0,Math.min(curve.length,distance)));
    x=pos.x;y=pos.y;rot+=pos.angle
   }
   const progress=Math.max(0,Math.min(1,(t-i*o.delay-q.delay)/o.duration)),u=1-progress;
   if(o.entrance!=='none'&&o.entrance!=='wave'){
    opacity*=1-u*u;
    if(o.entrance==='rise')y+=o.lift*u*u;
    if(o.entrance==='pop')scale*=1-u*u*(2.7*u-1.7);
    if(o.entrance==='spin'){rot+=180*u*u;scale*=progress}
   }else if(o.entrance==='wave')y+=o.lift*Math.sin(2*Math.PI*(t-i*o.delay-q.delay)/o.duration);
   if(ring){
    const vertex=ring.glyph(i,rot,scale,y);
    const p=vertex(0,0),dx=vertex(1,0),dy=vertex(0,1);
    if(opacity>0&&scale>0)result.push({i,x:p.x,y:p.y,z:p.z,front:p.z>=0,rot,scale,opacity,lift:y,
     axes:[dx.x-p.x,dx.y-p.y,dy.x-p.x,dy.y-p.y]});
    cursor+=w+o.spacing;continue
   }
   const p=project(o,[x+q.x,y+q.y,z+q.z]);
   const dx=project(o,[x+q.x+1,y+q.y,z+q.z]),dy=project(o,[x+q.x,y+q.y+1,z+q.z]);
   if(visible&&p.visible&&opacity>0&&scale>0){
    result.push({i,x:p.x,y:p.y,z:p.z,front:p.z>=o.depth,rot,scale,opacity,
     axes:[dx.x-p.x,dx.y-p.y,dy.x-p.x,dy.y-p.y]})
   }
   cursor+=w+o.spacing
  }
  return result.sort((a,b)=>a.z-b.z)
 }
 return {fields,letters,create,letter,glyphs,font,validFont,valid,layout,rotate,project,path,band,orbit}
})();
if(typeof module!=='undefined')module.exports=Typography;
