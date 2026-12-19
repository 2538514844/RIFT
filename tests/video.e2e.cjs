const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');

test('真实视频 · 读出画面中的帧号，跳转、连续播放、切点、缩略图与重开',async t=>{
 const {page,el,evaluate,click,load,add,save,key}=await editor(t);
 await add('clock.mov','clock.mp4','clock.webm');
 await evaluate(()=>{
  window.readNumber=image=>{
   const tiny=document.createElement('canvas'),ctx=tiny.getContext('2d',{willReadFrequently:true});
   tiny.width=384;tiny.height=216;ctx.drawImage(image,0,0,384,216);
   let number=0;
   for(let i=0;i<10;i++)if(ctx.getImageData(26+36*i,18,1,1).data[0]>130)number|=1<<i;
   return number
  };
  window.atFrame=async n=>{go(n);await previewFrames.ready();return [f,+canvas.dataset.frame,readNumber(canvas),$('frameError').textContent]}
 });
 const check=async(n,expected=n)=>{
  const data=await evaluate(n=>atFrame(n),n);
  assert.deepEqual(data,[n,n,expected,''])
 };
 for(let i=8;i<11;i++){
  await click('[data-asset="'+i+'"] .asset-info');await click('#startAsset');
  assert.equal(await evaluate(()=>span(doc)),360);
  for(const n of [0,1,2,5,45,46,44,117,284,285,286,287,288,289,359,180,4])await check(n);
  await page.waitForFunction(()=>all('.strip img').every(img=>img.dataset.frame&&img.complete));
  const strip=await evaluate(()=>all('.strip img').map(img=>[+img.dataset.frame,readNumber(img)]));
  assert.ok(strip.length>=10);
  for(const [a,b] of strip)assert.equal(a,b);
  assert.equal(await evaluate(async()=>{
   for(let i=0;i<150;i++)go((i*37)%360);
   go(77);await previewFrames.ready();return readNumber(canvas)
  }),77);
  await click('#play');await page.waitForFunction(()=>f>=100);await click('#play');
  assert.ok(await evaluate(async()=>{await previewFrames.ready();return readNumber(canvas)===f}));
  await el('#jumpFrame').fill('285');await key('Enter');
  assert.equal(await evaluate(async()=>{await previewFrames.ready();return readNumber(canvas)}),285);
  await check(150);await key('s');await check(149);await check(150);await check(151);
  assert.equal(await evaluate(()=>doc.clips[1].sourceIn),150);
  await key('Control+z');assert.equal(await evaluate(()=>doc.clips.length),1);
  if(i===8){
   await key('Control+z');assert.equal(await evaluate(()=>span(doc)),720);
   await key('Control+Shift+z');await check(150)
  }
 }
 await check(285);await key('s');
 const path=await save();
 await load(path);await check(284);await check(285);await check(359);
 await click('[data-asset="8"] .asset-info');await click('#appendAsset');
 await check(360,0);await check(361,1);await check(719,359);
 await click('#original');await check(716,356);
 await click('[data-mode="compare"]');await check(716,356);
 assert.ok(await el('#frameError').isHidden())
});

test('解码和关闭同时失败时预览队列仍可恢复，失效请求不覆盖新帧',async t=>{
 const {evaluate}=await editor(t);
 const result=await evaluate(async()=>{
  const factory=createFrameReader;
  try{
   const drawn=[],errors=[];
   let reads=0;
   createFrameReader=()=>({
    async read(){if(++reads===1)throw Error('模拟解码中断');return {number:reads}},
    async close(){throw Error('模拟清理失败')}
   });
   const queue=createPreviewQueue(err=>errors.push(err.message));
   const request=()=>queue.request([{}],frame=>drawn.push(frame.number),false);
   request();
   await queue.ready();
   request();request();
   await queue.ready();
   return {drawn,errors}
  }finally{createFrameReader=factory}
 });
 assert.deepEqual(result,{drawn:[3],errors:['模拟解码中断']})
});
