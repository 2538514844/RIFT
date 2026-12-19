// Validate stored items independently so that a damaged entry never hides its neighbours.
const ToolCatalog=(()=>{
 const node=typeof module!=='undefined';
 const engine=node?require('./tool-engine.js'):RiftTools;
 const spec=node?require('./tool-spec.js'):ToolSpec;
 const isPreset=p=>p?.schema===spec.presetSchema||p?.schema===spec.legacyPreset;
 function create(){
  const catalog=new Map(engine.builtins.map(t=>[t.id,t]));
  const disabled=new Set(),favorites=new Set(),presets=[];
  const custom=t=>!engine.builtins.includes(t);
  const state=()=>({tools:[...catalog.values()].filter(custom),disabled:[...disabled],favorites:[...favorites],presets});
  function limit(data){
   if(new TextEncoder().encode(JSON.stringify(data)).length>spec.maxBytes)throw Error('工具或预设不能超过 64 KiB')
  }
  function addTool(t){
   engine.check(t);limit(t);
   if(catalog.has(t.id))throw Error('已有相同 ID 的工具');
   catalog.set(t.id,t)
  }
  function addPreset(p){
   engine.checkPreset(catalog.get(p?.tool),p);limit(p);
   if(presets.some(v=>v.tool===p.tool&&v.name===p.name))throw Error('已有同名预设');
   presets.push(p)
  }
  function remove(id){
   if(!catalog.has(id)||!custom(catalog.get(id)))return;
   catalog.delete(id);favorites.delete(id);disabled.delete(id);
   for(let i=presets.length-1;i>=0;i--)if(presets[i].tool===id)presets.splice(i,1)
  }
  function restore(raw){
   if(raw===null)return 0;
   let data;
   try{data=JSON.parse(raw)}catch{return 1}
   if(!data||typeof data!=='object'||Array.isArray(data))return 1;
   let ignored=0;
   function load(key,add){
    if(!Object.hasOwn(data,key))return;
    if(!Array.isArray(data[key])){ignored++;return}
    for(const entry of data[key]){
     try{add(entry)}catch{ignored++}
    }
   }
   load('tools',addTool);
   load('presets',addPreset);
   for(const [key,set] of [['disabled',disabled],['favorites',favorites]]){
    load(key,id=>{if(catalog.has(id))set.add(id);else ignored++})
   }
   return ignored
  }
  return {catalog,disabled,favorites,presets,custom,addTool,addPreset,remove,restore,state}
 }
 return {isPreset,create}
})();
if(typeof module!=='undefined')module.exports=ToolCatalog;
