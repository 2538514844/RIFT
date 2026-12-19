// Standalone check for a local declarative tool. No project, browser or installation required.
const {statSync,readFileSync}=require('node:fs');
const {maxBytes}=require('../ui/src/tool-spec.js');
const Tools=require('../ui/src/tool-engine.js');
function checkFile(path){
 if(!path)throw Error('用法为 node tests/check-tool.cjs <文件名.rift-tool.json>');
 const info=statSync(path);
 if(!info.isFile()||info.size>maxBytes)throw Error('请选择不超过 64 KiB 的工具定义');
 const data=readFileSync(path,'utf8');
 const def=Tools.check(JSON.parse(data));
 const values=Tools.defaults(def);
 Tools.checkValues(def,values);
 return {id:def.id,name:def.name,schema:def.schema,selection:def.selection,capabilities:def.capabilities,controls:Tools.controls(def),values}
}
if(require.main===module){
 try{console.log(JSON.stringify(checkFile(process.argv[2]),null,2))}
 catch(e){console.error('未通过 · '+(e instanceof SyntaxError?'JSON 格式无效':e.message));process.exitCode=1}
}
module.exports=checkFile;
