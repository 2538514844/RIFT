import fs from 'node:fs';
const read=file=>fs.readFileSync('ui/'+file,'utf8');
let src=read('index.html').replace('<link rel="stylesheet" href="src/editor.css">',()=>'<style>'+read('src/editor.css')+'</style>');
const data=Array.from({length:8},(_,i)=>'data:image/webp;base64,'+fs.readFileSync('ui/media/0'+(i+1)+'.webp').toString('base64'));
src=src.replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>'<script>\n'+read(file).replace(/^const files=.+$/m,()=> 'const files='+JSON.stringify(data)+';')+'\n</script>');
src=src.replace('</body>',()=> '<!--\n'+read('LUCIDE-LICENSE.txt')+'\n-->\n</body>');
fs.writeFileSync('RIFT.html',src)
