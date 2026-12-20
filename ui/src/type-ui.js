const TypeUI=(()=>{
 const T=Typography;
 let chosen=0,expanded=false,section='layout',last;
 const pick=(id,label,pairs,value)=>'<label class="type-field">'+label+'<select id="'+id+'">'+pairs.map(([v,s])=>
  '<option value="'+esc(v)+'" '+(String(v)===String(value)?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select></label>';
 const fonts=['Arial','Arial Black','Microsoft YaHei','SimHei','SimSun','KaiTi','Georgia','Impact','Consolas','Courier New','Times New Roman'];
 const labels={layout:'排版',paint:'样式',animation:'逐字',space:'空间'};
 function block(p){
  if(last!==p.id){last=p.id;chosen=0}
  const o=p.source.typography||T.create(),chars=T.glyphs(p.source.title);
  chosen=clamp(chosen,0,chars.length-1);
  function numbers(keys,letter=false){
   const spec=letter?T.letters:T.fields,values=letter?o.chars[chosen]||T.letter():o;
   return '<div class="type-grid">'+keys.map(k=>{
    const [label,min,max]=spec[k],id=(letter?'glyph-':'type-')+k;
    return '<label class="type-field">'+esc(label)+'<input id="'+id+'" data-typekey="'+k+'" '+(letter?'data-glyph ':'')+
     'type="number" step="0.1" min="'+min+'" max="'+max+'" value="'+values[k]+'"></label>'
   }).join('')+'</div>'
  }
  const sources=[['','自由中心'],['v','主画面'],...LaneUI.layout().video.filter(lane=>!doc.parts?.some(q=>q.lane===lane&&q.adjustment)).map(id=>[id,LaneUI.label(id)])];
  const layout=pick('type-layout','排列',[['line','横排'],['path','路径文字'],['orbit','环绕主体']],o.layout)+
   (o.layout==='orbit'?pick('type-subject','中心绑定',sources,o.subject)+
    numbers(['radiusX','radiusY','tilt','speed','angle','perspective'])+pick('type-direction','方向',[[1,'正向'],[-1,'反向']],o.direction)+
    '<div class="row"><button id="typeCircle" class="subbtn">正圆轨道</button><button id="typeEllipse" class="subbtn">椭圆轨道</button></div>'+
    '<p class="fx-help">绑定后，轨道中心跟随主体。后半圈由该画面实际遮挡，位置参数用作附加偏移。</p>':
    o.layout==='path'?'<svg id="typePath" viewBox="-960 -540 1920 1080" aria-label="拖动路径端点和控制柄"></svg>'+
     '<p class="fx-help">拖动圆点改路径，紫色点调整弧度。文字沿切线排布，超出端点的字符会隐藏。</p>'+numbers(['pathOffset','spacing']):numbers(['size','spacing']));
  const paint='<label class="type-field">本机字体<input list="localFonts" id="type-font" maxlength="64" value="'+esc(o.font)+'"></label>'+
   '<datalist id="localFonts">'+fonts.map(s=>'<option value="'+s+'"></option>').join('')+'</datalist>'+
   pick('type-weight','字重',[300,400,500,600,700,800,900].map(v=>[v,v]),o.weight)+
   numbers(['size','spacing','stroke','shadowBlur','shadowX','shadowY','shadowAlpha'])+
   '<div class="type-grid">'+[['strokeColor','描边色'],['shadowColor','阴影色']].map(([k,label])=>'<label class="type-field">'+label+
    '<input type="color" id="type-'+k+'" value="'+o[k]+'"></label>').join('')+'</div>';
  const animation=pick('type-entrance','逐字动画',[['none','无'],['rise','浮入'],['pop','弹入'],['spin','旋入'],['wave','波浪']],o.entrance)+
   numbers(['delay','duration','lift'])+pick('type-character','单字变换',chars.map((s,i)=>[i,(i+1)+' · '+s]),chosen)+numbers(Object.keys(T.letters),true)+
   '<button class="subbtn" id="resetCharacter">还原此字</button>';
  const space=numbers(['rx','ry','rz','depth','perspective','ax','ay','az']);
  return '<details class="block fx-block type-block" id="typeBlock" '+(expanded?'open':'')+'><summary>文字与空间</summary>'+
   '<div class="row type-tabs">'+Object.entries(labels).map(([k,v])=>'<button data-type-tab="'+k+'" class="'+(k===section?'on':'')+'">'+v+'</button>').join('')+
   '</div>'+({layout,paint,animation,space})[section]+
   (p.source.typography?'<button class="subbtn type-reset" id="resetType">恢复普通标题</button>':'')+'</details>'
 }
 function bind(p){
  const root=$('typeBlock');if(!root)return;
  root.ontoggle=()=>{if(root.isConnected)expanded=root.open};
  for(const el of all('[data-type-tab]'))el.onclick=()=>{
   expanded=true;section=el.dataset.typeTab;inspect()
  };
  if(doc.lock[p.lane]||proposal||toolPanel.pending){
   root.querySelectorAll('input,select,button:not([data-type-tab])').forEach(el=>el.disabled=true)
  }
  const o=p.source.typography||T.create();
  function write(value,preview=false){
   if(blocked(p.lane)||toolPanel.pending||EditModel.item(doc,p)?.source!==p.source)return;
   const result=EditModel.style(doc,p,value);
   if(result.error){if(!preview)tell(result.error);return}
   if(preview){stop();paintDraft(result.doc);return}
   if(JSON.stringify(o)===JSON.stringify(value)){paint();return}
   expanded=true;mutate(()=>{doc=result.doc},p.lane)
  }
  for(const id of ['layout','subject','entrance','direction','font','weight','strokeColor','shadowColor']){
   const el=$('type-'+id);if(!el)continue;
   el.onfocus=()=>stop();
   el.onchange=()=>{
    if(id==='font'&&!T.validFont(el.value)){el.value=o.font;return tell('请输入本机字体名称')}
    write({...o,[id]:['direction','weight'].includes(id)?Number(el.value):el.value})
   };
   el.onkeydown=e=>{if(e.key==='Enter')el.blur()}
  }
  for(const el of all('[data-typekey]')){
   const k=el.dataset.typekey;
   function input(preview){
    if(!Number.isFinite(el.valueAsNumber)||!el.validity.valid){
     if(!preview){tell('请检查数值范围');inspect();paint()}return
    }
    const v=el.valueAsNumber;
    if(el.hasAttribute('data-glyph')){
     const q={...(o.chars[chosen]||T.letter()),[k]:v};
     write({...o,chars:{...o.chars,[chosen]:q}},preview)
    }else write({...o,[k]:v},preview)
   }
   el.onfocus=()=>stop();el.oninput=()=>input(true);el.onchange=()=>input(false);
   el.onkeydown=e=>{
    if(e.key==='Escape'){e.stopPropagation();el.value=el.defaultValue;el.blur();paint()}
    if(e.key==='Enter')el.blur()
   }
  }
  if($('type-character')){
   $('type-character').onchange=e=>{chosen=+e.target.value;expanded=true;inspect()};
   click('resetCharacter',()=>{const chars={...o.chars};delete chars[chosen];write({...o,chars})})
  }
  if($('typeCircle')){
   click('typeCircle',()=>write({...o,radiusY:o.radiusX}));
   click('typeEllipse',()=>write({...o,radiusY:Math.max(1,Math.round(o.radiusX*.6))}))
  }
  if($('resetType'))click('resetType',()=>write(null));
  const svg=$('typePath');if(!svg)return;
  const path=structuredClone(o.path);
  function draw(){
   svg.innerHTML='<path d="M'+path[0].join(' ')+' C'+path.slice(1).map(p=>p.join(' ')).join(' ')+'" fill="none" stroke="#68efcb" stroke-width="12"/>'+
    '<path d="M'+path[0]+' L'+path[1]+' M'+path[2]+' L'+path[3]+'" stroke="#b09ce5" stroke-width="8"/>'+
    path.map(([x,y],i)=>'<circle data-node="'+i+'" r="45" cx="'+x+'" cy="'+y+'" fill="'+(i===0||i===3?'#68efcb':'#baa3f6')+'"/>').join('')
  }
  draw();let drag;
  svg.onpointerdown=e=>{
   if(e.button||e.target.dataset.node==null||blocked(p.lane))return;
   drag={i:+e.target.dataset.node,id:e.pointerId};svg.setPointerCapture(e.pointerId)
  };
  svg.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   const v=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   path[drag.i]=[clamp(Math.round(v.x),-920,920),clamp(Math.round(v.y),-500,500)];
   draw();write({...o,path},true)
  };
  svg.onpointerup=e=>{if(drag?.id===e.pointerId){drag=null;write({...o,path})}};
  svg.onpointercancel=svg.onlostpointercapture=()=>{if(drag){drag=null;inspect();paint()}}
 }
 return {block,bind}
})();
