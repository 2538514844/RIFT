// Pixels outside a source matte must not participate in texture filtering.
const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {lossless,rgb,preview}=require('./offline-check.cjs');
const {file,run}=require('./fixtures.cjs');

test('连续蒙版 · 复用源图缓冲且不残留上一帧，画布失效时报错并可重试',async t=>{
 const ui=await editor(t);
 const info=await ui.evaluate(()=>{
  const w=256,h=128,box={x:w/2,y:h/2,w,h,rot:0,opacity:100};
  const src=new OffscreenCanvas(w,h).getContext('2d');
  src.fillStyle='white';src.fillRect(0,0,w,h);
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const proto=Object.getPrototypeOf(src),put=proto.putImageData,lost=proto.isContextLost;
  const stores=new Set(),buffers=new Set(),dropped=new Set();
  let fail=false,caught=false;
  proto.putImageData=function(image,...rest){
   stores.add(this);buffers.add(image);if(fail)dropped.add(this);
   return put.call(this,image,...rest)
  };
  proto.isContextLost=function(){return dropped.has(this)||lost.call(this)};
  function draw(n){
   const alpha=new Uint8Array(w*h),index=18*w+n;
   alpha[index]=n%3===0?0:173;
   const mask={...MaskModel.create('polygon'),region:{w,h,alpha:VideoMatte.packAlpha(alpha)}};
   ctx.clearRect(0,0,w,h);
   Composite.paint(ctx,src.canvas,box,[{mask,box:MaskModel.box(mask,box)}],[],{});
   const px=ctx.getImageData(0,18,w,1).data;
   for(let j=0;j<w;j++)if(px[4*j+3]!==alpha[18*w+j])throw Error('逐帧透明度错误 '+n)
  }
  try{
   for(let i=0;i<42;i++)draw(i);
   const before=[stores.size,buffers.size];
   fail=true;
   try{draw(43)}catch(e){if(!e.message.includes('抠像画布不可用'))throw e;caught=true}
   fail=false;draw(44);
   return {before,caught,replaced:stores.size}
  }finally{proto.putImageData=put;proto.isContextLost=lost}
 });
 assert.deepEqual(info,{before:[1,1],caught:true,replaced:2})
});

test('连续读取超过百次后 · 同一幅缩放背景和旋转硬边仍与首帧及 MOV 一致',async t=>{
 const ui=await editor(t);
 const drift=await ui.evaluate(async()=>{
  const c=newPicture(1,doc.clips[0].id);
  const project={schema:'rift-ui/0.6-edit',fps:30,clips:[{...c,d:3,pose:{rot:17,scale:95}}],marks:[],mute:false,hide:{},lock:{}};
  if(!validate(project,ProjectFile.describe(pool)))throw Error('工程无效');
  mutate(()=>{doc=project;f=0},'v');await previewFrames.ready();
  const first=g.getImageData(0,0,1920,1080).data;
  for(let n=0;n<108;n++){
   // Keep the 2x scene unchanged. Chromium may change the readback
   // canvas' sampling backend after enough consecutive reads.
   const surface=renderSurfaces.get(g);
   g.save();g.imageSmoothingQuality='high';
   g.drawImage(surface,0,0,1920,1080);g.restore();
   g.getImageData(0,0,1920,1080)
  }
  go(1);await previewFrames.ready();
  const last=g.getImageData(0,0,1920,1080).data;
  let count=0,max=0;
  for(let i=0;i<first.length;i++){
   const d=Math.abs(first[i]-last[i]);
   if(d)count++;
   max=Math.max(max,d)
  }
  return {count,max}
 });
 assert.deepEqual(drift,{count:0,max:0});
 const ref=await preview(ui,1);
 const out=await lossless(ui,0,1,false);
 const decoded=run(['-xerror','-i',out,'-an',...rgb]);
 assert.ok(decoded.equals(Buffer.concat([ref,ref])))
});

test('透明区换色 · 精确蒙版在源尺寸、缩放、旋转、反选及镜像下保持像素一致',async t=>{
 const ui=await editor(t);
 const samples=await ui.evaluate(()=>{
  const w=192,h=108;
  const src=inv=>{
   const codes=new Uint8Array(w*h),sources=[];
   for(let j=0;j<2;j++){
    const c=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    const frame=c.createImageData(w,h);
    for(let i=0;i<codes.length;i++){
     const x=i%w,y=Math.floor(i/w);
     let alpha=0;
     if((x>=52&&x<140&&y>=20&&y<88)&&!(x>60&&x<73&&y>40&&y<50))alpha=255;
     if(x===51&&y>=21&&y<80)alpha=110;
     if(x===22+y&&y>7&&y<40)alpha=255;
     if(x>=92&&x<100&&y>=30&&y<38)alpha=128;
     codes[i]=inv?255-alpha:alpha;
     frame.data.set(alpha?[200,90,35,x>=92&&x<100&&y>=30&&y<38?128:255]:j?[244,10,37,255]:[12,203,205,255],i*4)
    }
    c.putImageData(frame,0,0);sources.push(c.canvas)
   }
   const mask={...MaskModel.create('polygon'),invert:inv,region:{w,h,alpha:VideoMatte.packAlpha(codes)}};
   return {mask,sources}
  };
  const ctx=new OffscreenCanvas(420,244).getContext('2d',{willReadFrequently:true}),rows=[];
  for(const inv of [false,true]){
   const {mask,sources}=src(inv);
   for(const [x,s,rot] of [[0,1,0],[.5,1,0],[0,.54,0],[.23,1.56,0],[0,.93,27],[.5,1.15,-41]]){
    const rect={x:210+x,y:122,w:w*s,h:h*s,rot,flipX:rot<0,opacity:100};
    const draw=img=>{
     ctx.clearRect(0,0,420,244);
     Composite.paint(ctx,img,rect,[{mask,box:MaskModel.box(mask,rect)}],[],{});
     return ctx.getImageData(0,0,420,244).data
    };
    const [a,b]=sources.map(draw);
    let count=0,max=0,visible=0,alpha=0;
    for(let i=0;i<a.length;i+=4){
     if(a[i+3]!==b[i+3])alpha++;
     if(!a[i+3]&&!b[i+3])continue;
     visible++;
     const diff=Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));
     if(diff)count++;
     max=Math.max(max,diff)
    }
    if(!x&&s===1&&!rot){
     const at=(x,y)=>a[4*((68+y)*420+x+114)+3];
     if(at(95,33)!==64||at(52,55)!==255||at(51,55)!==110||at(50,55)!==0||at(32,10)!==255)
      throw Error('源图透明度或一像素细线错误')
    }
    rows.push({inv,x,s,rot,visible,count,max,alpha})
   }
  }
  return rows
 });
 t.diagnostic(JSON.stringify(samples));
 for(const row of samples){
  assert.ok(row.visible>1000);
  assert.equal(row.alpha,0);
  assert.equal(row.count,0,JSON.stringify(row))
 }
});

test('透明区换色 · 工程静图、动态源帧、描边发光、手势草稿和两帧真实无损输出',async t=>{
 const ui=await editor(t,1366,800);
 const {evaluate,jump}=ui;
 const checks=await evaluate(async()=>{
  const w=384,h=216,area=new Uint8Array(w*h),art=[];
  for(let n=0;n<2;n++){
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
   const c=canvas.getContext('2d');
   c.fillStyle=n?'#f9005d':'#07ff88';c.fillRect(0,0,w,h);
   c.fillStyle='#ffbb30';c.fillRect(112,38,160,140);c.fillRect(89,83,23,1);
   for(let y=38;y<178;y++)area.fill(255,y*w+112,y*w+272);
   area.fill(255,83*w+89,83*w+112);
   art.push(await MediaFiles.image('测试图'+n,canvas.toDataURL()))
  }
  pool.push(...art);
  const a=VideoMatte.packAlpha(area),region={w,h,alpha:a};
  const track={v:3,w,h,samples:[[0,'anchor',100,a]]};
  track.refine=MatteRecipe.start(track);
  const mask={...MaskModel.create('polygon'),region,track};
  const c0=newPicture(8,doc.clips[0].id);
  const props={...c0,d:3,mask,pose:{rot:23,x:.45,scale:69}};
  const base={schema:'rift-ui/0.6-edit',fps:30,clips:[props],marks:[],mute:false,hide:{},lock:{}};
  const tests=[];
  for(const mode of ['video','gesture','still','effect']){
   const documentCopy=structuredClone(base);
   const v=mode==='video';
   if(v){
    const t=documentCopy.clips[0].mask.track;
    t.samples.push([1,'auto',96,a]);t.refine.frames.push(VideoMatte.plainFrame(t.samples[1]))
   }
   if(mode==='effect'){
    const outline=SceneFX.create('outline'),glow=SceneFX.create('outer');
    outline.params.width=11;glow.params.radius=38;
    documentCopy.clips[0].mix={effects:[outline,glow]};
    if(!SceneFX.validSource(documentCopy.clips[0],documentCopy))throw Error('特效参数无效')
   }
   const out=new OffscreenCanvas(1920,1080).getContext('2d',{willReadFrequently:true});
   const pair=art.map((image,i)=>{
    const entries=pool.slice();
    entries[8]=v?{kind:'video',fps:30,width:w,height:h,nativeFrames:2}:image;
    if(v){documentCopy.clips[0].sourceIn=i;documentCopy.clips[0].d=1}
    drawFrame(out,documentCopy,0,entries,null,false,{main:image.img},mode==='gesture');
    return out.getImageData(0,0,1920,1080).data
   });
   let diff=0,subject=0;
   for(let i=0;i<pair[0].length;i+=4){
    if(pair[0][i]>185&&pair[0][i+1]>130)subject++;
    if(pair[0][i]!==pair[1][i]||pair[0][i+1]!==pair[1][i+1]||pair[0][i+2]!==pair[1][i+2])diff++
   }
   tests.push({mode,diff,subject})
  }
  const twin=structuredClone(props);twin.id=doc.clips[1].id;twin.asset=9;
  const picture={...base,clips:[props,twin]};
  if(!validate(picture,ProjectFile.describe(pool)))throw Error('工程无效');
  mutate(()=>{doc=picture},'v');return tests
 });
 t.diagnostic(JSON.stringify(checks));
 for(const row of checks){assert.ok(row.subject>10000);assert.equal(row.diff,0,row.mode)}
 await jump(2);
 const ref=await preview(ui,2),second=await preview(ui,3);
 assert.equal(Buffer.compare(ref,second),0);
 const file=await lossless(ui,2,3,false);
 const decoded=run(['-xerror','-i',file,'-an',...rgb]);
 assert.equal(decoded.length,ref.length*2);
 assert.equal(Buffer.compare(ref,decoded.subarray(0,ref.length)),0);
 assert.equal(Buffer.compare(ref,decoded.subarray(ref.length)),0)
});

test('原片一比一 · 像素硬边、单像素武器和半透明像素在场景合成后保持原始覆盖',async t=>{
 const ui=await editor(t);
 const samples=await ui.evaluate(()=>{
  const w=1920,h=1080,y=530,block=new Uint8Array(w*h);
  for(let n=y-10;n<y+10;n++)block.set([255,0,0,128,255,255,255],n*w+102);
  const c=new OffscreenCanvas(w,h).getContext('2d');
  c.fillStyle='#fff';c.fillRect(0,0,w,h);
  const region={w,h,alpha:VideoMatte.packAlpha(block)};
  const asset={kind:'video',fps:30,width:w,height:h,nativeFrames:4};
  const main={...doc.clips[0],asset:8,keys:{},title:'',fx:'',sourceIn:0,d:4,mask:{...MaskModel.create('polygon'),region}};
  const out=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const project={...doc,clips:[main],marks:[],hide:{}};
  const result=[];
  for(const mix of [undefined,{effects:[]}]){
   main.mix=mix;
   drawFrame(out,project,0,[...pool,asset],null,false,{main:c.canvas});
   result.push(Array.from(out.getImageData(100,y,11,1).data).filter((_,i)=>!(i%4)))
  }
  return result
 });
 t.diagnostic(JSON.stringify(samples));
 for(const row of samples)assert.deepEqual(row,[9,9,255,9,9,132,255,255,255,9,9])
});

test('原片视频 · 先解码透明区交替红绿的无损 RGB，再验证播放、拖动、暂停、旋转与导出',async t=>{
 const w=1920,h=1080,stride=w*h*3,name='matte-hidden-rgb.mp4';
 const frames=Buffer.alloc(stride*4);
 for(let i=0;i<4;i++){
  const rgb=frames.subarray(i*stride,(i+1)*stride);
  rgb.fill(i%2?Buffer.from([220,4,50]):Buffer.from([0,240,100]));
  for(let y=403;y<670;y++)rgb.fill(Buffer.from([228,142,21]),3*(w*y+791),3*(w*y+1127))
 }
 run(['-f','rawvideo','-s','1920x1080','-pix_fmt','rgb24','-framerate','30','-i','pipe:0',
  '-an','-vcodec','libx264rgb','-crf','0','-g','1',file(name)],frames);
 const ui=await editor(t);
 await ui.add(name);await ui.click('[data-asset="8"] .asset-info');await ui.click('#startAsset');
 const info=await ui.evaluate(async()=>{
  const w=1920,h=1080,area=new Uint8Array(w*h);
  for(let y=403;y<670;y++)area.fill(255,w*y+791,w*y+1127);
  const a=VideoMatte.packAlpha(area),region={w,h,alpha:a};
  const track={v:3,w,h,samples:[0,1,2,3].map(n=>[n,n?'auto':'anchor',100,a])};
  track.refine=MatteRecipe.start(track);
  const mask={...MaskModel.create('polygon'),region,track};
  mutate(()=>{doc.schema='rift-ui/0.6-edit';Object.assign(doc.clips[0],{mask,pose:{rot:31,scale:57}})},'v');
  await previewFrames.ready();
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const reader=createPreviewQueue(e=>{throw e});
  let prior,diff=0;
  const sizes=[],colors=[];
  for(const n of [0,1,2,3]){
   reader.request(videoSources(doc,n,pool),q=>{
    sizes.push(q.main.width);
    colors.push(q.main.getContext('2d').getImageData(20,20,1,1).data[0]);
    drawFrame(ctx,doc,n,pool,null,false,q,true);
    const data=ctx.getImageData(0,0,w,h).data;
    if(prior)for(let k=0;k<data.length;k++)if(data[k]!==prior[k])diff++;
    prior=data
   },true,true);
   await reader.ready()
  }
  reader.request([],()=>{},false);await reader.ready();
  return {sizes,colors,diff}
 });
 assert.deepEqual(info.sizes,[1920,1920,1920,1920]);
 assert.ok(info.colors[1]-info.colors[0]>175);
 assert.equal(info.diff,0);
 const ref=await preview(ui,0);
 assert.ok(ref.includes(228));
 const movie=await lossless(ui,0,3,false),result=run(['-xerror','-i',movie,'-an',...rgb]);
 assert.equal(result.length,4*stride);
 for(let i=0;i<4;i++)assert.ok(ref.equals(result.subarray(i*stride,(i+1)*stride)),'导出第 '+i+' 帧')
});
