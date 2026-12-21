const assert=require('node:assert/strict');
const {run}=require('./fixtures.cjs');
const {mkdirSync}=require('node:fs');
const {resolve}=require('node:path');
const local=name=>resolve(__dirname,'../node_modules/verify',name);
const rgb=['-vsync','0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'];
async function preview(ui,frame){
 await ui.jump(frame);
 const png=await ui.evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
 return run(['-i','pipe:0',...rgb],Buffer.from(png.split(',')[1],'base64'))
}
async function lossless(ui,start,end=start,withAudio=true,timeout=90000){
 const {page,el,click}=ui;
 await click('#export');
 await el('#movieQuality').selectOption('lossless');
 await el('#movieRange').selectOption('custom');
 await el('#movieFrom').fill(String(start));await el('#movieThrough').fill(String(end));
 if(!withAudio)await el('#movieAudio').uncheck();
 const [d]=await Promise.all([page.waitForEvent('download',{timeout}),click('#makeMovie')]);
 assert.match(d.suggestedFilename(),/\.mov$/);
 return d.path()
}
async function compare(ui,frame){
 const ref=await preview(ui,frame);
 const path=await lossless(ui,frame,frame,false);
 const decoded=run(['-xerror','-i',path,'-an',...rgb]);
 assert.equal(ref.length,1920*1080*3);
 assert.equal(Buffer.compare(decoded,ref),0,'预览与无损导出 RGB 应一致')
}
async function shot(ui,selector,name){
 if(!process.env.RIFT_CHECK_IMAGES)return;
 mkdirSync(local('.'),{recursive:true});
 const source=await ui.el(selector).screenshot({type:'png'});
 run(['-i','pipe:0','-vf','scale=960:540:force_original_aspect_ratio=decrease','-q:v','5','-y',local(name+'.jpg')],source)
}
module.exports={preview,lossless,compare,shot,rgb,local};
