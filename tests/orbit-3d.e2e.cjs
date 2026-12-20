const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {write}=require('./subject-card.cjs');
const {shot,compare,local}=require('./offline-check.cjs');
async function enter(ui,title){
 const {add,click,el}=ui;
 write('block');await add('block.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('[data-tab="text"]');await el('#caption').fill(title);await click('#setTitle');
 await click('[data-part="t"]');await click('#quickOrbit')
}
test('从无蒙版标题框选绑定，遮挡只覆盖人体轮廓，三维变形和字厚可撤销并导出',async t=>{
 const ui=await editor(t,1540,960);
 const {page,el,evaluate,click,save,load,key}=ui;
 await enter(ui,'H');
 const num=async(k,v)=>{await el('#type-'+k).fill(''+v);await key('Enter')};
 assert.equal(await el('#type-layout').inputValue(),'orbit');
 assert.match(await el('#orbitHint').innerText(),/未绑定/);
 await num('tilt',0);await num('radiusX',580);await num('radiusY',420);await num('size',206);
 await num('angle',270);await num('speed',0);
 const old=await evaluate(()=>doc);
 await click('#orbitBox');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
 const b=await el('#penCanvas').boundingBox();
 const pt=(x,y)=>[b.x+b.width*x,b.y+b.height*y];
 await page.mouse.move(...pt(.34,.04));await page.mouse.down();await page.mouse.move(...pt(.66,.97),{steps:7});await page.mouse.up();
 await click('#penApply');
 const subject=await evaluate(()=>doc.parts.at(-1)?.lane);
 assert.ok(subject);assert.equal(await el('#type-subject').inputValue(),subject);
 assert.equal(await evaluate(()=>doc.clips[0].mask),undefined);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),old);await key('Control+Shift+z');
 const count=async()=>evaluate(async()=>{
  await previewFrames.ready();
  const data=g.getImageData(500,449,920,175).data;
  let left=0,center=0,right=0;
  for(let i=0;i<data.length;i+=4)if(data[i]>210&&data[i+1]>210&&data[i+2]>210){
   const x=(i/4)%920+500;
   if(x<720)left++;else if(x>=1205)right++;else center++
  }
  return [left,center,right]
 });
 assert.deepEqual(await count(),[0,0,0]);
 await num('angle',90);const near=await count();assert.ok(near[1]>3000);
 await num('angle',241);const partial=await count();
 t.diagnostic('近侧、跨主体左缘 '+near.join('/')+' · '+partial.join('/'));
 assert.ok(partial[0]>500&&partial[1]===0&&partial[2]===0);
 await el('#type-subject').selectOption('');
 const unbound=await count();assert.ok(unbound[0]>500&&unbound[1]>500);
 await click('#orbitExisting');assert.deepEqual(await count(),partial);
 await el('#caption').fill('RIFT  •  IMPACT  •  RIFT  •  ');await click('#setTitle');
 await click('#typeSquare');await num('size',145);await num('tilt',19);await num('speed',180);
 await num('thickness',32);await num('height',135);await num('wave',42);await num('arc',328);
 await el('#orbitBack').check();await el('#orbitSide').fill('#cc4721');
 const drag=async cancel=>{
  await el('#orbitShape').scrollIntoViewIfNeeded();
  const c=await el('#orbitShape [data-radius="0"]').boundingBox();
  await page.mouse.move(c.x+c.width/2,c.y+c.height/2);await page.mouse.down();
  assert.ok(await evaluate(()=>OrbitUI.dragging));
  await page.mouse.move(c.x-24,c.y+c.height/2,{steps:5});if(cancel)await key('Escape');await page.mouse.up()
 };
 const before=await evaluate(()=>doc);
 await drag(true);assert.deepEqual(await evaluate(()=>doc),before);
 await drag(false);
 const shape=await evaluate(()=>doc.clips[0].typography.orbit3D);
 assert.ok(shape.radii[0]<.95);assert.equal(shape.thickness,32);assert.equal(shape.height,135);assert.equal(shape.side,'#cc4721');
 assert.equal(shape.readBack,true);assert.equal(shape.wave,42);assert.equal(shape.power,5);
 await el('#orbitShape').scrollIntoViewIfNeeded();await shot(ui,'.right','a5-editor');
 if(process.env.RIFT_CHECK_IMAGES){
  const preview=await evaluate(async()=>{
   const out=new OffscreenCanvas(960,540).getContext('2d');
   for(const [i,t] of [0,6,12,17].entries()){go(t);await previewFrames.ready();out.drawImage(canvas,480*(i%2),270*(i>>1),480,270)}
   const jpeg=await out.canvas.convertToBlob({type:'image/jpeg',quality:.87});
   return new Uint8Array(await jpeg.arrayBuffer()).toBase64()
  });
  fs.writeFileSync(local('a5-orbit.jpg'),Buffer.from(preview,'base64'))
 }
 const path=await save(),expected=await evaluate(()=>doc);await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,12)
});
test('三维字形同一个字跨越深度面时两个半区都可见，侧面有实体像素，旧版可升级',async t=>{
 const ui=await editor(t);
 const {evaluate,click}=ui;
 const result=await evaluate(()=>{
  const style={...Typography.create(),angle:0,speed:0,size:250,layout:'orbit',radiusX:460,radiusY:440,tilt:55,
   shadowAlpha:0,orbit3D:{...Orbit3D.create(),thickness:50,side:'#ff0000'}};
  const source={title:'H',typography:style};
  const c=new OffscreenCanvas(960,540).getContext('2d',{willReadFrequently:true});
  const counts=half=>{
   c.clearRect(0,0,960,540);TypeRender.draw(c,{lane:'t',source,start:0,half},0);
   const img=c.getImageData(0,0,960,540).data;let n=0,red=0;
   for(let i=0;i<img.length;i+=4)if(img[i+3]>100){n++;if(img[i]>220&&img[i+1]<10)red++}
   return [n,red]
  };
  const out=[counts('front'),counts('back'),counts()];
  delete style.orbit3D;
  doc=EditModel.style(doc,{lane:'t',id:1},style).doc;go(0);render();
  return out
 });
 t.diagnostic('同一字形前、后、全部与侧面像素 '+JSON.stringify(result));
 assert.ok(result[0][0]>100&&result[1][0]>100&&result[2][1]>100);
 await click('[data-part="t"][data-id="1"]');await click('#typeBlock summary');await click('#upgradeOrbit');
 assert.equal(await evaluate(()=>doc.clips[0].typography.orbit3D.v),1)
});
