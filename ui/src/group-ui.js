// Build a portable group from the enabled catalog or saved parameter presets.
function composeTools(active,catalog,presets,save){
 const options=[];
 for(const tool of catalog){
  if(tool.selection==='subject')continue;
  options.push({tool,name:tool.name});
  for(const p of presets.filter(p=>p.tool===tool.id))options.push({tool,name:tool.name+' · '+p.name,preset:p})
 }
 const first=Math.max(0,options.findIndex(o=>o.tool===active));
 const second=options.findIndex(o=>o.tool.id==='pan-amplitude');
 const order=[first,second<0?first:second];
 dialog('组合工具',
  '<button class="entry group-demo" id="sampleGroup">'+ico('Play')+'试用示例 · 柔和卡点</button>'+
  '<p>按顺序组合关键帧工具，可选预设或已有组合。以「定点摇摆」开头时，后面的操作只改新插入的点。</p>'+
  '<label class="row group-name">名称<input id="groupName" maxlength="32" placeholder="例如，鼓点轻晃"></label>'+
  '<div id="groupRows"></div><button id="addGroupStep" class="subbtn">＋ 添加一步</button>'+
  '<p id="groupInfo" role="status"></p><div class="row"><button id="groupCancel">取消</button>'+
  '<button class="accent" id="saveGroup">保存到工具箱</button></div>');
 click('groupCancel',closeDlg);
 click('sampleGroup',()=>save(RiftTools.sample()));
 const build=name=>ToolGroup.create('group-'+Date.now().toString(36),name,order.map(index=>{
  const {tool,preset}=options[index];
  return preset?ToolGroup.withDefaults(tool,preset.values):tool
 }));
 function validate(){
  const info=$('groupInfo');
  try{
   if(!options.length)throw Error('请先启用关键帧工具，或试用上方示例');
   const group=build($('groupName').value.trim()||'新组合');
   const steps=ToolGroup.leaves(group);
   info.textContent=steps.length+' 步 · '+steps.map(s=>s.name).join(' → ')+'。保存后可预览，应用时整组生效。';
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
