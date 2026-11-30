"use client";
import {useEffect,useRef,useState,type PointerEvent} from "react";
import type {FrameProduct,ProductMask,MaskPoint} from "./draft";
import {materialFile} from "./material-files";
import {brushBounds,captureMask,emptyMaskChanges,exportCutout,maskFromImage,newMaskSurface,paintMask,renderMaskView,undoMask,type MaskChanges,type MaskPosition} from "./maskRaster";
import "./product-mask.css";

type Mode="keep"|"remove"|"add"|"erase";
type Status={available:boolean;message:string};
type Entry={changes:MaskChanges;source:ProductMask["source"];points:MaskPoint[];applied:MaskPoint[]};
type Props={product:FrameProduct;onClose:()=>void;onSave:(mask:ProductMask)=>Promise<void>};

function localImage(url:string):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);
    im.onerror=()=>reject(Error("商品图片读取失败，请重新选择素材。"));im.src=url;});
}
function samePoints(a:MaskPoint[],b:MaskPoint[]) {
  return a.length===b.length && a.every((p,i)=>p.x===b[i].x&&p.y===b[i].y&&p.label===b[i].label);
}

export default function ProductMaskEditor({product,onClose,onSave}:Props){
  const dialog=useRef<HTMLDialogElement>(null),view=useRef<HTMLCanvasElement>(null);
  const scroller=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),brushCursor=useRef<HTMLSpanElement>(null);
  const mounted=useRef(true),request=useRef<AbortController|null>(null);
  const [layers,setLayers]=useState<{photo:HTMLImageElement;mask:HTMLCanvasElement}|null>(null);
  const [engine,setEngine]=useState<Status|null>(null),[mode,setMode]=useState<Mode>("keep");
  const [statusAttempt,setStatusAttempt]=useState(0);
  const [points,setPoints]=useState<MaskPoint[]>(product.mask?.points||[]);
  const [applied,setApplied]=useState<MaskPoint[]>(product.mask?.points||[]);
  const [source,setSource]=useState<ProductMask["source"]>(product.mask?.source||"manual");
  const [cutout,setCutout]=useState(false),[zoom,setZoom]=useState(0),[diameter,setDiameter]=useState(26);
  const [busy,setBusy]=useState<"predict"|"save"|null>(null),[problem,setProblem]=useState("");
  const [revision,setRevision]=useState(0),[undoCount,setUndoCount]=useState(0),[changed,setChanged]=useState(false);
  const history=useRef<Entry[]>([]),stroke=useRef<{id:number;last:MaskPosition;entry:Entry}|null>(null);
  const pendingPoints=!samePoints(points,applied);

  useEffect(()=>{
    let active=true;
    mounted.current=true;const d=dialog.current;d?.showModal();
    let temporary="";
    async function load(){
      const url=product.url || (product.file && (temporary=URL.createObjectURL(product.file)));
      if(!url)throw Error("找不到原始商品图。");
      const [photo,saved]=await Promise.all([localImage(url),product.mask?localImage(product.mask.cutoutUrl):undefined]);
      if(active)setLayers({photo,mask:newMaskSurface(photo,saved)});
    }
    void load().catch(e=>{if(active)setProblem(e instanceof Error?e.message:"原图读取失败。");});
    return ()=>{active=false;mounted.current=false;request.current?.abort();d?.close();if(temporary)URL.revokeObjectURL(temporary);};
  },[product]);

  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/aplus/sam2/status",{signal:controller.signal,cache:"no-store"}).then(async r=>{
      if(!r.ok)throw Error();const status=await r.json() as Status;
      if(!controller.signal.aborted){setEngine(status);if(!status.available)setMode("erase");}
    }).catch(()=>{if(!controller.signal.aborted){setEngine({available:false,message:"无法连接 SAM 2 服务。可以用画笔修正。"});setMode("erase");}});
    return ()=>controller.abort();
  },[statusAttempt]);

  useEffect(()=>{if(layers&&view.current)renderMaskView(view.current,layers.photo,layers.mask,cutout);},[layers,cutout,revision]);
  function limitHistory(){
    const list=history.current;
    const maxBytes=64*1024*1024;
    while(list.length>1 && (list.length>10 || list.reduce((sum,item)=>sum+item.changes.bytes,0)>maxBytes))list.shift();
    setUndoCount(list.length);
  }
  function remember(wholeImage=true){
    if(!layers)return;
    const entry={changes:emptyMaskChanges(),source,points,applied};
    if(wholeImage)captureMask(layers.mask,entry.changes);
    history.current.push(entry);
    limitHistory();
    return entry;
  }
  function refresh(){setRevision(r=>r+1);setChanged(true);setProblem("");}
  function undo(){
    const entry=history.current.pop();if(!entry||!layers)return;
    undoMask(layers.mask,entry.changes);setPoints(entry.points);setApplied(entry.applied);setSource(entry.source);
    setUndoCount(history.current.length);refresh();
  }
  async function infer(){
    if(!layers||busy||!engine?.available||!points.some(p=>p.label===1))return;
    setBusy("predict");setProblem("");const ctrl=new AbortController();request.current=ctrl;
    let resultUrl="";
    try{
      const form=new FormData();form.append("file",await materialFile(product));form.append("points",JSON.stringify(points));
      const response=await fetch("/api/aplus/sam2/segment",{method:"POST",body:form,signal:ctrl.signal});
      if(!response.ok){const body=await response.json().catch(()=>null);
        const msg=String(body?.error?.message||"SAM 2 暂未返回蒙版。");
        if(response.status===503&&mounted.current)setEngine({available:false,message:msg});
        throw Error(msg);}
      resultUrl=URL.createObjectURL(await response.blob());
      const out=await localImage(resultUrl);
      if(!mounted.current||ctrl.signal.aborted)return;
      remember();maskFromImage(layers.mask,out);setSource("sam2");setApplied([...points]);setCutout(false);refresh();
    }catch(e){if(!ctrl.signal.aborted && mounted.current)setProblem(e instanceof Error?e.message:"SAM 2 识别失败。");}
    finally{if(resultUrl)URL.revokeObjectURL(resultUrl);if(mounted.current)setBusy(null);}
  }
  function position(e:PointerEvent<HTMLCanvasElement>){
    const box=e.currentTarget.getBoundingClientRect();
    return {x:Math.min(1,Math.max(0,(e.clientX-box.left)/box.width)),y:Math.min(1,Math.max(0,(e.clientY-box.top)/box.height))};
  }
  function moveBrushCursor(e:PointerEvent<HTMLCanvasElement>,point:MaskPosition){
    const cursor=brushCursor.current;
    if(!cursor||!layers)return;
    const width=e.currentTarget.getBoundingClientRect().width;
    const size=diameter*width/layers.mask.width;
    cursor.style.width=size+"px";cursor.style.height=size+"px";
    cursor.style.left=point.x*100+"%";cursor.style.top=point.y*100+"%";
    cursor.hidden=false;
  }
  function paint(entry:Entry,from:MaskPosition,to:MaskPosition){
    if(!layers)return;
    const rect=brushBounds(layers.mask,from,to,diameter);
    captureMask(layers.mask,entry.changes,rect);
    paintMask(layers.mask,from,to,diameter,mode==="add");
    if(view.current)renderMaskView(view.current,layers.photo,layers.mask,false,rect);
  }
  function down(e:PointerEvent<HTMLCanvasElement>){
    if(!layers||busy||cutout||e.button!==0||stroke.current)return;
    const point=position(e);
    if(mode==="keep"||mode==="remove"){
      if(!engine?.available)return;
      if(points.length>=32){setProblem("最多可放 32 个提示点。可先撤回标记再调整。");return;}
      setPoints([...points,{...point,label:mode==="keep"?1:0}]);setProblem("");return;
    }
    const entry=remember(false);
    if(!entry)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current={id:e.pointerId,last:point,entry};
    moveBrushCursor(e,point);paint(entry,point,point);setChanged(true);setProblem("");
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    if(!layers)return;
    const point=position(e);moveBrushCursor(e,point);
    const current=stroke.current;
    if(current?.id!==e.pointerId)return;
    if(point.x!==current.last.x||point.y!==current.last.y)paint(current.entry,current.last,point);
    current.last=point;
  }
  function finish(e:PointerEvent<HTMLCanvasElement>){
    if(stroke.current?.id!==e.pointerId)return;
    stroke.current=null;limitHistory();
  }
  function changeZoom(next:number){
    const scroll=scroller.current, previous=stage.current?.getBoundingClientRect();
    if(!scroll||!previous){setZoom(next);return;}
    const viewport=scroll.getBoundingClientRect();
    const centerX=(viewport.left+scroll.clientWidth/2-previous.left)/previous.width;
    const centerY=(viewport.top+scroll.clientHeight/2-previous.top)/previous.height;
    setZoom(next);
    requestAnimationFrame(()=>{
      const current=stage.current?.getBoundingClientRect();
      if(!current)return;
      scroll.scrollLeft+=current.left+current.width*centerX-viewport.left-scroll.clientWidth/2;
      scroll.scrollTop+=current.top+current.height*centerY-viewport.top-scroll.clientHeight/2;
    });
  }
  async function save(){
    if(!layers||busy||pendingPoints)return;setBusy("save");setProblem("");
    try{const cutoutUrl=await exportCutout(layers.photo,layers.mask);
      if(mounted.current)await onSave({cutoutUrl,source,points:applied});
    }catch(e){if(mounted.current)setProblem(e instanceof Error?e.message:"保存失败，请重试。");}
    finally{if(mounted.current)setBusy(null);}
  }
  const controlsDisabled=!!busy||!layers;
  return <dialog ref={dialog} className="yx-mask-dialog" aria-label="调整商品蒙版" onCancel={e=>{e.preventDefault();if(busy!=="save")onClose();}}>
    <header><div><h2>调整商品蒙版</h2><p>{product.name}</p></div>
      <button type="button" onClick={onClose} disabled={busy==="save"}>关闭</button></header>
    <div className="yx-mask-body"><div className="yx-mask-column">
      <div className="yx-mask-views"><button type="button" aria-pressed={!cutout} onClick={()=>setCutout(false)}>蒙版叠加</button>
        <button type="button" aria-pressed={cutout} onClick={()=>setCutout(true)}>透明预览</button>
        <label>缩放<select aria-label="画布缩放" value={zoom} onChange={e=>changeZoom(Number(e.target.value))}>
          <option value={0}>适应窗口</option>{[.5,1,2,4].map(n=><option key={n} value={n}>原图 {n*100}%</option>)}</select></label></div>
      <div ref={scroller} className="yx-mask-scroll">
        {layers?<div ref={stage} className="yx-mask-stage" style={{width:zoom?layers.mask.width*zoom:`min(100%, ${52*layers.mask.width/layers.mask.height}vh)`}}>
          <canvas ref={view} width={layers.mask.width} height={layers.mask.height} aria-label="商品蒙版画布" style={{imageRendering:zoom>=2?"pixelated":"auto"}} onPointerDown={down} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onPointerLeave={()=>{if(brushCursor.current)brushCursor.current.hidden=true;}}/>
          {!cutout&&(mode==="erase"||mode==="add")&&<span ref={brushCursor} className="yx-mask-brush" aria-hidden="true" hidden/>}
          {!cutout&&points.map((p,i)=><span key={i} className={"yx-mask-pin "+(p.label?"positive":"negative")} style={{left:p.x*100+"%",top:p.y*100+"%"}} aria-hidden="true">{p.label?"+":"−"}</span>)}
        </div>:<p role="status">正在读取原始商品图…</p>}
      </div>
      <small>{cutout?"棋盘格表示透明区域。":"紫色表示保留区域。检查细绳或板缘时，可放大到原图 200% 并用 1 px 画笔修边。"}</small>
    </div><aside>
      <h3>SAM 2 识别</h3>
      <p role="status">{engine?.available?"抠整件商品时，在两端和中间分别加保留点。墙面、阴影等误选区域可加排除点。":engine?.message||"正在检查模型状态…"}</p>
      {engine&&!engine.available&&<button type="button" className="yx-mask-link" disabled={!!busy} onClick={()=>{setEngine(null);setStatusAttempt(n=>n+1);}}>重新检测 SAM 2</button>}
      <div className="yx-mask-tools">{([["keep","保留点"],["remove","排除点"]] as const).map(([key,name])=>
        <button key={key} type="button" disabled={controlsDisabled||!engine?.available} aria-pressed={mode===key&&!cutout} onClick={()=>{setMode(key);setCutout(false);}}>{name}</button>)}</div>
      <button type="button" className="yx-mask-infer" disabled={controlsDisabled||!engine?.available||!points.some(p=>p.label===1)} onClick={()=>void infer()}>{busy==="predict"?"识别中…":"用 SAM 2 生成蒙版"}</button>
      {points.length>0&&<button type="button" className="yx-mask-link" disabled={!!busy} onClick={()=>setPoints(p=>p.slice(0,-1))}>撤回标记</button>}
      {pendingPoints&&<button type="button" className="yx-mask-link" disabled={!!busy} onClick={()=>setPoints(applied)}>放弃本次标记</button>}
      <h3>画笔修正</h3><div className="yx-mask-tools">{([["add","补涂商品"],["erase","擦除背景"]] as const).map(([key,name])=>
        <button key={key} type="button" disabled={controlsDisabled||pendingPoints} aria-pressed={mode===key&&!cutout} onClick={()=>{setMode(key);setCutout(false);}}>{name}</button>)}</div>
      <label>画笔直径 <output>{diameter} px</output><input aria-label="画笔直径" type="range" min={1} max={120} value={diameter} onChange={e=>setDiameter(+e.target.value)}/></label>
      <div className="yx-mask-tools"><button type="button" disabled={controlsDisabled||!undoCount} onClick={undo}>撤销蒙版修改</button>
        <button type="button" disabled={controlsDisabled||pendingPoints} onClick={()=>{if(!layers)return;remember();layers.mask.getContext("2d")?.clearRect(0,0,layers.mask.width,layers.mask.height);setSource("manual");setApplied([]);setPoints([]);setMode("add");setCutout(false);refresh();}}>从空白描绘</button></div>
      {pendingPoints&&<p>标记已更改。请重新识别或放弃本次标记。</p>}
      {problem&&<p role="alert" className="yx-mask-error">{problem}</p>}
    </aside></div>
    <footer><span>{source==="sam2"?"蒙版来源：SAM 2":product.mask||changed?"蒙版来源：手动修正":"初始蒙版沿用原图透明度"} · 仅应用到本张画面</span>
      <button type="button" className="yx-mask-save" disabled={controlsDisabled||pendingPoints||(!changed&&!product.mask)} onClick={()=>void save()}>{busy==="save"?"正在保存…":"保存商品蒙版"}</button></footer>
  </dialog>;
}
