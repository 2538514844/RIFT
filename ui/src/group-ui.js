function anchorChoices(doc,start,d){
 return '<option value="">播放头</option>'+Tracks.items(doc).filter(p=>p.lane==='m'&&p.start>=start&&p.start<start+d)
  .sort((a,b)=>a.start-b.start).map(p=>'<option value="'+(p.start-start)+'">标记 · '+p.start+' 帧</option>').join('')
}
// Build a portable group from the enabled catalog or saved parameter presets.
function composeTools(active,catalog,presets,save,host){
 const options=[];
 for(const tool of [...catalog,...RiftTools.accents()]){
  if(LayerGroup.is(tool))continue;
  options.push({tool,name:tool.name});
  for(const p of presets.filter(p=>p.tool===tool.id))options.push({tool,name:tool.name+' · '+p.name,preset:p})
 }
 const first=Math.max(0,options.findIndex(o=>o.tool===active));
 const second=options.findIndex(o=>o.tool.id==='pan-amplitude');
 const order=[first,second<0?first:second];
 dialog('组合工具',
  '<button class="entry" id="captureGroup">'+ico('Layers')+'从时间轴保存图层组合</button>'+
  '<button class="entry group-demo" id="sampleGroup">'+ico('Play')+'试用示例 · 柔和卡点</button>'+
  '<p>按顺序组合运镜动作。可以附加一次背景闪色，应用时选择标记和灰度蒙版。</p>'+
  '<label class="row group-name">名称<input id="groupName" maxlength="32" placeholder="例如，鼓点轻晃"></label>'+
  '<div id="groupRows"></div><button id="addGroupStep" class="subbtn">＋ 添加一步</button>'+
  '<p id="groupInfo" role="status"></p><div class="row"><button id="groupCancel">取消</button>'+
  '<button class="accent" id="saveGroup">保存到工具箱</button></div>');
 click('groupCancel',closeDlg);
 click('captureGroup',()=>captureLayerGroup(host,options,save));
 click('sampleGroup',()=>save(RiftTools.sample()));
 const build=name=>{
  const steps=order.map(index=>{
   const {tool,preset}=options[index];
   return preset?ToolGroup.withDefaults(tool,preset.values):tool
  });
  const id='group-'+Date.now().toString(36);
  const flash=steps.filter(t=>t.selection==='subject');
  if(!flash.length)return ToolGroup.create(id,name,steps);
  if(flash.length>1)throw Error('一个标记只能有一次背景闪色');
  const motion=steps.filter(t=>t.selection!=='subject');
  return LayerGroup.create(id,name,[],[],motion.length===1?motion[0]:ToolGroup.create(id+'-motion','组合运镜',motion),flash[0])
 };
 function validate(){
  const info=$('groupInfo');
  try{
   if(!options.length)throw Error('请先启用关键帧工具，或试用上方示例');
   const group=build($('groupName').value.trim()||'新组合');
   const steps=ToolGroup.leaves(group);
   info.textContent=LayerGroup.is(group)?'按标记和蒙版应用 · '+LayerGroup.scope(group):
    steps.length+' 步 · '+steps.map(s=>s.name).join(' → ')+'。保存后可预览，应用时整组生效。';
   info.classList.remove('warning');
   $('saveGroup').disabled=false
  }catch(error){
   info.textContent=error.message;
   info.classList.add('warning');
   $('saveGroup').disabled=true
  }
 }
 function renderRows(){
  const choices=options.map(({name},i)=>'<option value="'+i+'">'+esc(name)+'</option>').join('');
  html('groupRows',!options.length?'':order.map((index,i)=>
   '<div class="row group-row"><span>'+(i+1)+'</span><select aria-label="第 '+(i+1)+' 步">'+choices+'</select>'+
   '<button title="上移一步" '+(!i?'disabled':'')+'>'+ico('ArrowUp')+'</button>'+
   '<button title="删除这一步" '+(order.length<=2?'disabled':'')+'>'+ico('Trash2')+'</button></div>').join(''));
  all('.group-row').forEach((row,i)=>{
   const select=row.querySelector('select'),[up,remove]=row.querySelectorAll('button');
   select.value=order[i];
   select.onchange=()=>{order[i]=+select.value;validate()};
   up.onclick=()=>{[order[i-1],order[i]]=[order[i],order[i-1]];renderRows()};
   remove.onclick=()=>{order.splice(i,1);renderRows()}
  });
  $('addGroupStep').disabled=!options.length||order.length>=ToolGroup.maxSteps;
  validate()
 }
 $('groupName').oninput=validate;
 click('addGroupStep',()=>{order.push(first);renderRows()});
 click('saveGroup',()=>{
  const name=$('groupName').value.trim();
  if(!name){$('groupName').focus();return tell('请给组合起个名字')}
  try{save(build(name))}catch(error){tell(error.message)}
 });
 renderRows()
}
