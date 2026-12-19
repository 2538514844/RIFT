const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,local}=require('./offline-check.cjs');
const {write}=require('./subject-card.cjs');
const fs=require('node:fs');
async function contact(ui,frames,name){
 if(!process.env.RIFT_CHECK_IMAGES)return;
 const url=await ui.evaluate(async frames=>{
  const c=document.createElement('canvas');c.width=960;c.height=540;
  const g=c.getContext('2d');
  for(const [i,n] of frames.entries()){
   go(n);await previewFrames.ready();g.drawImage(canvas,480*(i%2),270*Math.floor(i/2),480,270)
  }
  return c.toDataURL('image/jpeg',.84)
 },frames);
 fs.writeFileSync(local(name+'.jpg'),Buffer.from(url.split(',')[1],'base64'))
}
async function style(ui){
 const {el,click,key}=ui;
 if(!await el('#typeBlock').evaluate(e=>e.open))await click('#typeBlock summary');
 return {
  set:async(k,v)=>{await el('#'+k).fill(''+v);await key('Enter')},
  select:(k,v)=>el('#type-'+k).selectOption(v),
  tab:k=>click('[data-type-tab="'+k+'"]')
 }
}
test('字体、逐字、路径和空间面片在保存重开后可继续修改并导出',async t=>{
 const ui=await editor(t,1480,930);
 const {page,el,evaluate,click,save,load}=ui;
 await click('[data-part="t"][data-id="1"]');
 const s=await style(ui);
 await s.tab('paint');await s.set('type-font','Georgia');await s.set('type-spacing',20);await s.set('type-stroke',4);
 await s.set('type-shadowX',12);await s.set('type-shadowAlpha',80);await s.set('type-size',116);
 await s.tab('animation');await s.select('entrance','pop');await s.select('character','1');
 await s.set('glyph-rot',17);await s.set('glyph-y',-55);
 await s.tab('layout');await s.select('layout','path');
 const node=await el('#typePath [data-node="1"]').boundingBox();
 const x=node.x+node.width/2,y=node.y+node.height/2;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+18,y+35,{steps:5});await page.mouse.up();
 await s.tab('space');await s.set('type-ry',24);await s.set('type-ax',110);await s.set('type-depth',115);
 const o=await evaluate(()=>doc.clips[0].typography);
 assert.equal(o.chars[1].rot,17);assert.equal(o.chars[1].y,-55);assert.notEqual(o.path[1][1],-390);
 assert.equal(o.font,'Georgia');assert.equal(o.spacing,20);assert.equal(o.stroke,4);assert.equal(o.depth,115);
 await evaluate(()=>{
  const e=SceneFX.create('space');Object.assign(e.params,{rx:17,ry:-25,rz:7,depth:-120,ax:200,ay:30,az:19});
  doc=EditModel.compose(doc,{lane:'v',id:1},{effects:[e]}).doc;go(22);render()
 });
 await contact(ui,[3,7,12,22],'s6-path');
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,22)
});
test('椭圆和圆形文字以蒙版主体为中心，后半遮挡、前半显示、移动后中心跟随',async t=>{
 const ui=await editor(t,1450,900);
 const {page,el,click,add,evaluate,save,load}=ui;
 write('block');await add('block.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{
  const c=doc.clips[0];
  const subject=EditModel.duplicate(doc,{lane:'v',id:c.id},LaneUI.layout());
  const m=subject.item.source;m.mask={...MaskModel.create('polygon'),points:[[.42,.09],[.58,.09],[.58,.37],[.627,.37],[.627,.65],[.583,.65],[.583,.91],[.514,.91],[.514,.7],[.486,.7],[.486,.91],[.407,.91],[.407,.65],[.375,.65],[.375,.37],[.42,.37]]};
  const bg=SceneFX.create('fill');bg.params.color='#122031';
  doc=EditModel.compose(subject.doc,{lane:'v',id:c.id},{effects:[bg]}).doc;
  doc.clips[0].title='M';render()
 });
 await click('[data-part="t"]');const s=await style(ui);
 await s.select('layout','orbit');const lane=await evaluate(()=>doc.parts.at(-1).lane);
 await s.select('subject',lane);await s.set('type-radiusX',410);await click('#typeCircle');
 assert.equal(+await el('#type-radiusY').inputValue(),410);
 await click('#typeEllipse');await s.set('type-tilt',0);await s.set('type-angle',90);await s.set('type-speed',180);
 const count=async(frame,x)=>evaluate(async([n,x])=>{
  go(n);await previewFrames.ready();
  const data=g.getImageData(x-68,480,136,120).data;let count=0;
  for(let i=0;i<data.length;i+=4)if(data[i]>220&&data[i+1]>220&&data[i+2]>220)count++;
  return count
 },[frame,x]);
 const front=await count(0,960),back=await count(30,960);
 assert.ok(front>1000&&back===0,'front '+front+' / back '+back);t.diagnostic('front/back '+front+'/'+back);
 await evaluate(()=>{doc.parts.at(-1).pose.x=260;render()});
 assert.ok(await count(0,1220)>1000);assert.equal(await count(0,960),0);assert.equal(await count(30,1220),0);
 await s.select('direction','-1');await s.set('type-tilt',23);await s.set('type-radiusX',550);await s.set('type-radiusY',380);
 await evaluate(()=>{doc.clips[0].title='R I F T   •   I M P A C T   •   ';doc.parts.at(-1).pose.x=0;render()});
 await contact(ui,[0,8,15,23],'s6-orbit');
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,14)
});
