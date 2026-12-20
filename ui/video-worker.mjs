// Both networks run in a private classic Worker on the embedded WASM runtime.
function installVideoModels(ort){
 let click;
 let gpu=false;
 const load=bytes=>ort.InferenceSession.create(bytes,{executionProviders:gpu?['webgpu','wasm']:['wasm']});
 const tensor=(values,dims)=>new ort.Tensor('float32',values,dims);
 const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
 function canvas(w,h){
  return new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true})
 }
 function bounds(w,h,points,prior,focus){
  const [x,y]=points.at(-1);
  let l=x*w,t=y*h,r=l,b=t;
  for(const [u,v] of points){
   l=Math.min(l,u*w);r=Math.max(r,u*w);t=Math.min(t,v*h);b=Math.max(b,v*h)
  }
  for(let i=0;i<(prior?.runs.length||0);i+=2){
   const a=prior.runs[i],z=a+prior.runs[i+1]-1;
   l=Math.min(l,a%w);r=Math.max(r,z%w);t=Math.min(t,Math.floor(a/w));b=Math.max(b,Math.floor(z/w))
  }
  const size=Math.max(Math.min(w,h)*(focus ? .59 : 1),Math.max(r-l,b-t)*1.6);
  const W=Math.min(w,Math.ceil(size)),H=Math.min(h,Math.ceil(size));
  return [clamp(Math.round((l+r-W)/2),0,w-W),clamp(Math.round((t+b-H)/2),0,h-H),W,H]
 }
 async function interactive({pixels,w,h,points,prior,focus}){
  const [l,t,W,H]=bounds(w,h,points,prior,focus),s=320,n=s*s;
  const src=canvas(w,h),small=canvas(s,s);
  src.putImageData(new ImageData(pixels,w,h),0,0);
  small.imageSmoothingQuality='high';
  small.drawImage(src.canvas,l,t,W,H,0,0,s,s);
  const rgba=small.getImageData(0,0,s,s).data;
  const input=new Float32Array(6*n),selected=prior?LocalCut.pixels(prior):new Uint8Array(w*h);
  const adding=points.at(-1)[2];
  // A background click outside the matte records a constraint for later
  // prompts. Re-running the whole net here can shrink an unrelated limb.
  if(prior&&!adding&&!points.some(([x,y,fg])=>!fg&&selected[clamp(Math.floor(y*h),0,h-1)*w+clamp(Math.floor(x*w),0,w-1)]))
   return {region:prior};
  for(let i=0;i<n;i++){
   input[i]=(rgba[4*i]/255-.485)/.229;
   input[i+n]=(rgba[4*i+1]/255-.456)/.224;
   input[i+n*2]=(rgba[4*i+2]/255-.406)/.225;
   input[i+n*3]=selected[(t+Math.floor((Math.floor(i/s)+.5)*H/s))*w+l+Math.floor((i%s+.5)*W/s)]
  }
  for(const [a,b,fg] of points){
   const X=Math.round((a*w-l)*s/W),Y=Math.round((b*h-t)*s/H);
   for(let y=Math.max(0,Y-5);y<=Math.min(Y+5,s-1);y++)for(let x=Math.max(0,X-5);x<=Math.min(X+5,s-1);x++){
    if((x-X)**2+(y-Y)**2<=25)input[n*(fg?4:5)+y*s+x]=1
   }
  }
  const {prob}=await click.run({input:tensor(input,[1,6,s,s])});
  const mask=small.createImageData(s,s);
  for(let i=0;i<n;i++)mask.data[4*i+3]=Math.round(255*prob.data[i]);
  small.putImageData(mask,0,0);
  src.clearRect(0,0,w,h);src.drawImage(small.canvas,l,t,W,H);
  const out=src.getImageData(l,t,W,H).data;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const k=(y+t)*w+x+l;
   const hit=pixels[k*4+3]>16&&out[(y*W+x)*4+3]>=128;
   selected[k]=adding?selected[k]||+hit:selected[k]&&+hit
  }
  // Honour the actual clicks even on a fine detail lost during resampling.
  for(const [a,b,fg] of points){
   const X=clamp(Math.floor(a*w),0,w-1),Y=clamp(Math.floor(b*h),0,h-1);
   for(let y=Math.max(0,Y-1);y<=Math.min(Y+1,h-1);y++)for(let x=Math.max(0,X-1);x<=Math.min(X+1,w-1);x++)
    selected[y*w+x]=fg&&pixels[(y*w+x)*4+3]>16?1:0
  }
  return {region:LocalCut.region(w,h,selected)}
 }
 // One permanent reference, two recent high-confidence appearances.
 // The recurrent sensory tensor never survives a disappearance.
 const width=448,height=256,stride=width*height;
 let encoder,decoder,writer,bank,sensory,mask,reference,last,lost,age,previous,view;
 function reset(){
  sensory=tensor(new Float32Array(stride),[1,1,256,16,28]);
  mask=tensor(new Float32Array(stride),[1,1,height,width])
 }
 function stack(entries,name){
  const {dims,data}=entries[0][name],shape=[...dims],plane=shape.at(-1)*shape.at(-2);
  shape.splice(-2,0,3);
  const out=new Float32Array(data.length*3);
  for(let i=0;i<3;i++){
   const src=entries[i][name].data;
   for(let j=0;j<src.length;j+=plane)out.set(src.subarray(j,j+plane),3*j+i*plane)
  }
  return tensor(out,shape)
 }
 function remember(memory){
  return {memory,keys:stack(memory,'key'),shrinks:stack(memory,'shrink'),
   values:stack(memory,'value'),objects:stack(memory,'summary')}
 }
 function describe(rgba,prob){
  const hist=new Float32Array(512);
  let area=0,sum=0,x=0,y=0,l=width,r=0,t=height,b=0;
  for(let i=0;i<stride;i++)if(prob[i]>.5){
   const u=i%width,v=Math.floor(i/width);
   l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
   x+=u;y+=v;area++;sum+=prob[i];
   hist[(rgba[4*i]>>5)*64+(rgba[4*i+1]>>5)*8+(rgba[4*i+2]>>5)]++
  }
  if(area)for(let k=0;k<hist.length;k++)hist[k]=Math.sqrt(hist[k]/area);
  return {area,hist,x:x/area,y:y/area,aspect:(r-l+1)/(b-t+1),score:sum/(area||1)}
 }
 function similarity(a,b){
  let common=0;
  for(let i=0;i<a.hist.length;i++)common+=a.hist[i]*b.hist[i];
  return common
 }
 function classify(current,prob){
  const {area,score,x,y}=current;
  const initial=similarity(reference,current),near=similarity(last,current);
  const scale=area/last.area,jump=Math.hypot(x-last.x,y-last.y)/Math.sqrt(last.area);
  let overlap=0;
  for(let i=0;i<stride;i++)if(prob[i]>.5&&previous[i]>.5)overlap++;
  const iou=overlap/(area+last.area-overlap);
  // An unrelated object can have high foreground probability by itself.
  // Skip memory writes on exceptional motion, heavy occlusion or ambiguity.
  if(area<Math.max(14,reference.area*.024)||area>stride*.94||score<.66||
    Math.max(initial,near)<.14||area>reference.area*18&&scale>2.8)return 'lost';
  if(lost){
   const ratio=current.aspect/reference.aspect;
   if(score<.8||initial<.33&&near<.53||area>reference.area*10||ratio<.26||ratio>3.9)return 'lost';
   return 'found'
  }
  if(!overlap&&(jump>2.6||near<.3)&&initial<.45)return 'lost';
  if(score<.89||iou<.32||scale<.55||scale>1.8||near<.51||initial<.29)return 'review';
  return 'auto'
 }
 // Joint upsampling guided by the current full-size RGB crop. Only refine
 // uncertain pixels. A flat foreground stays cheap and a thin edge stays local.
 function contour(prob,small,full,w,h){
  const selected=new Uint8Array(w*h);
  for(let y=0;y<view.h;y++)for(let x=0;x<view.w;x++){
   const k=(y+view.y)*w+x+view.x,u=(x+.5)*width/view.w-.5,v=(y+.5)*height/view.h-.5;
   const X=clamp(Math.round(u),0,width-1),Y=clamp(Math.round(v),0,height-1);
   const p=prob[Y*width+X];
   if(p<.025||p>.975){selected[k]=p>.5?1:0;continue}
   let a=0,b=0;
   for(let j=Math.max(0,Y-2);j<=Math.min(height-1,Y+2);j++)for(let i=Math.max(0,X-2);i<=Math.min(width-1,X+2);i++){
    const q=j*width+i;
    const d=(small[4*q]-full[4*k])**2+(small[4*q+1]-full[4*k+1])**2+(small[4*q+2]-full[4*k+2])**2;
    const weight=1/((1+d/1600)*(1+(u-i)**2+(v-j)**2));
    a+=weight*prob[q];b+=weight
   }
   selected[k]=a>b*.52?1:0
  }
  return LocalCut.region(w,h,selected).runs
 }
 // Keep a small distant player large enough for the encoder to see arms
 // and legs. Every emitted run still refers to the complete source canvas.
 function focus(runs,w,h){
  let l=w,r=0,t=h,b=0;
  for(let i=0;i<runs.length;i+=2){
   const a=runs[i],z=a+runs[i+1]-1;
   if(Math.floor(a/w)!==Math.floor(z/w))return {x:0,y:0,w,h};
   l=Math.min(l,a%w);r=Math.max(r,z%w);t=Math.min(t,Math.floor(a/w));b=Math.max(b,Math.floor(a/w))
  }
  const scale=clamp(Math.max(2.5*(r-l+1)/w,2.5*(b-t+1)/h),.6,1);
  const W=Math.round(w*scale),H=Math.round(h*scale);
  return {x:clamp(Math.round((r+l-W)/2),0,w-W),y:clamp(Math.round((b+t-H)/2),0,h-H),w:W,h:H}
 }
 function seedMask(large,small,runs,w,h){
  const alpha=large.createImageData(w,h);
  for(let i=0;i<runs.length;i+=2)alpha.data.fill(255,runs[i]*4,(runs[i]+runs[i+1])*4);
  large.putImageData(alpha,0,0);small.clearRect(0,0,width,height);
  small.drawImage(large.canvas,view.x,view.y,view.w,view.h,0,0,width,height);
  const seed=small.getImageData(0,0,width,height).data;
  for(let i=0;i<stride;i++)mask.data[i]=seed[i*4+3]/255
 }
 async function propagate({pixels,w,h,anchor,wide}){
  const large=canvas(w,h),small=canvas(width,height);
  if(anchor)view=wide?{x:0,y:0,w,h}:focus(anchor,w,h);
  large.putImageData(new ImageData(pixels,w,h),0,0);
  small.drawImage(large.canvas,view.x,view.y,view.w,view.h,0,0,width,height);
  const rgba=small.getImageData(0,0,width,height).data,input=new Float32Array(3*stride);
  for(let i=0;i<stride;i++)for(let c=0;c<3;c++)input[c*stride+i]=rgba[i*4+c]/255;
  const image=tensor(input,[1,3,height,width]);
  const {f8,f4,pix,key,shrink,select}=await encoder.run({image},['f8','f4','pix','key','shrink','select']);
  let state='anchor',current;
  if(anchor){
   reset();lost=age=0;
   seedMask(large,small,anchor,w,h);
   reference=current=describe(rgba,mask.data);
   if(reference.area<14||reference.area>stride*.94)throw Error('请先选出轮廓清晰、大小适中的人物')
  }else{
   const {keys,shrinks,values,objects}=bank;
   const {sense,prob}=await decoder.run({f8,f4,pix,key,select,keys,shrinks,values,objects,sensory,mask});
   current=describe(rgba,prob.data);
   state=classify(current,prob.data);
   if(state==='lost'){
    reset();lost++;
    if(view.w!==w){
     view={x:0,y:0,w,h};
     return propagate({pixels,w,h,wide:true})
    }
    return {state,score:0,runs:[]}
   }
   sensory=sense;mask=prob;lost=0;age++
  }
  if(anchor||state==='auto'&&age>=5){
   const {value,sense,summary}=await writer.run({image,pix,sensory,mask});
   sensory=sense;age=0;
   const entry={key,shrink,value,summary};
   bank=remember(anchor?[entry,entry,entry]:[bank.memory[0],bank.memory[2],entry])
  }
  last=current;previous=mask.data;
  const runs=anchor||contour(mask.data,rgba,pixels,w,h);
  if(!runs.length){reset();lost++;return {state:'lost',score:0,runs:[]}}
  if(view.w<w&&(Math.abs(current.x/width-.5)>.15||Math.abs(current.y/height-.5)>.16||current.area>stride*.16)){
   const next=focus(runs,w,h);
   if(next.x!==view.x||next.y!==view.y||next.w!==view.w){
    view=next;reset();seedMask(large,small,runs,w,h);
    previous=mask.data;
    last={...current,x:width/2,y:height/2}
   }
  }
  return {state,score:Math.round(100*current.score),runs}
 }
 self.onmessage=async({data})=>{
  try{
   if(data.subjectWasm){
    ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
    ort.env.wasm.wasmBinary=data.subjectWasm
    if(data.kind==='video'&&!data.cpu){
     const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'}).catch(()=>null);
     gpu=!!adapter&&!adapter.info?.isFallbackAdapter&&adapter.info?.architecture!=='swiftshader'
    }
   }
   if(data.clickNet)click=await load(data.clickNet);
   if(data.encodeNet){
    encoder=await load(data.encodeNet);writer=await load(data.storeNet);decoder=await load(data.segmentNet)
   }
   const output=data.kind==='click'?await interactive(data):await propagate(data);
   self.postMessage({...output,gpu})
  }catch(e){self.postMessage({error:String(e.message||e).slice(0,1000)})}
 }
}
