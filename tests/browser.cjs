const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {file}=require('./fixtures.cjs');

async function editor(t,width=1366,height=768){
 const browser=await chromium.launch(process.env.RIFT_BROWSER?{executablePath:process.env.RIFT_BROWSER}:{channel:'chrome'});
 const page=await browser.newPage({offline:true,viewport:{width,height}});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 t.after(async()=>{await browser.close();assert.deepEqual(errors,[])});
 page.setDefaultTimeout(10000);
 const el=s=>page.locator(s).first(),click=s=>el(s).click();
 const evaluate=(fn,arg)=>page.evaluate(fn,arg),key=v=>page.keyboard.press(v);
 const ready=()=>page.waitForFunction(()=>!mediaJob);
 const load=async path=>{
  await click('#projectMenu');await el('#load').setInputFiles(path);await ready()
 };
 const add=async(...names)=>{
  await el('#files').setInputFiles(names.map(file));await ready();
  if(await el('#mediaDone').isVisible())throw new Error(await el('#dialog').innerText())
 };
 const save=async()=>{
  const [d]=await Promise.all([page.waitForEvent('download'),key('Control+s')]);
  return d.path()
 };
 await page.goto(pathToFileURL(resolve(__dirname,'../RIFT.html')).href);
 const drag=async(selector,frames,options={})=>{
  const box=await el(selector).boundingBox(),rect=await el('#tracks').boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  const duration=await evaluate(()=>span(doc));
  for(const name of options.keys||[])await page.keyboard.down(name);
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+rect.width*frames/duration,y,{steps:8});
  if(options.cancel)await key('Escape');
  await page.mouse.up();
  for(const name of options.keys||[])await page.keyboard.up(name)
 };
 const jump=async frame=>{await el('#jumpFrame').fill(String(frame));await key('Enter');await evaluate(()=>previewFrames.ready())};
 return {page,el,click,evaluate,key,ready,load,add,save,drag,jump}
}
module.exports={editor};
