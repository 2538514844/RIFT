// Definitions and presets are user preferences. They never become project dependencies.
function createToolbox({choose,readValues,loadValues,available}) {
 const storage='rift.toolbox.v1';
 const catalog=new Map(RiftTools.builtins.map(t=>[t.id,t]));
 const disabled=new Set(), favorites=new Set(), presets=[];
 const custom=t=>!RiftTools.builtins.includes(t);
 const enabled=()=>[...catalog.values()].filter(t=>!disabled.has(t.id)&&available(t))
  .sort((a,b)=>Number(favorites.has(b.id))-Number(favorites.has(a.id)));
 function addTool(t) {
  RiftTools.check(t);
  if (catalog.has(t.id)) throw Error('已有相同 ID 的工具');
  catalog.set(t.id,t);
 }
 function addPreset(p) {
  RiftTools.checkPreset(catalog.get(p?.tool),p);
  if (presets.some(v=>v.tool===p.tool && v.name===p.name)) throw Error('已有同名预设');
  presets.push(p);
 }
 function persist() {
  const state={tools:[...catalog.values()].filter(custom),disabled:[...disabled],favorites:[...favorites],presets};
  try {localStorage.setItem(storage,JSON.stringify(state));return true}
  catch {tell('无法写入本地存储，请导出文件留存');return false}
 }
 try {
  const state=JSON.parse(localStorage.getItem(storage));
  if (state) {
   for (const t of state.tools) {try{addTool(t)}catch{}}
   for (const p of state.presets) {try{addPreset(p)}catch{}}
   for (const id of state.disabled) if (catalog.has(id)) disabled.add(id);
   for (const id of state.favorites) if (catalog.has(id)) favorites.add(id);
  }
 } catch {} // Local files may have no persistent storage.
 function saveFile(data,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  download(url,name);
  setTimeout(()=>URL.revokeObjectURL(url),10000);
 }
 async function importFile(e) {
  const file=e.target.files[0];
  e.target.value='';
  if (!file) return;
  try {
   if (file.size>ToolSpec.maxBytes) throw Error('工具或预设不能超过 64 KB');
   const value=JSON.parse(await file.text());
   const preset=value?.schema===ToolSpec.presetSchema;
   if (preset) addPreset(value);
   else addTool(value);
   const id=preset?value.tool:value.id;
   if (persist()) tell('已导入「'+value.name+'」');
   if (!$('toolFile') || disabled.has(id)) return;
   choose(catalog.get(id));
   if (preset) loadValues(value);
  } catch (err) {tell(err instanceof SyntaxError?'请选择有效的 JSON 文件':err.message)}
 }
 function remove(id) {
  catalog.delete(id);favorites.delete(id);disabled.delete(id);
  for (let i=presets.length-1;i>=0;i--) if (presets[i].tool===id) presets.splice(i,1);
 }
 function manage(active) {
  const items=[...catalog.values()];
  dialog('管理工具','<p>禁用工具会保留预设。移除导入的工具会一并删除其本地预设。已应用的关键帧始终保留。</p>'+
   items.map(t=>'<div class="row tool-entry"><span>'+esc(t.name)+'<small>'+t.id+'</small></span>'+
    '<button data-save="'+t.id+'" title="导出工具文件">'+ico('FileDown')+'</button>'+
    '<button data-enable="'+t.id+'">'+(disabled.has(t.id)?'启用':'禁用')+'</button>'+
    (custom(t)?'<button data-remove="'+t.id+'" title="移除工具">'+ico('Trash2')+'</button>':'')+'</div>').join(''));
  function update() {
   persist();closeDlg();
   choose(enabled().includes(active)?active:enabled()[0]);
  }
  all('[data-save]').forEach(b=>b.onclick=()=>saveFile(catalog.get(b.dataset.save),b.dataset.save+'.rift-tool.json'));
  all('[data-enable]').forEach(b=>b.onclick=()=>{
   const id=b.dataset.enable;
   if (!disabled.delete(id)) disabled.add(id);
   update();
  });
  all('[data-remove]').forEach(b=>b.onclick=()=>{
   const id=b.dataset.remove;
   dialog('移除工具','<p>移除「'+esc(catalog.get(id).name)+'」和它的本地预设？</p><button class="accent" id="confirmRemove">确认移除</button>');
   click('confirmRemove',()=>{remove(id);update()});
  });
 }
 function presetList(t,selected) {
  const list=presets.filter(p=>p.tool===t.id);
  const el=$('presetList');
  el.innerHTML='<option value="">参数预设</option>'+list.map((p,i)=>'<option value="'+i+'">'+esc(p.name)+'</option>').join('');
  if (selected) el.value=String(list.indexOf(selected));
  el.onchange=()=>{el.blur();loadValues(el.value===''?null:list[+el.value])};
 }
 function presetDialog(t) {
  const list=presets.filter(p=>p.tool===t.id);
  dialog('参数预设','<p>将「'+esc(t.name)+'」当前参数另存为预设。不会修改工程。</p>'+
   '<div class="row preset-form"><input id="presetName" placeholder="预设名称" maxlength="32"><button class="accent" id="savePreset">另存</button></div>'+
   list.map((p,i)=>'<div class="row tool-entry"><span>'+esc(p.name)+'</span><button data-preset="'+i+'">导出</button><button data-delete="'+i+'">删除</button></div>').join(''));
  $('presetName').focus();
  $('presetName').onkeydown=e=>{if (e.key==='Enter' && !e.isComposing) $('savePreset').click()};
  click('savePreset',()=>{
   const p={schema:ToolSpec.presetSchema,tool:t.id,name:$('presetName').value.trim(),values:{...readValues()}};
   try {addPreset(p)} catch (err) {return tell(err.message)}
   presetList(t,p);closeDlg();
   if (persist()) tell('已保存参数预设');
  });
  all('[data-preset]').forEach(b=>b.onclick=()=>saveFile(list[+b.dataset.preset],t.id+'.rift-preset.json'));
  all('[data-delete]').forEach(b=>b.onclick=()=>{
   presets.splice(presets.indexOf(list[+b.dataset.delete]),1);
   persist();presetList(t);presetDialog(t);
  });
 }
 function saveGroup(group){
  const existing=catalog.get(group.id);
  if(existing&&JSON.stringify(existing)===JSON.stringify(group)){
   if(disabled.has(group.id))return tell('请先在管理工具里启用「'+existing.name+'」');
   closeDlg();choose(existing);return
  }
  if(existing)group={...group,id:'group-'+Date.now().toString(36)};
  addTool(group);
  closeDlg();choose(group);
  if(persist())tell('已保存「'+group.name+'」 · 点预览试一试')
 }
 function mount(t) {
  click('composeTool',()=>composeTools(t,enabled(),presets,saveGroup));
  click('importTool',()=>$('toolFile').click());
  $('toolFile').onchange=importFile;
  click('manageTools',()=>manage(t));
  if (!t) return;
  function options() {
   html('toolSelect',enabled().map(item=>'<option value="'+item.id+'">'+(favorites.has(item.id)?'★ ':'')+esc(item.name)+'</option>').join(''));
   $('toolSelect').value=t.id;
   $('favoriteTool').setAttribute('aria-pressed',String(favorites.has(t.id)));
   set('favoriteTool',favorites.has(t.id)?'★':'☆');
  }
  options();
  $('toolSelect').onchange=e=>choose(catalog.get(e.target.value));
  click('favoriteTool',()=>{
   if (!favorites.delete(t.id)) favorites.add(t.id);
   options();persist();
  });
  click('managePresets',()=>presetDialog(t));
  presetList(t);
  return preset=>presetList(t,preset);
 }
 return {mount,first:()=>enabled()[0],has:id=>catalog.has(id)&&!disabled.has(id)};
}
