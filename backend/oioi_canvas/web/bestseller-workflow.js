// Opt-in extension. Ordinary canvas projects never get this toolbar or execution path.
export function createBestsellerWorkflow(ctx){
  const {state,mutate,save,render,adoptAssets,toast,panels,fit}=ctx;
  const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=s=>document.querySelector(s);
  const workbench=new URL(location.href);workbench.port='3002';
  const labels={queued:'排队中',running:'制作中',completed:'已完成',partial:'部分完成',failed:'制作失败',interrupted:'已中断'};
  let currentId=null,context=null,busy=false,timer=null,failures=0,selected=[],generation=0;
  const css=document.createElement('style');
  css.textContent=`#bs-canvas-tools{position:fixed;right:24px;top:94px;z-index:24;width:340px;max-width:calc(100vw - 48px);padding:12px 16px;border:1px solid #e8dcfa;border-radius:18px;background:rgba(255,255,255,.97);box-shadow:0 6px 30px #48216a10;color:#352644;font:12px/1.6 system-ui}#bs-canvas-tools[hidden]{display:none}#bs-canvas-tools .bs-head{display:flex;justify-content:space-between;gap:16px}#bs-canvas-tools .bs-buttons{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}#bs-canvas-tools button,#bs-canvas-tools a{padding:7px 11px;border:1px solid #e5daf5;border-radius:10px;background:white;color:#7741bc;text-decoration:none;cursor:pointer}#bs-canvas-tools button:disabled{opacity:.5;cursor:wait}#bs-canvas-tools .bs-main{color:white;background:#8537fc;border-color:#8537fc}#bs-canvas-tools small{color:#9383a6}#bs-canvas-tools .bs-branches{display:flex;gap:12px;flex-wrap:wrap;margin-top:6px}#bs-canvas-tools .bs-branches label{display:flex;gap:4px;align-items:center}#bs-canvas-tools input{accent-color:#8537fc}#bs-canvas-tools summary{cursor:pointer}#bs-canvas-tools .bs-error{color:#a32c53;margin:5px 0} @media(max-width:600px){#bs-canvas-tools{top:84px;right:10px;max-width:calc(100vw - 20px);font-size:12px;padding:9px 12px}#bs-canvas-tools .bs-buttons{gap:5px}#bs-canvas-tools button,#bs-canvas-tools a{padding:5px 7px}}`;
  document.head.append(css);
  const bar=document.createElement('aside');bar.id='bs-canvas-tools';bar.hidden=true;bar.setAttribute('aria-label','爆款模板工作流');document.body.append(bar);

  function active(){return !state.readonly&&state.project?.id===currentId&&state.project?.settings?.bestsellerWorkflow?.schemaVersion===1;}
  async function request(path,body){
    const r=await fetch('/api/bestsellers'+path,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30000),...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    let value;try{value=await r.json();}catch{throw Error('服务返回格式无效，请保留画布后重试。');}
    if(!r.ok)throw Error(value.error?.message||'操作未完成。');return value;
  }
  function paint(error=''){
    if(!active()){bar.hidden=true;return;}
    const expanded=bar.querySelector('details')?.open;
    bar.hidden=false;
    const running=['queued','running'].includes(context?.job?.status);
    const meta=state.project.settings.bestsellerWorkflow;
    const result=context?.job?.branches?.some(b=>b.status==='completed');
    bar.innerHTML=`<div class="bs-head"><strong>爆款模板 · 画布工作流</strong><span role="status">${context?E(labels[context.job?.status]||'准备制作'):'正在连接…'}</span></div><small>拖动节点调整布局 · 双击文字修改 · 上传到“商品输入”节点</small>${error?`<p class="bs-error" role="alert">${E(error)}</p>`:''}<details ${expanded?'open':''}><summary>选择本次制作分支（${selected.length} / ${meta.templateIds.length}）</summary><div class="bs-branches">${meta.templateIds.map((id,i)=>`<label><input type="checkbox" data-bs-template="${E(id)}" ${selected.includes(id)?'checked':''} ${busy||running?'disabled':''}>分支 ${i+1}</label>`).join('')}</div><small>删除或断开节点会阻止对应分支执行。</small></details><div class="bs-buttons"><button data-bs="edit" ${busy||running?'disabled':''}>商品资料</button><button data-bs="fit">总览</button><button data-bs="quote" class="bs-main" ${busy||running||!context?'disabled':''}>${running?'制作中…':'查看费用并制作'}</button>${result?`<button data-bs="text" ${busy||running?'disabled':''}>免费更新文字</button><a href="/api/bestsellers/jobs/${encodeURIComponent(context.job.id)}/download">下载 PNG ↓</a>`:''}<button data-bs="refresh" ${busy?'disabled':''}>${failures>=3?'重新连接':'刷新结果'}</button><a target="_top" href="${E(workbench.origin)}/bestsellers/${E(meta.templateIds[0])}?project=${E(meta.sourceProjectId)}">返回样板</a></div>`;
  }
  async function withBusy(fn){if(busy||!active())return;busy=true;paint();let message='';try{await fn();}catch(e){message=e.message;toast(message);}finally{busy=false;paint(message);}}
  async function sync(){
    if(!active()||!context?.job)return;
    const sig=context.job.id+':'+context.job.updated_at;
    if(state.project.settings.bestsellerWorkflow.synced===sig)return;
    await save();
    const version=state.project.version,revision=state.revision;
    const r=await request(`/canvas/${currentId}/sync`,{version});
    if(!active()||r.project.id!==state.project.id)return;
    // Only merge after optimistic save succeeds. Server preserves positions and user-added nodes.
    adoptAssets(r.assets);
    if(state.revision!==revision||state.gesture){state.project.version=Math.max(state.project.version,r.project.version);return;}
    state.project=r.project;state.dirty=false;render();
    $('#save-status').textContent='已保存';
  }
  function schedule(){clearTimeout(timer);if(active()&&['queued','running'].includes(context?.job?.status)&&failures<3)timer=setTimeout(()=>load(false),document.hidden?10000:2000);}
  async function load(restoreQuote=false){
    const id=currentId,round=generation;
    try{
      const c=await request(`/canvas/${id}/context`);
      if(id!==currentId||round!==generation||!active())return;
      context=c;failures=0;
      // Do not interrupt a drag/text edit with a poll-driven redraw.
      if(context.job&&!state.gesture&&!busy)await sync();
      paint();
      if(restoreQuote&&context.pending_quote)showQuote(context.pending_quote);
    }catch(e){if(id===currentId){failures++;paint(failures>=3?'暂时连不上服务，已停止查询；请点击重新连接。':e.message);}}
    schedule();
  }
  function fitWorkflow(){
    const ns=state.project.nodes;if(!ns.length)return fit();
    const left=Math.min(...ns.map(n=>n.x)),top=Math.min(...ns.map(n=>n.y));
    const width=Math.max(...ns.map(n=>n.x+n.width))-left,height=Math.max(...ns.map(n=>n.y+n.height))-top;
    const mobile=innerWidth<700,availableW=Math.max(220,innerWidth-(mobile?55:460)),availableH=Math.max(200,innerHeight-(mobile?450:230)),startY=mobile?280:135;
    const z=Math.max(.08,Math.min(1,availableW/(width+80),availableH/(height+80)));
    mutate(p=>Object.assign(p.settings,{zoom:z,panX:45+(availableW-width*z)/2-left*z,panY:startY+(availableH-height*z)/2-top*z}),{history:false});
  }
  const promptStyle=document.createElement('style');document.head.append(promptStyle);
  function boundPromptText(){
    const nodes=state.project?.settings?.bestsellerWorkflow?.schemaVersion===1?state.project.nodes.filter(n=>n.data?.bestseller?.role==='prompt'):[];
    promptStyle.textContent=nodes.map(n=>`#nodes .node[data-node-id="${CSS.escape(n.id)}"] .text-content{height:100%;min-height:0;max-height:100%;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}`).join('\n');
  }
  document.querySelector('#canvas').addEventListener('wheel',e=>{
    if(!active()||e.ctrlKey||e.metaKey)return;
    const text=e.target.closest('.text-content'),id=text?.closest('[data-node-id]')?.dataset.nodeId;
    if(text&&text.scrollHeight>text.clientHeight&&state.project.nodes.some(n=>n.id===id&&n.data?.bestseller?.role==='prompt'))e.stopPropagation();
  },{capture:true,passive:true});
  function refresh(){
    boundPromptText();
    const id=state.project?.settings?.bestsellerWorkflow?.schemaVersion===1&&!state.readonly?state.project.id:null;
    if(id===currentId){paint();return;}
    generation++;clearTimeout(timer);currentId=id;context=null;failures=0;busy=false;
    if(!id){bar.hidden=true;return;}
    selected=[...state.project.settings.bestsellerWorkflow.templateIds];paint();
    // Fit only on opening; subsequent status changes retain the user's viewport.
    fitWorkflow();load(true);
  }
  function info(){
    const node=r=>state.project.nodes.find(n=>n.data?.bestseller?.role===r&&!n.data.bestseller.template_id);
    const fields=[['title','商品标题',60],['brand','品牌',30],['selling_points','真实卖点与规格',240],['notes','视觉补充',1000]];
    if(fields.some(([r])=>!node(r)))return toast('商品资料节点被删除，请撤销删除后再编辑。');
    panels.modal('商品资料',`<form id="bs-info-form" class="stack">${fields.map(([r,label,max])=>`<label class="field"><span>${label}</span><textarea id="bs-field-${r}" rows="${r==='selling_points'?3:2}" maxlength="${max}">${E(node(r).text)}</textarea></label>`).join('')}<label class="field"><span>输出比例</span><select id="bs-ratio"><option value="banner">横幅 · 约2.44:1</option><option value="square">方图 · 1:1</option><option value="portrait">竖图 · 4:5</option></select></label><p class="help">请在“商品输入”节点上传图片；文字可在此编辑，也可双击画布文字节点。</p></form>`,`<button class="secondary" id="bs-info-cancel">返回</button><button class="primary" form="bs-info-form">保存商品资料</button>`);
    $('#bs-ratio').value=state.project.settings.bestsellerWorkflow.ratio;
    $('#bs-info-cancel').onclick=panels.close;
    $('#bs-info-form').onsubmit=e=>{e.preventDefault();const values=Object.fromEntries(fields.map(([r])=>[r,$('#bs-field-'+r).value]));const ratio=$('#bs-ratio').value;mutate(p=>{for(const [role,value] of Object.entries(values)){const n=p.nodes.find(n=>n.data?.bestseller?.role===role&&!n.data.bestseller.template_id);n.text=value;}p.settings.bestsellerWorkflow.ratio=ratio;});panels.close();};
  }
  function showQuote(q){
    const id=currentId;
    panels.modal('确认模板工作流费用',`<p>共 ${q.count} 个分支，商品图会发送给现有图像模型。</p><div class="quote-cost">¥ ${Number(q.total_cost).toFixed(2)}</div><p>${E(q.model)} · 每张 ¥${Number(q.unit_cost).toFixed(2)}</p><p class="help">确认前不调用模型。人工核对商品细节后再使用；超时不自动重复提交。</p><p class="help">报价有效至 ${new Date(q.expires_at*1000).toLocaleTimeString('zh-CN')}</p>`,`<button class="secondary" id="bs-quote-no">返回调整</button><button class="primary" id="bs-quote-yes">确认费用并开始制作</button>`);
    $('#bs-quote-no').onclick=async()=>{try{await request(`/canvas/${id}/quote/cancel`,{quote_id:q.id,confirmed:false});context.pending_quote=null;panels.close();}catch(e){toast(e.message);}};
    $('#bs-quote-yes').onclick=async e=>{
      if(id!==currentId||!active())return;
      e.currentTarget.disabled=true;
      try{
        await save();
        const j=await request(`/canvas/${id}/run`,{quote_id:q.id,confirmed:true});
        context.job=j;context.pending_quote=null;panels.close();toast('模板制作已提交，任务与结果会保存在这个画布。');await sync();paint();schedule();
      }catch(x){toast(x.message);if($('#bs-quote-yes'))$('#bs-quote-yes').disabled=false;await load(false);}
    };
  }
  bar.addEventListener('change',e=>{const id=e.target.dataset.bsTemplate;if(!id)return;if(e.target.checked)selected.push(id);else selected=selected.filter(x=>x!==id);paint();});
  bar.addEventListener('click',e=>{const action=e.target.closest('[data-bs]')?.dataset.bs;if(!action||!active())return;
    if(action==='fit')return fitWorkflow();
    if(action==='edit')return info();
    if(action==='refresh'){failures=0;return withBusy(async()=>{await save();context=await request(`/canvas/${currentId}/context`);await sync();schedule();});}
    if(action==='text')return withBusy(async()=>{await save();context.job=await request(`/canvas/${currentId}/text`,{});await sync();toast('文字排版已更新，没有调用图像模型。');});
    if(action==='quote')return withBusy(async()=>{if(!selected.length)throw Error('请至少选择一个模板分支。');await save();const q=await request(`/canvas/${currentId}/quote`,{template_ids:selected});context.pending_quote=q;showQuote(q);});
  });
  return {refresh};
}
