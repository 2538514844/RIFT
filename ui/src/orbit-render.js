// Software rasterizer for a curved, extruded type band. The two passes
// share the same world coordinates. The subject plane cuts through triangles
// at Z=0, including a single character crossing that plane.
const OrbitRender=(()=>{
 const cache=new Map();
 let bytes=0,plane=null;
 function texture(o,ch,color){
  const font=Typography.font(o),key=[font,color,o.stroke,o.strokeColor,ch].join('|');
  if(cache.has(key))return cache.get(key);
  const c=new OffscreenCanvas(1,1),ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';
  const m=ctx.measureText(ch),pad=o.stroke+3;
  const x=-m.actualBoundingBoxLeft-pad,y=-m.actualBoundingBoxAscent-pad;
  const width=Math.max(1,m.actualBoundingBoxRight+pad-x),height=Math.max(1,m.actualBoundingBoxDescent+pad-y);
  const scale=Math.min(3,540/Math.max(width,height));
  const w=c.width=Math.ceil(width*scale),h=c.height=Math.ceil(height*scale);
  ctx.setTransform(scale,0,0,scale,-x*scale,-y*scale);
  ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  if(o.stroke){ctx.lineWidth=o.stroke*2;ctx.strokeStyle=o.strokeColor;ctx.strokeText(ch,0,0)}
  ctx.fillStyle=color;ctx.fillText(ch,0,0);
  const data=ctx.getImageData(0,0,w,h).data;
  const tex={x,y,scale,w,h,data};
  cache.set(key,tex);bytes+=data.byteLength;
  while(cache.size>96||bytes>16*1024*1024){
   const first=cache.keys().next().value;
   bytes-=cache.get(first).data.byteLength;cache.delete(first)
  }
  return tex
 }
 // Trace exposed texel edges, including internal counters such as O and 口.
 // Merge contiguous runs and connect the two caps with actual side walls.
 function edges(tex,draft){
  const key=draft?'previewEdges':'edges';
  if(tex[key])return tex[key];
  // Sample the side contour according to the preview's pixel density.
  const {w,h,data}=tex,step=Math.max(1,Math.floor(tex.scale/(draft ? .5 : 1.35))),out=[];
  const solid=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&data[(y*w+x)*4+3]>127;
  for(let turn=0;turn<2;turn++){
   const size=turn?h:w,rows=turn?w:h;
   const hit=(u,v)=>turn?solid(v,u):solid(u,v);
   for(let v=0;v<=rows;v+=step){
    let start=0,last=0;
    for(let u=0;u<=size+step;u+=step){
     const dir=Number(hit(u,v))-Number(hit(u,v-step));
     if(dir===last&&u-start<30)continue;
     if(last){
      const a=start-step*.5,b=u-step*.5,c=v-step*.5;
      out.push(turn?[c,a,c,b]:[a,c,b,c])
     }
     start=u;last=dir
    }
   }
  }
  tex[key]=out;return out
 }
 function buffer(w,h){
  if(!plane||plane.w<w||plane.h<h){
   const W=Math.max(plane?.w||0,Math.ceil(w/128)*128),H=Math.max(plane?.h||0,Math.ceil(h/64)*64);
   const ctx=new OffscreenCanvas(W,H).getContext('2d',{willReadFrequently:true});
   const img=ctx.createImageData(W,H);
   plane={w:W,h:H,ctx,img,z:new Float32Array(W*H)}
  }
  plane.z.fill(0,0,h*plane.w);
  plane.img.data.fill(0,0,h*plane.w*4);
  return plane
 }
 // Perspective-correct texture coordinates: interpolate 1/w, u/w and v/w
 // in screen space, then divide at the fragment, never at the glyph centre.
 function triangle(dst,a,b,c,tex,side,opacity,half,left,top,width,height){
  const x0=a.x,y0=a.y,x1=b.x-a.x,y1=b.y-a.y,x2=c.x-a.x,y2=c.y-a.y,det=x1*y2-y1*x2;
  if(Math.abs(det)<1e-7)return;
  const minX=Math.max(left,Math.ceil(Math.min(x0,b.x,c.x)-.5)),maxX=Math.min(left+width-1,Math.floor(Math.max(x0,b.x,c.x)-.5));
  const minY=Math.max(top,Math.ceil(Math.min(y0,b.y,c.y)-.5)),maxY=Math.min(top+height-1,Math.floor(Math.max(y0,b.y,c.y)-.5));
  if(minX>maxX||minY>maxY)return;
  const du=y2/det,dv=-y1/det,rgba=dst.img.data,depth=dst.z;
  for(let y=minY;y<=maxY;y++){
   let l=((minX+.5-x0)*y2-(y+.5-y0)*x2)/det;
   let r=((y+.5-y0)*x1-(minX+.5-x0)*y1)/det;
   let k=(y-top)*dst.w+minX-left;
   for(let x=minX;x<=maxX;x++,l+=du,r+=dv,k++){
    const s=1-l-r;
    if(l< -1e-7||r< -1e-7||s< -1e-7)continue;
    const q=s*a.q+l*b.q+r*c.q;
    if(q<depth[k]||half==='front'&&q<1||half==='back'&&q>=1)continue;
    const p=k*4;
    if(!tex){
     rgba[p]=side[0];rgba[p+1]=side[1];rgba[p+2]=side[2];rgba[p+3]=255*opacity;depth[k]=q;
     continue
    }
    const u=(s*a.u+l*b.u+r*c.u)/q-.5,v=(s*a.v+l*b.v+r*c.v)/q-.5;
    const i=Math.floor(u),j=Math.floor(v);
    if(i<0||j<0||i+1>=tex.w||j+1>=tex.h)continue;
    const X=u-i,Y=v-j,B=tex.data,P=(j*tex.w+i)*4,R=P+tex.w*4;
    const e=B[P+3]*(1-X)*(1-Y),f=B[P+7]*X*(1-Y),g=B[R+3]*(1-X)*Y,h=B[R+7]*X*Y;
    const alpha=e+f+g+h;
    if(alpha<1)continue;
    const keep=(1-alpha/255)*rgba[p+3],total=alpha+keep;
    for(let b=0;b<3;b++)rgba[p+b]=(B[P+b]*e+B[P+4+b]*f+B[R+b]*g+B[R+4+b]*h+rgba[p+b]*keep)/total;
    rgba[p+3]=total*opacity;depth[k]=q
   }
  }
 }
 function draw(ctx,p,o,rect,chars,poses,band){
  const {width:W,height:H}=ctx.canvas,k=W/1920,q=o.orbit3D;
  const ox=W/2+rect.x*k,oy=H/2+rect.y*k,rot=Geometry.radians(rect.rot);
  const C=Math.cos(rot)*rect.scale*k/100,S=Math.sin(rot)*rect.scale*k/100;
  const side=q.side.slice(1).match(/../g).map(s=>parseInt(s,16)),half=p.half;
  let left=W,right=0,top=H,bottom=0;
  const faces=[];
  function project(v){
   const d=1/v.w;
   const x=ox+v.X*d,y=oy+v.Y*d;
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   return {x,y,q:d,u:v.u*d,v:v.v*d}
  }
  function cut(a,b){
   const t=(.04-a.w)/(b.w-a.w),mix=k=>a[k]+(b[k]-a[k])*t;
   return {X:mix('X'),Y:mix('Y'),w:.04,u:mix('u'),v:mix('v')}
  }
  function quad(a,b,c,d,texture,opacity){
   if(half==='front'&&Math.min(a.w,b.w,c.w,d.w)>1||half==='back'&&Math.max(a.w,b.w,c.w,d.w)<=1)return;
   let vs=[a,b,c,d];
   if(vs.some(v=>v.w<.04)){
    const clipped=[];
    for(let i=0;i<4;i++){
     const v=vs[i],u=vs[(i+3)%4];
     if((v.w<.04)!==(u.w<.04))clipped.push(cut(u,v));
     if(v.w>=.04)clipped.push(v)
    }
    if(clipped.length<3)return;
    vs=clipped
   }
   faces.push({vertices:vs.map(project),texture,opacity})
  }
  for(const pose of poses){
   const ch=chars[pose.i];if(!ch.trim())continue;
   const tex=texture(o,ch,rect.color||'#fcfaf7');
   const sample=band.glyph(pose.i,pose.rot,pose.scale,pose.lift);
   function vertex(u,v,depth){
    const t=sample(tex.x+u/tex.scale,tex.y+v/tex.scale,depth);
    const x=(rect.flipX?-t.x:t.x)/t.scale,y=(rect.flipY?-t.y:t.y)/t.scale;
    return {X:x*C-y*S,Y:x*S+y*C,w:1-t.z/o.perspective,u,v}
   }
   const z=q.thickness/2;
   if(z)for(const [x,y,u,v] of edges(tex,W<=640&&rect.scale*pose.scale<=150))
    quad(vertex(x,y,-z),vertex(x,y,z),vertex(u,v,z),vertex(u,v,-z),null,pose.opacity);
   const steps=Math.max(2,Math.min(96,Math.ceil(tex.w/tex.scale*pose.scale/9)));
   const rows=Math.max(1,Math.min(48,Math.ceil(tex.h/tex.scale*pose.scale*Math.abs(Math.sin(Geometry.radians(pose.rot)))/10)));
   for(const depth of z?[-z,z]:[0]){
    for(let j=0;j<rows;j++){
     const y=j*tex.h/rows,v=(j+1)*tex.h/rows;
     let a=vertex(0,y,depth),b=vertex(0,v,depth);
     for(let i=1;i<=steps;i++){
      const u=i*tex.w/steps,c=vertex(u,y,depth),d=vertex(u,v,depth);
      quad(a,c,d,b,tex,pose.opacity);a=c;b=d
     }
    }
   }
  }
  left=Math.max(0,Math.floor(left));top=Math.max(0,Math.floor(top));
  const w=Math.min(W,Math.ceil(right))-left,h=Math.min(H,Math.ceil(bottom))-top;
  if(w<=0||h<=0)return;
  const dst=buffer(w,h);
  for(const face of faces){
   const a=face.vertices;
   for(let i=2;i<a.length;i++)triangle(dst,a[0],a[i-1],a[i],face.texture,side,face.opacity,half,left,top,w,h)
  }
  dst.ctx.putImageData(dst.img,0,0,0,0,w,h);
  ctx.save();ctx.resetTransform();ctx.globalAlpha=rect.opacity/100;
  if(o.shadowAlpha){
   ctx.shadowColor=o.shadowColor+Math.round(o.shadowAlpha*2.55).toString(16).padStart(2,'0');
   ctx.shadowBlur=o.shadowBlur*k;ctx.shadowOffsetX=o.shadowX*k;ctx.shadowOffsetY=o.shadowY*k
  }
  ctx.drawImage(dst.ctx.canvas,0,0,w,h,left,top,w,h);ctx.restore()
 }
 return {draw}
})();
