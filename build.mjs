import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const read=file=>fs.readFileSync('ui/'+file,'utf8');
let src=read('index.html').replace('<link rel="stylesheet" href="src/editor.css">',()=>'<style>'+read('src/editor.css')+'</style>');
const data=Array.from({length:8},(_,i)=>'data:image/webp;base64,'+fs.readFileSync('ui/media/0'+(i+1)+'.webp').toString('base64'));
src=src.replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>'<script>\n'+read(file).replace(/^const files=.+$/m,()=> 'const files='+JSON.stringify(data)+';')+'\n</script>');
src=src.replace('</body>',()=> '<!--\n'+read('LUCIDE-LICENSE.txt')+'\n-->\n</body>');
// Bundle immutable assets as inert data. No model or WASM requests at run time.
const dir='vendor/subject/';
const bytes=file=>fs.readFileSync('ui/'+dir+file);
const pack=(id,blob)=>'<script id="'+id+'" type="application/octet-stream">'+gzipSync(blob,{level:9}).toString('base64')+'</script>';
const runtime=read(dir+'ort.webgpu.bundle.min.mjs');
const api=runtime.match(/export\{[^}]*?\b(\w+) as default[,}]/)?.[1];
if(!api)throw Error('Missing bundled ONNX Runtime export');
// Chromium blocks module Workers for a double-clicked file in offline mode.
// Adapt just the module wrapper for a classic Worker. Supply WASM as bytes.
const classic=runtime.replaceAll('import.meta.url','self.location.href').replace(/export\{[^}]+\};/,'');
const worker=classic+'\n;('+read('subject-worker.mjs')+')('+api+')';
const select=['src/geometry.js','src/video-matte.js','src/mask-track.js','src/local-cut.js','src/motion-cut.js','select-worker.mjs'].map(read).join('\n');
const refine=['src/video-matte.js','src/refine.js','src/refine-brush.js','refine-worker.js'].map(read).join('\n');
const videoWorker=classic+'\n;'+read('src/local-cut.js')+'\n;('+read('video-worker.mjs')+')('+api+')';
const notices=['ORT-LICENSE','ORT-ThirdPartyNotices.txt','U2NET-LICENSE','RITM-LICENSE','CUTIE-LICENSE'].map(f=>read(dir+f)).join('\n');
const localModel=pack('refineWorker',refine)+pack('selectWorker',select)+pack('subjectWorker',worker)+pack('subjectWasm',bytes('ort-wasm-simd-threaded.asyncify.wasm'))+
 pack('subjectNet',bytes('u2netp.onnx'))+
 pack('videoWorker',videoWorker)+pack('clickNet',bytes('ritm.onnx'))+
 ['encode','segment','store'].map(k=>pack(k+'Net',bytes('cutie-'+k+'.onnx'))).join('')+
 '<script type="text/plain" id="subjectLicences">'+notices.replace(/<\/script/gi,'<\\/script')+'</script>';
src=src.replace('</body>',()=>localModel+'\n</body>');
// A simultaneous offline open must see one complete build.
const next='RIFT.html.'+randomUUID()+'.tmp';
try {
 fs.writeFileSync(next,src,{flag:'wx'});
 fs.renameSync(next,'RIFT.html');
} finally {
 fs.rmSync(next,{force:true});
}
