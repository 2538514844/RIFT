// End-to-end edit via the offline browser. No project patches or synthetic previews.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {editor}=require('./browser.cjs');
const {run,file}=require('./fixtures.cjs');
const {clips,song,generate}=require('./mix-media.cjs');
const {compare,local,rgb}=require('./offline-check.cjs');
const M=require('../ui/vendor/mediabunny.min.js');
const out=resolve(process.env.RIFT_MIX_OUT||local('contact'));
const hit=36,repeat=132,duration=30;
const contour=[[413,68],[547,68],[547,176],[558,186],[558,202],[598,202],[598,332],[560,332],
 [560,359],[548,359],[548,434],[556,446],[556,478],[486,478],[486,359],[474,359],[474,478],
 [404,478],[404,446],[412,434],[412,359],[400,359],[400,332],[362,332],[362,202],[402,202],[402,186],[413,176]];

function controls(ui){
 const {el,click,evaluate,key,jump}=ui;
 const number=async(id,v)=>{await el('#'+id).fill(String(v));await key('Enter')};
 const asset=async(i,action)=>{await click('[data-asset="'+i+'"] .asset-info');await click('#'+action)};
 const part=async(lane,id,n=hit)=>{await click('[data-part="'+lane+'"][data-id="'+id+'"]');await jump(n)};
 const open=async id=>{if(!await el('#'+id).evaluate(e=>e.open))await click('#'+id+' summary')};
 const fx=async kind=>{await open('fxBlock');await el('#effectType').selectOption(kind);await click('#addEffect')};
 const set=async(k,v)=>{
  if(typeof v==='number')await number('fxValue-'+k,v);
  else await el('#fxValue-'+k).evaluate((q,v)=>{q.value=v;q.dispatchEvent(new Event('change'))},v)
 };
 async function animate(keys,points){
  for(const [i,[at,...values]] of points.entries()){
   await jump(hit+at);
   for(const [j,k] of keys.entries()){
    const same=+await el('#fxValue-'+k).inputValue()===values[j];
    if(!same)await set(k,values[j]);
    if(!i||same)await click('[data-fxkey="'+k+'"]')
   }
  }
  await jump(hit)
 }
 const checksum=async n=>{
  await jump(n);
  return evaluate(async()=>{
   await previewFrames.ready();
   const a=g.getImageData(0,0,canvas.width,canvas.height).data;
   let h=0;
   for(let i=0;i<a.length;i++)h=(Math.imul(h,31)+a[i])|0;
   return h
  })
 };
 return {number,asset,part,open,fx,set,animate,checksum}
}
async function build(ui,t){
 const {page,el,evaluate,click,add,jump}=ui;
 const {number,asset,part,open,fx,set,animate,checksum}=controls(ui);
 await add(...clips,song);
 await asset(8,'startAsset');await asset(9,'appendAsset');
 await jump(0);await asset(10,'audioOne');
 assert.deepEqual(await evaluate(()=>[...doc.clips.map(c=>pool[c.asset].fps),doc.fps,span(doc),pool[10].kind]),[60,60,30,192,'audio']);
 const original=await evaluate(()=>doc),resume=[await checksum(66),await checksum(162)];
 const raw=await checksum(48);
 const music=original.parts.find(p=>p.asset===10);
 assert.equal(music.d,192);assert.equal(music.start,0);
 await jump(hit);await click('#mark');
 assert.equal(await evaluate(()=>doc.marks[0].start),hit);
 await click('#freezeFrame');
 const bg=await evaluate(()=>doc.parts.at(-1));
 assert.equal(bg.time.freeze,hit);assert.equal(bg.d,duration);
 assert.equal(bg.gain,0);
 assert.equal(await checksum(48),await checksum(36));
 assert.notEqual(await checksum(48),raw);
 await jump(hit);
 assert.deepEqual(await evaluate(()=>trackUI.selection),{lane:bg.lane,id:bg.id});
 await click('#maskPen');
 await page.waitForFunction(()=>!$('penHint').textContent.includes('正在读取'));
 const box=await el('#penCanvas').boundingBox();
 for(const [x,y] of contour)await page.mouse.click(box.x+x/960*box.width,box.y+y/540*box.height);
 await click('#penApply');
 const shape=await evaluate(()=>MaskUI.active().matte);
 assert.equal(shape.kind,'polygon');assert.equal(shape.points.length,contour.length);
 for(const [i,[x,y]] of shape.points.entries())assert.ok(Math.hypot(x*960-contour[i][0],y*540-contour[i][1])<2,'轮廓 '+i);
 await number('maskValue-feather',1.8);
 await click('#extractSubject');
 const hero=await evaluate(()=>doc.parts.at(-1));
 assert.equal(hero.mask.kind,'polygon');assert.equal(hero.time.freeze,hit);
 assert.ok(await evaluate(id=>!doc.parts.find(p=>p.id===id).mask,bg.id));
 t.diagnostic('视频、音乐、命中、独立定格、'+shape.points.length+' 点钢笔轮廓与提取通过');
 await fx('outline');await set('width',3);await set('color','#ffdc90');
 await fx('outer');await set('color','#ff7135');await set('radius',37);await set('amount',95);
 await part(bg.lane,bg.id);
 await fx('grade');await animate(['brightness'],[[0,93],[6,25],[11,0],[22,0],[29,95]]);
 await fx('bars');await animate(['top','bottom'],[[0,0,0],[7,22,22],[22,21,21],[29,0,0]]);
 const colors=await evaluate(async()=>{
  go(48);await previewFrames.ready();
  const read=(x,y)=>Array.from(g.getImageData(2*x,2*y,1,1).data.slice(0,3));
  return [[60,249],[480,90],[404,117],[480,132],[480,402]].map(([x,y])=>read(x,y))
 });
 t.diagnostic('背景、头顶、光晕、面甲、腿间 '+JSON.stringify(colors));
 assert.ok(Math.max(...colors[0])<5);
 assert.ok(Math.max(...colors[1])>60&&Math.max(...colors[2])>20&&Math.max(...colors[3])>200);
 await jump(hit);
 await click('#addLane');await click('#addTextLane');
 await el('#caption').fill('RIFT · IMPACT / RIFT · IMPACT / ');await click('#setTitle');
 const title=await evaluate(()=>doc.parts.at(-1));
 assert.ok(title.title);assert.equal(title.start,hit);
 await jump(hit+duration);await click('#split');await click('#cutDelete');
 assert.equal(await evaluate(id=>doc.parts.find(p=>p.id===id)?.d,title.id),duration);
 await part(title.lane,title.id);
 await open('typeBlock');await click('[data-type-tab="layout"]');
 await el('#type-layout').selectOption('orbit');await el('#type-subject').selectOption(hero.lane);
 for(const [k,v] of Object.entries({radiusX:574,radiusY:401,tilt:24,speed:225,angle:102,perspective:2050}))await number('type-'+k,v);
 await click('[data-type-tab="paint"]');await number('type-size',104);await number('type-stroke',3);
 await el('#type-font').fill('Arial');await ui.key('Enter');
 const orbit=await evaluate(async()=>{
  const text=doc.parts.find(q=>q.typography);
  const items=new Map(SceneFX.order(doc).map(id=>[id,Tracks.active(doc,id,46)]).filter(q=>q[1]));
  const seq=TypeRender.sequence(doc,items).map(p=>p.half||p.lane);
  const result=[];
  for(const n of [42,48,54]){
   go(n);await previewFrames.ready();
   const poses=Typography.layout(text.typography,Typography.glyphs(text.title).map(()=>45),n-text.start);
   result.push(poses.filter(p=>p.front).length)
  }
  return {seq,result}
 });
 const i=orbit.seq.indexOf(hero.lane);
 assert.deepEqual(orbit.seq.slice(i-1,i+2),['back',hero.lane,'front']);
 assert.ok(orbit.result.every(n=>n>0&&n<title.title.length));
 t.diagnostic('黑框、发光、主体突破、环绕顺序 '+orbit.seq.join('/'));
 await jump(hit);await click('#addLane');await click('#newAdjustment');
 await el('#adjustDuration').fill(String(duration));await click('#resizeAdjustment');
 await fx('camera');await animate(['x','scale'],[[0,0,100],[5,-78,119],[12,-34,108],[21,52,111],[29,0,100]]);
 await fx('motion');await set('shutter',320);await set('strength',160);await set('samples',11);
 const cam=await evaluate(()=>doc.parts.at(-1));
 assert.equal(cam.d,duration);assert.deepEqual(cam.mix.effects.map(e=>e.kind),['camera','motion']);
 assert.ok(cam.mix.effects[0].keys.x.length>=5&&cam.mix.effects[0].keys.scale.length>=5);
 assert.equal(await checksum(66),resume[0]);
 assert.deepEqual(await evaluate(()=>doc.parts.find(q=>q.asset===10)),music);
 assert.equal(await evaluate(()=>span(doc)),192);
 return {hero,bg,title,cam,music,resume}
}
async function reuse(ui,state,t){
 const {page,el,evaluate,click,jump,key}=ui,{checksum}=controls(ui);
 await jump(hit);await click('[data-panel="tools"]');await click('#composeTool');await click('#captureGroup');
 await el('#sceneName').fill('双击 · 定格环绕');
 await el('#captureAnchor').selectOption({label:'标记 · 36 帧'});
 assert.equal(await page.locator('[data-capture]:checked').count(),4);
 for(const [field,label] of [['外发光 光色','主体光色'],['主体描边 颜色','描边颜色'],['文字 角速度','环绕速度'],['轨迹运动模糊 快门角度','快门角度']]){
  const value=await el('#exposeChoice').evaluate((e,k)=>[...e.options].find(o=>o.textContent.includes(k))?.value,field);
  assert.ok(value,field+' '+await el('#captureInfo').innerText());
  await el('#exposeChoice').selectOption(value);await click('#exposeAdd');await el('#expose-'+value).fill(label)
 }
 await click('#captureSave');
 const id=await el('#toolSelect').inputValue();
 await click('#manageTools');
 const [download]=await Promise.all([page.waitForEvent('download'),click('[data-save="'+id+'"]')]);
 await download.saveAs(join(out,'Impact.rift-tool.json'));
 const tool=JSON.parse(fs.readFileSync(join(out,'Impact.rift-tool.json')));
 assert.equal(tool.layers.length,4);
 assert.doesNotMatch(JSON.stringify(tool),/"(asset|sourceIn|maskId|clipId|bind|uid|markId)"|Dusk|Frost/);
 await jump(repeat);await click('#mark');await jump(repeat+5);
 const before=await evaluate(()=>doc);
 await el('#toolAnchor').selectOption({label:'标记 · 132 帧'});
 assert.equal(await evaluate(()=>previewProject?.parts.length),9,await el('#moveStatus').innerText());
 await key('Escape');assert.equal(await evaluate(()=>previewProject),null);
 assert.deepEqual(await evaluate(()=>doc),before);
 for(const [id,value] of [['p1','#30efff'],['p2','#a3faff']]){
  await el('#param-'+id).evaluate((q,v)=>{q.value=v;q.dispatchEvent(new Event('input'))},value)
 }
 await el('#value-p3').fill('276');await key('Tab');
 await click('#applyTool');
 const now=await evaluate(()=>doc);
 const [bg,hero,title,cam]=now.parts.slice(-4);
 assert.deepEqual([bg.asset,hero.asset,bg.time.freeze,hero.time.freeze],[9,9,36,36]);
 assert.deepEqual([bg.start,hero.start,title.start,cam.start],Array(4).fill(repeat));
 assert.deepEqual(hero.mask,state.hero.mask);
 assert.equal(hero.mix.effects.find(q=>q.kind==='outer').params.color,'#30efff');
 assert.equal(title.typography.subject,hero.lane);assert.notEqual(title.typography.subject,state.hero.lane);
 assert.equal(title.typography.speed,276);
 assert.deepEqual(cam.mix,state.cam.mix);
 assert.deepEqual(now.marks.map(q=>q.start),[hit,repeat]);
 assert.deepEqual(now.parts.find(q=>q.asset===10),state.music);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),before);
 await click('#redo');assert.deepEqual(await evaluate(()=>doc),now);
 assert.equal(await checksum(162),state.resume[1]);
 t.diagnostic('跨段素材、蒙版、环绕中心、颜色参数、组撤销、音乐位置和两次还原通过');
 return now
}
function readPcm(path){
 const a=run(['-xerror','-i',path,'-vn','-ar','48000','-ac','2','-f','f32le','pipe:1']);
 return new Float32Array(a.buffer,a.byteOffset,a.byteLength/4)
}
function correlation(a,b,offset,channel){
 let ab=0,aa=0,bb=0;
 for(let i=channel;i<a.length;i+=34){
  const n=i+offset*2;
  if(n<0||n>=b.length)continue;
  const x=a[i],y=b[n];ab+=x*y;aa+=x*x;bb+=y*y
 }
 return ab/Math.sqrt(aa*bb)
}
async function inspectMovie(output,t){
 const input=new M.Input({source:new M.BufferSource(fs.readFileSync(output)),formats:M.ALL_FORMATS});
 try{
  const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
  assert.equal(await v.getDisplayWidth(),1920);assert.equal(await v.getDisplayHeight(),1080);
  assert.equal(await a.getNumberOfChannels(),2);assert.equal(await a.getSampleRate(),48000);
  const pts=[];
  for await(const p of new M.EncodedPacketSink(v).packets())pts.push(p.timestamp);
  assert.equal(pts.length,192);
  pts.sort((a,b)=>a-b).forEach((time,i)=>assert.ok(Math.abs(time-i/30)<.001))
 }finally{input.dispose()}
 const a=readPcm(file(song)),b=readPcm(output);
 assert.equal(a.length,192*3200);
 assert.ok(Math.abs(b.length-a.length)<=4096);
 const correlations=[0,1].map(ch=>correlation(a,b,0,ch));
 t.diagnostic('音频每声道采样 '+b.length/2+' · 零偏移相关系数 '+correlations.map(q=>q.toFixed(5)).join('/'));
 assert.ok(correlations.every(q=>q>.95));
 const decoded=run(['-xerror','-i',output,'-an','-vf','scale=480:270',...rgb]);
 const stride=480*270*3;
 assert.equal(decoded.length,192*stride);
 const frame=n=>decoded.subarray(n*stride,(n+1)*stride);
 const distance=(a,b)=>{
  let sum=0;
  for(let i=0;i<stride;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/stride
 };
 const resumed=[];
 for(const [i,name] of clips.entries()){
  const raw=run(['-xerror','-i',file(name),'-an','-vf','select=not(mod(n\\,2)),scale=480:270',...rgb]);
  assert.equal(raw.length,96*stride);
  const at=n=>distance(frame(i*96+n),raw.subarray(n*stride,(n+1)*stride));
  const stats=[at(35),at(48),at(66),at(87)];
  assert.ok(stats[0]<6&&stats[1]>20&&stats[2]<6&&stats[3]<6,stats.join('/'));
  resumed.push(stats.map(v=>+v.toFixed(2)))
 }
 t.diagnostic('FFmpeg 解码 192 帧，分段对原片通道平均绝对误差（35/48/66/87）'+JSON.stringify(resumed));
 assert.ok(distance(frame(48),frame(144))>6);
 run(['-i',output,'-vf','select=eq(n\\,35)+eq(n\\,47)+eq(n\\,135)+eq(n\\,150),scale=480:270,tile=2x2',
  '-frames:v','1','-q:v','4',join(out,'contact.jpg')]);
 return {frames:192,samples:b.length/2,correlations,resumed}
}
async function finish(ui,t,expected){
 const {page,el,jump,click,load,evaluate,save}=ui;
 const project=join(out,'Impact.rift'),output=join(out,'Impact.mp4');
 await jump(48);
 fs.copyFileSync(await save(),project);
 await evaluate(()=>localStorage.removeItem('rift.toolbox.v1'));
 await page.reload();await load(project);
 assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,48);
 t.diagnostic('重开后第 48 帧无损 RGB 与画布一致');
 await click('#export');
 await el('#movieSize').selectOption('1080');
 await el('#movieQuality').selectOption('high');
 await el('#movieRange').selectOption('all');
 assert.ok(await el('#movieAudio').isChecked());
 const [movie]=await Promise.all([page.waitForEvent('download',{timeout:540000}),click('#makeMovie')]);
 assert.match(movie.suggestedFilename(),/\.mp4$/);
 await movie.saveAs(output);
 const stats=await inspectMovie(output,t);
 fs.writeFileSync(join(out,'verify.json'),JSON.stringify(stats,null,2))
}
test('双段实剪 · 60 fps、卡点定格、主体越框、环绕文字、镜头、复用、重开与导出',async t=>{
 fs.mkdirSync(out,{recursive:true});
 if(![...clips,song].every(n=>fs.existsSync(file(n))))await generate();
 const ui=await editor(t,1560,960);
 try{
  const state=await build(ui,t);
  const now=await reuse(ui,state,t);
  await finish(ui,t,now)
 }catch(e){
  t.diagnostic(await ui.evaluate(()=>JSON.stringify([$('toast').textContent,$('jumpFrame').value,trackUI.selection,panel,
   document.querySelector('#inspector .who')?.innerText,$('moveStatus')?.innerText,$('movieInfo')?.innerText])));
  throw e
 }
});
