const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,shot}=require('./offline-check.cjs');
test('逐段手柄、多选、复制与本机预设，保存重开并对照无损输出',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,evaluate,click,load,save,key}=ui;
 const pts=()=>evaluate(()=>sel().keys.scale);
 await el('#pictureValue-anchorX').fill('246');await key('Enter');
 assert.equal(await evaluate(()=>sel().pose.anchorX),246);
 await click('[data-mode=motion]');
 const point=n=>'circle[data-p="'+n+'"]';
 const handle=(side,n)=>'circle[data-h="'+side+'"][data-index="'+n+'"]';
 async function drag(sel,dx,dy,cancel=false){
  await el(sel).scrollIntoViewIfNeeded();
  const r=await el(sel).boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+dx,y+dy,{steps:5});
  if(cancel)await key('Escape');
  await page.mouse.up()
 }
 await click(point(1));await el('#segmentMode').selectOption('hold');
 assert.equal(await evaluate(()=>at(sel(),'scale',58.8)),121);
 await el('#segmentMode').selectOption('over');await click('#linkHandles');
 const old=await pts();
 assert.ok(old[1][2].linked);
 await drag(handle('out',1),-8,20,true);assert.deepEqual(await pts(),old);
 await drag(handle('out',1),-8,20);
 const edited=await pts(),m=edited[1][2];
 assert.equal(m.mode,'bezier');
 assert.notDeepEqual(edited,old);
 assert.ok(Math.abs(m.in[1]+m.out[1])<1e-6);
 await click('#linkHandles');
 const before=await pts();await drag(handle('in',1),-4,9);
 assert.deepEqual((await pts())[1][2].out,before[1][2].out);
 assert.notDeepEqual((await pts())[1][2].in,before[1][2].in);
 await click('#curveCopy');await click(point(2));await click('#curvePaste');
 assert.equal((await pts())[2][2].mode,'bezier');
 await click(point(1));await el(point(2)).click({modifiers:['Shift']});
 assert.match(await el('#curveCount').innerText(),/2 点/);
 const a=await pts();await drag(point(1),15,13);
 const b=await pts();
 assert.ok(b[1][0]>a[1][0]&&b[1][1]<a[1][1]);
 assert.equal(b[1][0]-a[1][0],b[2][0]-a[2][0]);
 assert.ok(Math.abs((b[1][1]-a[1][1])-(b[2][1]-a[2][1]))<1e-6);
 assert.deepEqual(b[3],a[3]);await click('#undo');assert.deepEqual(await pts(),a);
 await click('#redo');assert.deepEqual(await pts(),b);
 await shot(ui,'.curve','s1-curve');
 await el('#curveScope').selectOption('axis');await click('#curveLibrary');
 await el('#curveName').fill('双击');await click('#curveSave');
 const project=await save(),now=await evaluate(()=>doc);
 await page.reload();await click('[data-mode=motion]');
 await click('#curveLibrary');await click('[data-curve="0"]');assert.deepEqual(await pts(),b);
 await load(project);assert.deepEqual(await evaluate(()=>doc),now);
 await compare(ui,269)
});
