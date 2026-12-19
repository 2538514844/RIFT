const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {run,file,frameNumber}=require('./fixtures.cjs');
const {compare,local,lossless,rgb}=require('./offline-check.cjs');
function chart(){
 const w=1920,h=1080,buf=Buffer.alloc(w*h*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*3;
  if((Math.abs(x-960)<8&&Math.abs(y-540)<170)||Math.abs(y-200)<6||Math.abs(x-550)<6||Math.abs(y-840)<6)buf.fill(255,i,i+3);
  if(x<=30||x>=w-30)buf.set([244,55,88],i)
 }
 run(['-f','rawvideo','-s','1920x1080','-pix_fmt','rgb24','-i','pipe:0','-frames:v','1',file('chart.png')],buf)
}
test('轨迹采样的方向、快门、强度、种子及镜像边界，组镜头无损导出',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,evaluate,click,add,save,load,key}=ui;
 chart();await add('chart.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('#addLane');await click('#newAdjustment');
 const effect=async kind=>{await el('#effectType').selectOption(kind);await click('#addEffect')};
 const set=async(k,v)=>{await el('#fxValue-'+k).fill(''+v);await key('Enter')};
 const seek=n=>evaluate(n=>go(n),n);
 await effect('camera');await set('x',-400);await click('[data-fxkey="x"]');await seek(8);await set('x',400);
 await seek(4);
 const profile=()=>evaluate(()=>{
  const data=g.getImageData(790,300,340,480).data;
  const row=y=>Array.from({length:340},(_,x)=>data[(y*340+x)*4]);
  const w=y=>row(y).filter(v=>v>4).length;
  return {w:w(240),above:w(20),below:w(465),peak:Math.max(...row(240)),sum:row(240).reduce((a,b)=>a+b)}
 });
 const still=await profile();assert.equal(still.w,15);
 await effect('motion');await set('samples',15);await set('shutter',360);
 const moving=await profile();
 assert.ok(moving.w>100&&moving.w<120);assert.equal(moving.above+moving.below,0);
 assert.ok(moving.peak<90&&Math.abs(moving.sum-still.sum)<still.sum*.1);
 t.diagnostic(JSON.stringify({still,moving}));
 await set('strength',0);assert.deepEqual(await profile(),still);
 await set('strength',100);await set('shutter',180);
 assert.ok((await profile()).w<80);
 await seek(5);
 const edge=await evaluate(()=>[...g.getImageData(93,490,1,1).data]);assert.ok(edge[0]>100&&edge[1]<70);
 await effect('shake');await set('seed',56);await set('frequency',8);await set('rot',6);
 const sig=()=>evaluate(()=>{
  const a=g.getImageData(120,100,300,200).data;let s=0;
  for(let i=0;i<a.length;i+=16)s=(s+a[i]*i)%2147483647;
  return s
 });
 const first=await sig();await seek(10);await seek(5);assert.equal(await sig(),first);
 await set('seed',57);assert.notEqual(await sig(),first);
 await effect('impact');await set('bounce',80);
 await effect('rgb');await set('distance',18);
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,4)
});
test('方向、径向、缩放、鱼眼、局部扭曲采样参考图与静止轨迹',async t=>{
 const ui=await editor(t),{evaluate,click,add}=ui;
 chart();await add('chart.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 const data=await evaluate(()=>{
  const target=document.createElement('canvas');target.width=960;target.height=360;
  const ctx=target.getContext('2d'),out=[];
  for(const [i,kind] of ['motion','direction','radial','zoomBlur','fisheye','warp'].entries()){
   const effect=SceneFX.create(kind);
   if(kind==='warp')effect.params.radius=730;
   if(kind==='radial')effect.params.angle=30;
   if(kind==='zoomBlur')effect.params.distance=46;
   if(kind==='fisheye')effect.params.power=95;
   const project=EditModel.compose(doc,{lane:'v',id:1},{effects:[effect]}).doc;
   drawFrame(g,project,19,pool);
   const p=g.getImageData(0,0,1920,1080).data;
   let changed=0;for(let i=0;i<p.length;i+=4)if(p[i]>3&&p[i]<232)changed++;
   out.push(changed);ctx.drawImage(canvas,i%3*320,Math.floor(i/3)*180,320,180)
  }
  return {out,url:target.toDataURL('image/jpeg',.84)}
 });
 if(process.env.RIFT_CHECK_IMAGES)require('node:fs').writeFileSync(local('s5-blur.jpg'),Buffer.from(data.url.split(',')[1],'base64'));
 t.diagnostic('intermediate pixels '+data.out);
 assert.ok(data.out[0]<50);assert.ok(data.out.slice(1).every(n=>n>500));
});
test('残影按更早的真实视频源帧解码，跳帧与区间导出不依赖缓存',async t=>{
 const ui=await editor(t),{evaluate,click,add,jump}=ui;
 await add('clock.mov');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{
  const e=SceneFX.create('echo');Object.assign(e.params,{count:1,step:7,amount:100});
  doc=EditModel.compose(doc,{lane:'v',id:1},{effects:[e]}).doc;render()
 });
 const check=async(n,want)=>{
  await jump(n);
  const number=await evaluate(()=>{
   let result=0;
   for(let i=0;i<10;i++)if(g.getImageData((26+i*36)*5,90,1,1).data[0]>130)result|=1<<i;
   return result
  });
  assert.equal(number,want)
 };
 for(const [n,want] of [[2,2],[114,107],[88,81],[114,107]])await check(n,want);
 const path=await lossless(ui,114,115,false);
 const decoded=run(['-i',path,'-an','-vf','scale=384:216',...rgb]);
 assert.equal(frameNumber(decoded),107);assert.equal(frameNumber(decoded,384,216,384*216*3),108);
 await evaluate(()=>{
  const e=doc.clips[0].mix.effects.pop();
  doc=EditModel.adjustment(doc,LaneUI.layout(),0,200).doc;doc.parts.at(-1).mix.effects.push(e);render()
 });
 await check(92,85);await compare(ui,92)
});
