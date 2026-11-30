import {icon} from './icons.js';
import {createPanels} from './panels.js';
import {createBestsellerWorkflow} from './bestseller-workflow.js';

const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const clone=x=>structuredClone(x),uid=()=>crypto.randomUUID();
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const originalId='f150f44e-bb4c-4077-b3aa-ff964fadd9b9';
const state={project:null,assets:[],status:null,selected:new Set(),tool:'select',history:[],future:[],clipboard:[],attached:[],skill:null,style:null,agent:'Oii Agent',drawer:null,readonly:false,dirty:false,revision:0,saving:false,gesture:null,spaceDown:false,drawColor:'#ff37af',drawWidth:4,conversation:'main',lastClick:null};
let saveTimer,toastTimer,savePromise=null,uploadTarget=null;
let bestsellerWorkflow=null;
async function api(path,options={}){
  const init={credentials:'same-origin',...options};
  if(init.body && !(init.body instanceof FormData)){init.body=JSON.stringify(init.body);init.headers={'Content-Type':'application/json',...init.headers};}
  const response=await fetch('/oioi'+path,init);let value;
  try{value=await response.json();}catch{value={error:{code:'INVALID_RESPONSE',message:'服务返回了无法识别的内容。'}};}
  if(!response.ok){const error=new Error(value.error?.message||'请求未完成。');error.code=value.error?.code;error.status=response.status;throw error;}
  return value;
}
function toast(text){clearTimeout(toastTimer);$('#toast').textContent=text;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,6000);}
function snapshot(){state.history.push(clone(state.project));if(state.history.length>60)state.history.shift();state.future=[];}
function mutate(fn,{history=true,redraw=true}={}){if(state.readonly)return;if(history)snapshot();fn(state.project);state.dirty=true;state.revision++;if(redraw)render();scheduleSave();}
function scheduleSave(){clearTimeout(saveTimer);$('#save-status').textContent='待保存';saveTimer=setTimeout(()=>save().catch(()=>{}),450);}
async function save(){
  if(state.readonly||!state.project)return;
  if(savePromise){await savePromise;if(state.dirty)return save();return;}
  if(!state.dirty)return;
  savePromise=saveCurrent();
  try{await savePromise;}finally{savePromise=null;}
  if(state.dirty)return save();
}
async function saveCurrent(){
  state.saving=true;const rev=state.revision;const doc=clone(state.project);
  $('#save-status').textContent='保存中…';
  try{
    const body={};for(const k of ['version','name','nodes','edges','settings','messages'])body[k]=doc[k];
    const result=await api(`/api/projects/${doc.id}`,{method:'PUT',body});
    state.project.version=result.version;state.project.updatedAt=result.updatedAt;
    if(state.revision===rev){state.dirty=false;$('#save-status').textContent='已保存';}else scheduleSave();
  }catch(e){$('#save-status').textContent='保存失败';toast(e.status===409?'项目已在其他窗口修改。请先保留当前窗口，系统未覆盖其他版本。':e.message);throw e;}
  finally{state.saving=false;if(state.dirty&&state.revision!==rev)scheduleSave();}
}
function asset(id){return state.assets.find(x=>x.id===id);}
function selectedNodes(){return state.project.nodes.filter(n=>state.selected.has(n.id));}
function screenPoint(e){const s=state.project.settings;return {x:(e.clientX-s.panX)/s.zoom,y:(e.clientY-s.panY)/s.zoom};}
function addNode(type,{asset:media,text='',...extra}={}){
  const s=state.project.settings;
  const x=(innerWidth*.55-s.panX)/s.zoom,y=(innerHeight*.3-s.panY)/s.zoom;
  let w=type==='text'?300:type==='audio'?340:480,h=type==='text'?200:type==='audio'?110:270;
  if(media?.type==='image'){w=Math.min(480,media.width||300);h=w*(media.height||300)/(media.width||300);if(h>600){w*=600/h;h=600;}}
  const n={id:uid(),type,title:media?.name||({image:'图片',video:'视频',audio:'音频',text:'文本',group:'分组',storyboard:'分镜'}[type]||type),x,y,width:w,height:h,text,prompt:'',...(media?{assetId:media.id}:{}),...extra};
  mutate(p=>p.nodes.push(n));state.selected=new Set([n.id]);render();return n;
}
function adoptAssets(items){for(const item of items){const i=state.assets.findIndex(x=>x.id===item.id);if(i<0)state.assets.push(item);else state.assets[i]=item;}}
function nodeMarkup(n){
  const media=asset(n.assetId),locked=n.locked?'locked':'',selected=state.selected.has(n.id)?'selected':'';
  let content='';
  if(n.type==='text'||n.type==='storyboard')content=`<div class="text-content" data-edit-text="${n.id}">${escape(n.text||'双击编辑文本')}</div>`;
  else if(n.type==='group')content='';
  else if(media?.type==='image')content=`<img src="${escape(media.url)}" alt="${escape(n.title)}" draggable="false"><button class="preview-button icon" data-action="preview" data-node="${n.id}" aria-label="预览图片">${icon('eye')}</button>`;
  else if(media?.type==='video')content=`<video src="${escape(media.url)}" controls preload="metadata" playsinline></video>`;
  else if(media?.type==='audio')content=`<div class="blank">${icon('audio')}<audio src="${escape(media.url)}" controls preload="metadata"></audio></div>`;
  else {const ref=asset(n.data?.referenceAssetId);content=ref?`<div class="blank"><img style="position:absolute;inset:0;opacity:.45" src="${escape(ref.url)}" alt="首帧参考"><button style="z-index:1" data-action="upload-node" data-node="${n.id}">${icon('image')}替换首帧</button></div>`:`<div class="blank">${icon(n.type==='image'?'image':n.type==='audio'?'audio':'video')}<button data-action="upload-node" data-node="${n.id}">${icon('upload')}上传</button></div>`;}
  const dim=media?.width?`${media.width} × ${media.height}`:media?.duration?`${Number(media.duration).toFixed(1)} 秒`:'';
  return `<div class="node ${n.type} ${n.data?.layer?'semantic-layer':''} ${locked} ${selected}" data-node-id="${n.id}" role="group" aria-label="${escape(n.title)}" tabindex="0" style="left:${n.x}px;top:${n.y}px;width:${n.width}px;height:${n.height}px;transform:rotate(${Number(n.rotation)||0}deg)"><div class="node-title">${icon(media?.type||n.type)}<strong>${escape(n.title)}</strong>${state.project.settings.showDimensions!==false?`<span class="dim">${escape(dim)}</span>`:''}${n.locked?icon('lock'):''}</div>${content}${!state.readonly?`<div class="handle" data-connect="${n.id}" title="拖到另一个节点以建立引用"></div>`:''}${selected&&!n.locked&&!state.readonly?`<div class="resize" data-resize="${n.id}" aria-label="缩放节点"></div>`:''}</div>`;
}
function renderEdges(){
  const nodes=state.project.nodes;
  $('#edges').innerHTML=state.project.edges.map(e=>{const a=nodes.find(n=>n.id===e.from),b=nodes.find(n=>n.id===e.to);if(!a||!b)return '';const x=a.x+a.width,y=a.y+a.height/2,tx=b.x,ty=b.y+b.height/2;return `<path d="M ${x} ${y} C ${x+100} ${y},${tx-100} ${ty},${tx} ${ty}"/>`;}).join('');
  $('#ink').innerHTML=(state.project.settings.strokes||[]).map(s=>`<path stroke="${/^#[0-9a-f]{6}$/i.test(s.color)?s.color:'#ff37af'}" stroke-width="${Math.max(1,Math.min(40,Number(s.width)||4))}" d="${s.points.map((v,i)=>`${i?'L':'M'}${Number(v[0])},${Number(v[1])}`).join(' ')}"/>`).join('');
}
function renderViewport(){const s=state.project.settings;$('#world').style.transform=`translate(${s.panX}px,${s.panY}px) scale(${s.zoom})`;$('#zoom-label').textContent=`${Math.round(s.zoom*100)}%`;$('#canvas').style.backgroundImage=s.grid?'radial-gradient(var(--canvas-grid, #343434) 1px,transparent 1px)':'none';$('#canvas').style.backgroundSize=`${28*s.zoom}px ${28*s.zoom}px`;$('#canvas').style.backgroundPosition=`${s.panX}px ${s.panY}px`;$('#canvas').style.cursor=state.tool==='pen'?'crosshair':state.tool==='hand'||state.spaceDown?'grab':'default';renderMinimap();}
function render(){
  if(!state.project)return;
  document.title=`${state.project.name} · Agent 画布`;$('#project-name').textContent=state.project.name;
  $('#mobile-name').textContent=state.project.name;document.body.classList.toggle('chat-view',state.project.settings.chatExpanded&&!state.readonly);$('#mobile-chat').classList.toggle('active',state.project.settings.chatExpanded);$('#mobile-canvas').classList.toggle('active',!state.project.settings.chatExpanded);
  $('#nodes').innerHTML=state.project.nodes.map(nodeMarkup).join('');renderEdges();renderViewport();renderChat();renderNodeTools();
  $('#chat').hidden=!state.project.settings.chatExpanded||state.readonly;$('#chat-collapsed').hidden=state.project.settings.chatExpanded||state.readonly;
  $('#drawbar').hidden=state.tool!=='pen';if(state.tool==='pen')$('#drawbar').innerHTML=`${icon('paint')}<input type="color" id="ink-color" value="${state.drawColor}" aria-label="画笔颜色"><input type="range" id="ink-width" min="1" max="25" value="${state.drawWidth}" aria-label="画笔粗细"><button data-action="clear-drawing">清除绘画</button><button data-action="select">完成</button>`;
}
function renderChat(){
  $('#agent-name').textContent=state.agent==='Oii Agent'?'Agent':state.agent;
  const messages=state.project.messages.filter(m=>(m.conversationId||'main')===state.conversation);
  $('#messages').innerHTML=messages.length?messages.map(m=>`<article class="message ${m.role==='user'?'user':'assistant'}"><header>${m.role==='user'?'你':escape(state.agent)}</header>${escape(m.plan?'已生成并校验分镜计划。请查看计划，确认后再加入画布；尚未执行镜头生成。':m.content)}${m.plan?`<button class="primary" data-action="plan-preview" data-value="${escape(m.id)}">查看分镜计划</button>`:''}${(m.attachments||[]).map(id=>{const a=asset(id);return a?.type==='image'?`<img src="${escape(a.url)}" alt="附件">`:'';}).join('')}</article>`).join(''):'<div class="greeting"><h2>嗨~导演！</h2><p>你有什么想法？让我们一起把它变为现实。</p></div>';
  $('#attached').innerHTML=state.attached.map(id=>{const a=asset(id);return `<button data-action="detach" data-value="${id}">${a?.type==='image'?`<img src="${escape(a.url)}" alt="${escape(a.name)}">`:escape(a?.name||'素材')}×</button>`;}).join('');
  $('#chat-tags').innerHTML=[state.skill&&['技能',state.skill.name],state.style&&['风格',state.style]].filter(Boolean).map(([k,v])=>`<button data-action="clear-tag" data-value="${k}">${k} · ${escape(v)} ×</button>`).join('');
}
function renderNodeTools(){
  const tools=$('#node-tools'),prompt=$('#node-prompt');const selected=selectedNodes();
  tools.hidden=!selected.length||state.readonly;prompt.hidden=true;if(!selected.length||state.readonly)return;
  const n=selected[0],a=asset(n.assetId);const btn=(action,label,ic)=>`<button data-action="${action}" data-node="${n.id}" title="${label}">${ic?icon(ic):''}${label}</button>`;
  if(selected.length>1){tools.innerHTML=`<div>${btn('group','编组','folder')}${btn('copy','复制','copy')}${btn('align','水平排列','grid')}${btn('batch-generate','批量生成','bolt')}${btn('lock','锁定','lock')}${btn('delete','移除节点','trash')}</div>`;return;}
  let items='';
  if(a?.type==='image')items=btn('edit-image','局部编辑')+btn('layers','图层拆分','layers')+btn('reverse','反推提示词','text')+btn('presets','预设','cube')+btn('annotate','画笔标注','paint')+btn('erase','移除物体','paint')+btn('crop','裁剪','crop')+btn('tag','标签','tag')+btn('download','下载','download');
  else if(a?.type==='video'||a?.type==='audio')items=btn('preview','预览','play')+btn('trim','剪辑','scissors')+(a.type==='video'?btn('extract','提取音频','audio')+btn('replace-audio','替换音轨','audio'):'')+btn('download','下载','download');
  else if(n.type==='text'||n.type==='storyboard')items=btn('edit-text','编辑文本','text')+btn('storyboard','创建分镜','grid')+btn('tts','生成配音','audio');
  else items=btn('upload-node','上传素材','upload');
  tools.innerHTML=`<div>${items}${btn('node-menu','更多','more')}</div>`;
  if((n.type==='image'||n.type==='video')&&state.tool!=='pen'){
    prompt.hidden=false;prompt.innerHTML=`<div class="tabs"><button class="active">提示词</button><button data-action="attach-node" data-node="${n.id}">引用到 Agent</button><span class="spacer"></span><button data-action="templates">模板</button></div><textarea id="node-prompt-input" aria-label="节点提示词" placeholder="描述你想要的画面，输入【】组织镜头和动作">${escape(n.prompt||'')}</textarea><footer><span class="help">${n.type==='image'?'图片':'视频'} · ${escape(state.status?.capabilities?.[n.type]?.model||'模型待配置')}</span><button class="primary" data-action="generate-node" data-node="${n.id}">${icon('arrow')}生成</button></footer>`;
  }
}
function bounds(nodes=state.project.nodes){if(!nodes.length)return {x:0,y:0,w:800,h:500};const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y));return{x,y,w:Math.max(...nodes.map(n=>n.x+n.width))-x,h:Math.max(...nodes.map(n=>n.y+n.height))-y};}
function changeView(fn){if(state.readonly){fn(state.project);renderViewport();return;}mutate(fn,{history:false,redraw:false});renderViewport();}
function fit(){const b=bounds();const free=state.project.settings.chatExpanded&&innerWidth>600?420:45,w=innerWidth-free-110,h=innerHeight-210,z=Math.max(.1,Math.min(1.4,w/(b.w+80),h/(b.h+80)));changeView(p=>Object.assign(p.settings,{zoom:z,panX:free+(w-b.w*z)/2-b.x*z,panY:130+(h-b.h*z)/2-b.y*z}));}
function zoom(mult){const s=state.project.settings,z=Math.max(.1,Math.min(4,s.zoom*mult)),cx=innerWidth/2,cy=innerHeight/2;changeView(p=>Object.assign(p.settings,{panX:cx-(cx-s.panX)*z/s.zoom,panY:cy-(cy-s.panY)*z/s.zoom,zoom:z}));}
function renderMinimap(){const mini=$('#minimap');mini.hidden=!state.project.settings.minimap;if(mini.hidden)return;const b=bounds(),scale=Math.min(160/(b.w+60),90/(b.h+60));mini.innerHTML=state.project.nodes.map(n=>`<div class="mini-node" style="left:${10+(n.x-b.x)*scale}px;top:${10+(n.y-b.y)*scale}px;width:${Math.max(3,n.width*scale)}px;height:${Math.max(3,n.height*scale)}px"></div>`).join('');}
function openMenu(items,anchor){
  const menu=$('#menu');menu.innerHTML=items.map(x=>x===null?'<div class="menu-separator"></div>':x.title?`<div class="menu-title">${escape(x.title)}</div>`:`<button class="menu-item ${x.danger?'danger':''}" data-action="${x.action}" ${x.value!==undefined?`data-value="${escape(x.value)}"`:''}>${x.icon?icon(x.icon):''}${escape(x.label)}${x.key?`<kbd>${x.key}</kbd>`:''}</button>`).join('');
  menu.hidden=false;const r=anchor?.getBoundingClientRect?.()||{left:anchor?.clientX||innerWidth/2,top:anchor?.clientY||innerHeight/2,bottom:anchor?.clientY||innerHeight/2};menu.style.left=`${Math.max(8,Math.min(r.left,innerWidth-menu.offsetWidth-10))}px`;menu.style.top=`${Math.max(8,Math.min(r.bottom+5,innerHeight-menu.offsetHeight-10))}px`;
}
function closeMenu(){$('#menu').hidden=true;}
function newText(){addNode('text',{text:'双击编辑文本',title:'文本'});}
async function uploadFiles(files){
  let first=true;
  for(const file of files){try{const fd=new FormData();fd.append('file',file);const a=await api('/api/assets',{method:'POST',body:fd});adoptAssets([a]);
    if(uploadTarget?.node&&first){const id=uploadTarget.node;mutate(p=>{const n=p.nodes.find(n=>n.id===id);if(n){if(n.type==='video'&&a.type==='image'){(n.data??={}).referenceAssetId=a.id;}else{n.assetId=a.id;n.type=a.type;n.title=a.name;if(a.type==='image'){n.height=n.width*a.height/a.width;}}}});}
    else if(uploadTarget?.chat){state.attached.push(a.id);renderChat();}
    else addNode(a.type,{asset:a,x:screenPoint({clientX:innerWidth*.58,clientY:innerHeight*.28}).x+(first?0:60)});
    first=false;
  }catch(e){toast(e.message);}}
  uploadTarget=null;$('#file-upload').value='';
}
function chooseUpload(target=null){uploadTarget=target;$('#file-upload').accept=target?.type==='image'?'image/png,image/jpeg,image/webp':target?.type==='video'?'video/mp4,video/webm,video/quicktime':target?.type==='audio'?'audio/*':'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/*';$('#file-upload').click();}
async function loadProject(id){if(state.dirty)await save();state.project=await api(`/api/projects/${id}`);state.history=[];state.future=[];state.selected.clear();state.dirty=false;state.assets=(await api('/api/assets')).items;history.replaceState(null,'',`/oioi/space/${id}`);closeDrawer();render();$('#save-status').textContent='已保存';bestsellerWorkflow?.refresh();}
function drawer(title,content){state.drawer=title;$('#drawer').hidden=false;$('#drawer').innerHTML=`<header><strong>${escape(title)}</strong><span class="spacer"></span><button class="icon" data-action="close-drawer" aria-label="关闭侧栏">${icon('close')}</button></header><div class="drawer-body">${content}</div>`;}
function closeDrawer(){state.drawer=null;$('#drawer').hidden=true;}
const panels=createPanels({$,api,state,escape,icon,toast,uid,mutate,render,asset,adoptAssets,selectedNodes,addNode,save,loadProject,chooseUpload,drawer,closeDrawer,renderChat,snapshot,bounds});
bestsellerWorkflow=createBestsellerWorkflow({state,api,mutate,save,render,adoptAssets,toast,panels,fit});
async function action(name,el){
  const id=el?.dataset?.node||[...state.selected][0],n=state.project.nodes.find(x=>x.id===id),value=el?.dataset?.value;
  closeMenu();
  if(state.readonly&&!['preview','download','fit','zoom-in','zoom-out','zoom-menu','minimap','config','projects','share'].includes(name))return;
  switch(name){
  case 'add-menu':openMenu([{title:'添加…'},...['image','video','audio','text'].map(type=>({label:{image:'图片',video:'视频',audio:'音频',text:'文本'}[type],action:'add',value:type,icon:type})),{label:'3D 导演台',action:'director',icon:'cube'},{label:'AI 3D 预演',action:'advanced-3d',icon:'cube'},{label:'AI 剪辑',action:'editing',icon:'scissors'},null,{label:'上传',action:'upload',icon:'upload'}],el);break;
  case 'add':value==='text'?newText():addNode(value);break;
  case 'upload':chooseUpload();break;
  case 'upload-chat':chooseUpload({chat:true,type:'image'});break;
  case 'upload-node':chooseUpload({node:id,type:n?.type==='video'&&!n.assetId?'image':n?.type});break;
  case 'select':state.tool='select';render();break;
  case 'hand':state.tool='hand';renderViewport();break;
  case 'tool-menu':openMenu([{label:'选择工具',action:'select',icon:'select',key:'V'},{label:'手型工具',action:'hand',icon:'hand',key:'空格'}],el);break;
  case 'draw':state.tool=state.tool==='pen'?'select':'pen';render();break;
  case 'clear-drawing':mutate(p=>p.settings.strokes=[]);break;
  case 'fit':fit();break;
  case 'zoom-in':zoom(1.15);break;
  case 'zoom-out':zoom(1/1.15);break;
  case 'zoom-menu':openMenu([25,50,75,100,150,200].map(z=>({label:`${z}%`,action:'zoom-set',value:z})),el);break;
  case 'zoom-set':zoom(Number(value)/100/state.project.settings.zoom);break;
  case 'minimap':mutate(p=>p.settings.minimap=!p.settings.minimap,{history:false});break;
  case 'collapse-chat':mutate(p=>p.settings.chatExpanded=false,{history:false});break;
  case 'expand-chat':mutate(p=>p.settings.chatExpanded=true,{history:false});break;
  case 'confirmation':toast('收费操作始终需要报价确认，此保护不能关闭。');break;
  case 'undo':if(state.history.length){state.future.push(clone(state.project));state.project=state.history.pop();state.project.version=state.future.at(-1).version;state.dirty=true;state.revision++;state.selected.clear();render();scheduleSave();}break;
  case 'redo':if(state.future.length){const old=clone(state.project);state.project=state.future.pop();state.project.version=old.version;state.history.push(old);state.dirty=true;state.revision++;render();scheduleSave();}break;
  case 'copy':state.clipboard=clone(selectedNodes());toast(`已复制 ${state.clipboard.length} 个节点`);break;
  case 'paste':if(state.clipboard.length){const copies=state.clipboard.map(v=>({...clone(v),id:uid(),x:v.x+40,y:v.y+40}));mutate(p=>p.nodes.push(...copies));state.selected=new Set(copies.map(x=>x.id));render();}break;
  case 'delete':panels.confirm('移除所选节点',`将从画布移除 ${state.selected.size} 个节点，原始素材仍保留在资产库。`,()=>{const ids=new Set(state.selected);mutate(p=>{p.nodes=p.nodes.filter(n=>!ids.has(n.id));p.edges=p.edges.filter(e=>!ids.has(e.from)&&!ids.has(e.to));});state.selected.clear();render();});break;
  case 'lock':mutate(()=>selectedNodes().forEach(x=>x.locked=!x.locked));break;
  case 'group':{const b=bounds(selectedNodes());const ids=selectedNodes().map(n=>n.id);const group={id:uid(),type:'group',title:'分组',x:b.x-20,y:b.y-40,width:b.w+40,height:b.h+60,data:{children:ids}};mutate(p=>p.nodes.unshift(group));state.selected=new Set([group.id]);render();break;}
  case 'ungroup':mutate(p=>p.nodes=p.nodes.filter(x=>!(state.selected.has(x.id)&&x.type==='group')));state.selected.clear();render();break;
  case 'align':{let x=Math.min(...selectedNodes().map(n=>n.x));mutate(()=>selectedNodes().forEach(n=>{n.x=x;x+=n.width+35;}));break;}
  case 'node-menu':openMenu([{label:'复制节点',action:'copy',icon:'copy',key:'⌘C'},{label:n?.locked?'解锁':'锁定',action:'lock',icon:'lock'},{label:'重命名',action:'tag',icon:'tag'},...(n?.type==='group'?[{label:'取消分组',action:'ungroup',icon:'folder'}]:[]),{label:'移除节点',action:'delete',icon:'trash',danger:true}],el);break;
  case 'project-menu':openMenu([{label:'我的项目',action:'projects',icon:'folder'},{label:'复制项目',action:'duplicate',icon:'copy'},{label:'导入工程包',action:'import',icon:'upload'},{label:'导出工程包',action:'export',icon:'download'},null,{label:'撤销',action:'undo',icon:'undo',key:'⌘Z'},{label:'重做',action:'redo',icon:'redo',key:'⌘⇧Z'},{label:'接入与验证状态',action:'config',icon:'settings'}],el);break;
  case 'import':$('#project-import').click();break;
  case 'export':await save();location.assign(`/oioi/api/projects/${state.project.id}/export`);break;
  case 'duplicate':await save();await loadProject((await api(`/api/projects/${state.project.id}/duplicate`,{method:'POST'})).id);break;
  case 'tag':if(n)panels.input('节点名称',n.title,v=>mutate(()=>n.title=v));break;
  case 'rename':panels.input('重命名项目',state.project.name,v=>mutate(p=>p.name=v));break;
  case 'detach':state.attached=state.attached.filter(x=>x!==value);renderChat();break;
  case 'attach-node':if(n?.assetId&&!state.attached.includes(n.assetId))state.attached.push(n.assetId);mutate(p=>p.settings.chatExpanded=true,{history:false});renderChat();break;
  case 'clear-tag':if(value==='技能')state.skill=null;else state.style=null;renderChat();break;
  case 'generate-node':if(n){n.prompt=$('#node-prompt-input')?.value||n.prompt||'';mutate(()=>{}, {history:false,redraw:false});panels.generationDialog(n.type,n,n.prompt);}break;
  case 'layers':await panels.generate('layers','将参考图片分离为可独立使用的语义图层，保留主体与透明背景。',n?.assetId?[n.assetId]:[]);break;
  case 'reverse':await panels.generate('reverse','详细描述参考图的主体、构图、光线、风格和可用于重建画面的中文提示词。',n?.assetId?[n.assetId]:[]);break;
  case 'send':{
    const text=$('#chat-input').value.trim();
    if(!text)return;
    // 判断生成类型：搜索框带来的 mode 优先，其次按关键词判断图片/视频，否则普通对话
    const mode=_pendingMode;
    if(_pendingMode)_pendingMode='';
    let kind='chat';
    if(mode==='image'||mode==='video')kind=mode;
    else if(/视频|口播|短片|video/i.test(text))kind='video';
    else if(/图|图片|海报|主图|场景|精修|详情|模特|设计|生成/i.test(text))kind='image';
    if(kind==='chat'){
      const structured=Boolean(state.skill);
      const instruction=[state.skill?.prompt,state.style?`视觉风格：${state.style}`:'',text,structured?'输出严格JSON分镜计划，字段为title和shots。每镜包含title,prompt,kind(image/video/text),duration(4–15整数秒)，caption；1–12镜。不得包含执行代码或直接提交收费任务。':''].filter(Boolean).join('\n');
      await panels.generate('chat',instruction,state.attached,{userContent:text,attachments:[...state.attached],options:{structured}});
    }else{
      // 图片/视频生成：从提示词提取比例和张数，按图片/视频走真实生成报价
      const rm=text.match(/(\d+):(\d+)/);
      const ratio=rm?rm[1]+':'+rm[2]:(kind==='video'?'9:16':'16:9');
      const cm=text.match(/(\d+)\s*张/);
      const count=kind==='image'?(cm?Math.min(4,Math.max(1,Number(cm[1]))):1):1;
      const [rw,rh]=ratio.split(':').map(Number);
      const size=kind==='image'?2048:1024;
      const width=rw>=rh?size:Math.round(size*rw/rh/16)*16;
      const height=rh>=rw?size:Math.round(size*rh/rw/16)*16;
      const options=kind==='image'?{width,height,ratio,count}:{mode:state.attached.length?'first_frame':'text',duration:5,resolution:'480p',ratio,width,height};
      await panels.generate(kind,text,state.attached,{userContent:text,attachments:[...state.attached],options});
    }
    break;
  }
  case 'edit-image':panels.generationDialog('image',n,'基于参考图进行修改，保留未指定修改的商品特征。');break;
  case 'erase':panels.annotate(n,{erase:true});break;
  case 'advanced-3d':panels.featureStatus('AI 3D 预演','该能力需要可用的专用3D生成或预演服务。当前未配置对应服务，不会用几何占位物冒充AI生成。可先使用本地3D导演台进行构图和镜头预演。');break;
  case 'close-drawer':closeDrawer();break;
  default:if(panels[name])await panels[name](n,value,el);
  }
}
document.addEventListener('click',e=>{const button=e.target.closest('[data-action]');if(button){e.stopPropagation();action(button.dataset.action,button).catch(x=>toast(x.message));}else if(!e.target.closest('#menu'))closeMenu();});
$('#file-upload').addEventListener('change',e=>uploadFiles(e.target.files));
$('#project-import').addEventListener('change',async e=>{if(!e.target.files[0])return;try{const fd=new FormData();fd.append('file',e.target.files[0]);const p=await api('/api/projects/import',{method:'POST',body:fd});await loadProject(p.id);toast('工程与素材已导入');}catch(x){toast(x.message);}e.target.value='';});
document.addEventListener('input',e=>{if(e.target.id==='ink-color')state.drawColor=e.target.value;if(e.target.id==='ink-width')state.drawWidth=Number(e.target.value);});
$('#canvas').addEventListener('pointerdown',e=>{
  if(e.button!==0&&e.button!==1)return;
  if(e.target.closest('button,video,audio,[contenteditable=true]'))return;
  closeMenu();const p=screenPoint(e),s=state.project.settings,nodeEl=e.target.closest('[data-node-id]'),n=nodeEl&&state.project.nodes.find(v=>v.id===nodeEl.dataset.nodeId);
  if(n&&state.lastClick?.id===n.id&&Date.now()-state.lastClick.time<380&&state.tool==='select'&&!state.readonly){state.lastClick=null;if(['text','storyboard'].includes(n.type)){e.preventDefault();panels['edit-text'](n);return;}if(asset(n.assetId)?.type==='image'){e.preventDefault();panels.preview(n);return;}}
  if(state.readonly||e.button===1||state.spaceDown||state.tool==='hand'){state.gesture={type:'pan',start:{x:e.clientX,y:e.clientY},pan:{x:s.panX,y:s.panY}};}
  else if(state.tool==='pen'){snapshot();const stroke={color:state.drawColor,width:state.drawWidth,points:[[p.x,p.y]]};(s.strokes??=[]).push(stroke);state.gesture={type:'ink',stroke};}
  else if(e.target.dataset.connect){state.gesture={type:'connect',from:e.target.dataset.connect};}
  else if(e.target.dataset.resize&&n&&!n.locked){snapshot();state.gesture={type:'resize',id:n.id,start:p,w:n.width,h:n.height};}
  else if(n){
    if(e.metaKey||e.ctrlKey||e.shiftKey){state.selected.has(n.id)?state.selected.delete(n.id):state.selected.add(n.id);}else if(!state.selected.has(n.id))state.selected=new Set([n.id]);
    if(!n.locked){snapshot();let moving=selectedNodes().filter(v=>!v.locked);for(const g of moving.filter(v=>v.type==='group'))moving.push(...state.project.nodes.filter(v=>(g.data?.children||[]).includes(v.id)&&!v.locked));moving=[...new Map(moving.map(v=>[v.id,v])).values()];state.gesture={type:'nodes',start:p,positions:moving.map(v=>({id:v.id,x:v.x,y:v.y}))};}
    render();
  }else{if(!e.shiftKey)state.selected.clear();state.gesture={type:'marquee',start:p,screen:{x:e.clientX,y:e.clientY}};renderNodeTools();$$('.node.selected').forEach(n=>n.classList.remove('selected'));}
  e.preventDefault();
});
window.addEventListener('pointermove',e=>{
  const g=state.gesture;if(!g)return;const p=screenPoint(e),s=state.project.settings;
  if(g.type==='pan'){s.panX=g.pan.x+e.clientX-g.start.x;s.panY=g.pan.y+e.clientY-g.start.y;renderViewport();}
  else if(g.type==='nodes'){for(const v of g.positions){const n=state.project.nodes.find(n=>n.id===v.id);n.x=v.x+p.x-g.start.x;n.y=v.y+p.y-g.start.y;const el=$(`[data-node-id="${n.id}"]`);if(el){el.style.left=n.x+'px';el.style.top=n.y+'px';}}renderEdges();renderMinimap();}
  else if(g.type==='resize'){const n=state.project.nodes.find(n=>n.id===g.id);n.width=Math.max(100,g.w+p.x-g.start.x);n.height=Math.max(70,e.shiftKey?n.width*g.h/g.w:g.h+p.y-g.start.y);const el=$(`[data-node-id="${n.id}"]`);if(el){el.style.width=n.width+'px';el.style.height=n.height+'px';}renderEdges();}
  else if(g.type==='ink'){if(g.stroke.points.length<4000)g.stroke.points.push([p.x,p.y]);renderEdges();}
  else if(g.type==='marquee'){const el=$('#marquee');el.style.display='block';Object.assign(el.style,{left:Math.min(g.screen.x,e.clientX)+'px',top:Math.min(g.screen.y,e.clientY)+'px',width:Math.abs(e.clientX-g.screen.x)+'px',height:Math.abs(e.clientY-g.screen.y)+'px'});}
  else if(g.type==='connect'){const n=state.project.nodes.find(n=>n.id===g.from);renderEdges();$('#edges').insertAdjacentHTML('beforeend',`<path d="M ${n.x+n.width} ${n.y+n.height/2} L ${p.x} ${p.y}"/>`);}
});
window.addEventListener('pointerup',e=>{
  const g=state.gesture;if(!g)return;const p=screenPoint(e);
  if(g.type==='marquee'){const x=Math.min(g.start.x,p.x),y=Math.min(g.start.y,p.y),w=Math.abs(g.start.x-p.x),h=Math.abs(g.start.y-p.y);if(w>3&&h>3)for(const n of state.project.nodes)if(n.x>=x&&n.y>=y&&n.x+n.width<=x+w&&n.y+n.height<=y+h)state.selected.add(n.id);$('#marquee').style.display='none';}
  if(g.type==='connect'){const target=e.target.closest('[data-node-id]')?.dataset.nodeId;if(target&&target!==g.from&&!state.project.edges.some(x=>x.from===g.from&&x.to===target))mutate(v=>v.edges.push({id:uid(),from:g.from,to:target}));}
  else if(!state.readonly&&['nodes','resize','ink','pan'].includes(g.type)){state.dirty=true;state.revision++;scheduleSave();}
  if(g.type==='nodes'){const moved=Math.abs(p.x-g.start.x)+Math.abs(p.y-g.start.y);state.lastClick=moved<4?{id:g.positions[0]?.id,time:Date.now()}:null;}
  state.gesture=null;render();
});
$('#canvas').addEventListener('wheel',e=>{e.preventDefault();const s=state.project.settings;if(e.ctrlKey||e.metaKey){const z=Math.max(.1,Math.min(4,s.zoom*Math.exp(-e.deltaY*.008)));const pt=screenPoint(e);s.panX=e.clientX-pt.x*z;s.panY=e.clientY-pt.y*z;s.zoom=z;}else{s.panX-=e.deltaX;s.panY-=e.deltaY;}if(!state.readonly){state.dirty=true;state.revision++;scheduleSave();}renderViewport();},{passive:false});
$('#canvas').addEventListener('contextmenu',e=>{if(state.readonly)return;e.preventDefault();const n=e.target.closest('[data-node-id]');if(n){state.selected=new Set([n.dataset.nodeId]);render();}openMenu([{label:'添加图片',action:'add',value:'image',icon:'image'},{label:'添加视频',action:'add',value:'video',icon:'video'},{label:'添加文本',action:'add',value:'text',icon:'text'},null,...(state.selected.size?[{label:'复制',action:'copy',icon:'copy'},{label:'移除节点',action:'delete',icon:'trash'}]:[]),{label:'粘贴',action:'paste',icon:'copy'}],e);});
$('#canvas').addEventListener('dblclick',e=>{const id=e.target.closest('[data-node-id]')?.dataset.nodeId,n=state.project.nodes.find(n=>n.id===id);if(n?.type==='text'||n?.type==='storyboard'){panels['edit-text'](n);}else if(n?.assetId)panels.preview(n);else if(!e.target.closest('.node')){const p=screenPoint(e);addNode('text',{x:p.x,y:p.y,text:'',title:'文本'});}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if($('#modal-root').children.length)panels.close();else{closeDrawer();closeMenu();state.selected.clear();state.tool='select';render();}return;}
  const editable=e.target.matches('input,textarea,select,[contenteditable=true]');if(editable){if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&e.target.id==='chat-input'){e.preventDefault();action('send');}return;}
  if($('#modal-root').children.length)return;
  if(e.code==='Space'){state.spaceDown=true;e.preventDefault();renderViewport();}
  if(e.key.toLowerCase()==='v')action('select');
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='a'){e.preventDefault();state.selected=new Set(state.project.nodes.map(n=>n.id));render();}
  if((e.metaKey||e.ctrlKey)&&['c','v','z','s'].includes(e.key.toLowerCase())){e.preventDefault();const key=e.key.toLowerCase();action(key==='c'?'copy':key==='v'?'paste':key==='s'?'save':e.shiftKey?'redo':'undo');}
  if((e.key==='Delete'||e.key==='Backspace')&&state.selected.size){e.preventDefault();action('delete');}
});
document.addEventListener('keyup',e=>{if(e.code==='Space'){state.spaceDown=false;if(state.project)renderViewport();}});
document.addEventListener('paste',e=>{if(e.clipboardData?.files.length){e.preventDefault();uploadTarget={chat:!!e.target.closest('#chat')};uploadFiles(e.clipboardData.files);}});
$('#canvas').addEventListener('dragover',e=>e.preventDefault());$('#canvas').addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer.files.length)uploadFiles(e.dataTransfer.files);});
$('#chat').addEventListener('dragover',e=>e.preventDefault());$('#chat').addEventListener('drop',e=>{e.preventDefault();uploadTarget={chat:true};uploadFiles(e.dataTransfer.files);});
$('#node-prompt').addEventListener('input',e=>{if(e.target.id==='node-prompt-input'){const n=selectedNodes()[0];if(n)mutate(()=>n.prompt=e.target.value,{history:false,redraw:false});}});
$('#minimap').addEventListener('click',e=>{const b=bounds(),r=e.currentTarget.getBoundingClientRect(),scale=Math.min(160/(b.w+60),90/(b.h+60));mutate(p=>{p.settings.panX=innerWidth/2-(b.x+(e.clientX-r.left-10)/scale)*p.settings.zoom;p.settings.panY=innerHeight/2-(b.y+(e.clientY-r.top-10)/scale)*p.settings.zoom;},{history:false});});
window.addEventListener('beforeunload',e=>{if(state.dirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('resize',()=>{if(state.project){renderNodeTools();renderMinimap();}});
const fills={'#projectbar [data-action="share"]':'share','[data-action="project-menu"]':'more','[data-action="conversations"]':'more','[data-action="confirmation"]':'sliders','#chat [data-action="collapse-chat"]':'collapse','[data-action="expand-chat"].icon':'expand','[data-action="upload-chat"]':'plus','[data-action="styles"]':'style','[data-action="assets"].icon':'asset','[data-action="templates"].icon':'bulb','[data-action="send"]':'arrow','[data-action="add-menu"]':'plus','[data-action="assets"][aria-label="资产库"]':'asset','[data-action="tool-menu"]':'select','[data-action="settings"]':'settings','[data-action="draw"]':'paint','[data-action="minimap"]':'map','[data-action="tasks"]':'clock'};
for(const [selector,name]of Object.entries(fills))$$(selector).forEach(el=>el.innerHTML=icon(name));$$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
async function boot(){try{
  state.status=await api('/api/status');
  if(location.pathname.startsWith('/oioi/shared/')){const result=await api('/api/shared/'+location.pathname.split('/')[3]);state.project=result.project;state.assets=result.assets;state.readonly=true;document.body.classList.add('readonly');$('#save-status').textContent='只读分享';render();fit();return;}
  const id=location.pathname.match(/^\/oioi\/space\/([^/]+)/)?.[1]||originalId;await loadProject(id);if(incomingImages){state.attached=incomingImages.split(',').filter(Boolean);renderChat();}if(incomingPrompt){mutate(p=>p.settings.chatExpanded=true,{history:false});}panels.startPolling();
}catch(e){toast(e.message);$('#save-status').textContent='连接失败';panels.featureStatus('无法打开工作空间',e.message);}}
// 默认提示词：预填到 Agent 对话框，用户可修改或删掉
const DEFAULT_AGENT_PROMPT='生成场景图（1 张），水上人物划桨板场景，水上运动风格，比例为3:4。';
// 搜索框带来的提示词优先于默认提示词；mode 决定首条消息的生成类型
const incomingPrompt=new URLSearchParams(location.search).get('prompt');
let _pendingMode=new URLSearchParams(location.search).get('mode')||'';
const incomingImages=new URLSearchParams(location.search).get('image');
$('#chat-input').value=incomingPrompt||DEFAULT_AGENT_PROMPT;
boot();
export {api,state};
