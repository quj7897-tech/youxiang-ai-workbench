"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { posterLayoutHints } from "./posterLayoutHints";
import { previewReferences, productDetailRoles, referenceBackdrop, replacementReference, waterSceneAvailable } from "./previewReferences";
import catalog from "@/lib/bestsellers/catalog.json";
import ProductPoster from "./ProductPoster";
import { ReferenceTypographyControl, useReferenceTypography } from "./ReferenceTypographyControl";
import { aspectOf, isHybrid, isScene, type ProductAsset, type ReferenceAsset } from "./posterDrawing";
import "./preview.css";
import { getFontStyle, type FontDesign } from "./fontStyles";
import FontLibrary from "./FontLibrary";

export type CanvasEdits = { mode:"product"|"scene"; state:Record<string,unknown>; thumbnail:string; render?:Blob; modelGuide?:Blob; textOverlay?:Blob };
export type PosterProps = {
  frameId:string; categoryLabel:string; title:string; productImage:string|null; skuNumber:string|null;
  sceneSupported:boolean; initial:CanvasEdits|null; ratio?:string;
  templateId?:string|null; referenceUrl?:string|null; templateNote?:string; brief?:string;
  composition?:string; products?:ProductAsset[]; references?:ReferenceAsset[];
  fontDesign?:FontDesign|null; onFontDesignChange?:(value:FontDesign|null)=>void;
  onSave:(edits:CanvasEdits)=>void; onClose:()=>void;
};
function SceneSheet(props:PosterProps & {products:ProductAsset[]; main:ProductAsset|undefined; textImage:string; textPending:boolean}){
  const iframe=useRef<HTMLIFrameElement>(null);
  const [session]=useState(()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(36)).join("-"));
  const [phase,setPhase]=useState<"opening"|"loading"|"open"|"failed">("opening");
  const [slow,setSlow]=useState(false);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  const latest=useRef(props);
  useEffect(()=>{latest.current=props;},[props]);
  const connection=session+"-"+attempt;
  useEffect(()=>{
    if(phase==="open")iframe.current?.contentWindow?.postMessage({type:"youxiang:scene:typography",session:connection,
      frameId:props.frameId,image:props.textImage,pending:props.textPending},window.location.origin);
  },[phase,connection,props.frameId,props.textImage,props.textPending]);
  useEffect(()=>{
    if(phase==="open")iframe.current?.contentWindow?.postMessage({type:"youxiang:scene:font-design",session:connection,
      frameId:props.frameId,design:props.fontDesign,style:props.fontDesign?getFontStyle(props.fontDesign.styleId):null},window.location.origin);
  },[phase,connection,props.frameId,props.fontDesign]);
  useEffect(()=>{
    let finished=false, sent=false;
    const temporaryUrls:string[]=[];
    const revoke=()=>temporaryUrls.splice(0).forEach(url=>URL.revokeObjectURL(url));
    const timeout=window.setTimeout(()=>setSlow(true),12000);
    const target=window.location.origin;
    const send=(type:string,extra:Record<string,unknown>={})=>iframe.current?.contentWindow?.postMessage(
      {type,session:connection,frameId:latest.current.frameId,...extra},target);
    function receive(event:MessageEvent){
      if(event.origin!==target||event.source!==iframe.current?.contentWindow)return;
      const d=event.data,p=latest.current;
      if(finished||!d||typeof d!=="object"||d.session!==connection||d.frameId!==p.frameId)return;
      if(d.type==="youxiang:scene:ready"){
        if(sent)return;
        sent=true;
        setPhase("loading");
        const saved=p.initial?.mode==="scene"?p.initial.state:{};
        const hints=posterLayoutHints(p.brief,p.templateNote,p.references);
        const savedTitle=typeof saved.title==="string" && (p.title || saved.title!==p.categoryLabel) ? saved.title : undefined;
        const savedSubtitle=typeof saved.subtitle==="string" && !["AQUAPADDLE 站立式桨板","人物场景 · 桨板展示"].includes(saved.subtitle) ? saved.subtitle : undefined;
        const state={...saved,title:p.fontDesign?.title??savedTitle??hints.title??p.title,subtitle:p.fontDesign?.subtitle??savedSubtitle??hints.subtitle??""};
        const products=p.products.map(asset=>{
          let url=asset.url;
          // Older site drafts own a File while their page thumbnail is still decoding.
          if(!url && "file" in asset && asset.file instanceof Blob) {
            url=URL.createObjectURL(asset.file);
            temporaryUrls.push(url);
          }
          return {id:asset.id, name:asset.name, role:asset.role, url};
        });
        const context={hints,layoutHints:hints,hasSavedScene:p.initial?.mode==="scene",ratio:p.ratio||"8:5",composition:p.composition,products,skuNumber:p.skuNumber,title:p.title,brief:p.brief,
          templateNote:p.templateNote,sceneSupported:p.sceneSupported,allowCustomBoard:!p.sceneSupported,boardAssetId:p.main?.id,detailWindows:isHybrid(p.composition)};
        const normalizedRoles:Record<string,string>={"主体正面":"front","其他视角":"other","EVA 纹理":"eva","把手细节":"handle","配件":"accessory"};
        send("youxiang:scene:load",{state,context,...context,fontDesign:p.fontDesign?getFontStyle(p.fontDesign.styleId):null,productAssets:products.map(a=>({...a,role:normalizedRoles[a.role||""]||a.role}))});
        return;
      }
      if(d.type==="youxiang:scene:opened" || d.type==="youxiang:scene:failed"){
        window.clearTimeout(timeout);
        setSlow(false);
        revoke();
        if(d.type==="youxiang:scene:opened"){
          setPhase("open");setError("");
        }else{
          setPhase("failed");setError(typeof d.message==="string"?d.message:"场景素材无法载入。");
        }
        return;
      }
      if(d.type==="youxiang:scene:close"){finished=true;p.onClose();return;}
      if(d.type==="youxiang:scene:font-content" && p.fontDesign){
        p.onFontDesignChange?.({...p.fontDesign,title:String(d.title??""),subtitle:String(d.subtitle??"")});return;
      }
      if(d.type!=="youxiang:scene:save")return;
      if(p.textPending){setError("请等待参考文案处理完成，或先在文案来源中关闭参考文案。");return;}
      if(!d.state||typeof d.state!=="object"||typeof d.thumbnail!=="string"||!d.thumbnail.startsWith("data:image/jpeg;base64,")||
        !(d.render instanceof Blob)||d.render.type!=="image/png"){setError("未收到完整场景，请重新保存。");return;}
      const fontDesign=p.fontDesign?{...p.fontDesign,title:String(d.state.title??""),subtitle:String(d.state.subtitle??"")}:null;
      if(fontDesign)p.onFontDesignChange?.(fontDesign);
      finished=true;p.onSave({mode:"scene",state:{...d.state,composition:p.composition,fontDesign},thumbnail:d.thumbnail,render:d.render,
        modelGuide:d.modelGuide instanceof Blob?d.modelGuide:undefined,textOverlay:d.textOverlay instanceof Blob?d.textOverlay:undefined});
    }
    window.addEventListener("message",receive);send("youxiang:scene:hello");
    return ()=>{finished=true;window.clearTimeout(timeout);revoke();window.removeEventListener("message",receive);};
  },[connection]);
  const url="/aplus-editor/paddle-scene.html?embed=1&sceneSession="+encodeURIComponent(connection)+"&frameId="+encodeURIComponent(props.frameId)+(props.sceneSupported?"":"&customBoard=1");
  function retry(){
    setSlow(false);setError("");setPhase("opening");setAttempt(n=>n+1);
  }
  return <>{(phase!=="open"||error)&&<div className="ap-scene-status" role={error?"alert":"status"}>
    <span>{error || (slow ? "场景仍在载入，请稍候或重新载入。" : phase==="loading"?"正在载入本张商品素材…":"正在打开人物场景画布…")}</span>
    {(phase==="failed"||slow)&&<button type="button" onClick={retry}>重新载入画布</button>}
  </div>}<iframe key={connection} className="ap-scene-iframe" ref={iframe} title="人物、桨板与文字场景画布" src={url}
    onLoad={()=>iframe.current?.contentWindow?.postMessage({type:"youxiang:scene:hello",session:connection,frameId:props.frameId},window.location.origin)}/></>;

}
export default function CanvasPreview(props:PosterProps){
  const products=useMemo(()=>productDetailRoles(props.products?.length?props.products:
    props.productImage?[{id:"base-product",url:props.productImage,name:props.skuNumber||"产品主图",role:"主体正面"}]:[],props.brief||""),
    [props.products,props.productImage,props.skuNumber,props.brief]);
  const main=products.find(p=>p.role==="主体正面")||products[0];
  const canUseScene=waterSceneAvailable(main,props.sceneSupported,props.initial?.mode==="scene",props.skuNumber,props.brief||"");
  const template=props.templateId?catalog.find(t=>t.id===props.templateId):undefined;
  const references=useMemo(()=>props.references?.length?props.references:props.referenceUrl?[{url:props.referenceUrl,name:"本张参考图"}]:[],[props.references,props.referenceUrl]);
  const sources=useMemo(()=>previewReferences(references,template),[references,template]);
  const backdrop=referenceBackdrop(props.brief||"",sources,!main);
  const requested=canUseScene ? replacementReference(props.brief||"",sources) : undefined;
  const savedBoard=props.initial?.state.boardPlacement as {referenceId?:string;productId?:string}|undefined;
  const sameRequest=(props.initial?.state.boardRequestId||null)===(requested?.id||null);
  const restoredSource=sameRequest && savedBoard?.productId===main?.id ? sources.find(s=>s.id===savedBoard?.referenceId):undefined;
  const boardSource=restoredSource || requested || backdrop || sources[0];
  const canReplace=canUseScene&&!!boardSource;
  type View="product"|"scene"|"replacement";
  const initialMode=():View=>{
    if(canReplace && (requested || restoredSource))return "replacement";
    if(!canUseScene)return "product";
    if(props.initial && (!props.composition||props.initial.state.composition===props.composition))return props.initial.mode;
    if(backdrop)return "product";
    return isScene(props.composition)||!props.composition?"scene":"product";
  };
  const [mode,setMode]=useState(initialMode);
  const typography=useReferenceTypography(props.brief||"",sources,props.initial?.state.referenceTypography,aspectOf(props.ratio||"8:5"));
  const [visited,setVisited]=useState(()=>({scene:mode==="scene",product:mode==="product",replacement:mode==="replacement"}));
  const dialog=useRef<HTMLDialogElement>(null);
  const showSources=!!(references.length||template||props.brief);
  useEffect(()=>{
    const d=dialog.current;d?.showModal();const previous=document.body.style.overflow;document.body.style.overflow="hidden";
    return ()=>{d?.close();document.body.style.overflow=previous;};
  },[]);
  const switchMode=(next:View)=>{setVisited(prev=>({...prev,[next]:true}));setMode(next);};
  const save=(edits:CanvasEdits)=>props.onSave({...edits,state:{...edits.state,composition:props.composition,referenceTypography:typography.snapshot}});
  return <dialog ref={dialog} className="ap-canvas-dialog" aria-label={props.categoryLabel+"画布预览"} onCancel={e=>{e.preventDefault();props.onClose();}}>
    <div className="ap-canvas-top"><div><small>A+ 详情 / {props.categoryLabel} · {props.ratio||(mode==="scene"?"8:5":"1:1")}</small><h2>预览构图</h2></div>
      {canUseScene&&<div className="ap-tabs">{canReplace&&<button type="button" aria-pressed={mode==="replacement"} onClick={()=>switchMode("replacement")}>参考图换板</button>}<button type="button" aria-pressed={mode==="scene"} onClick={()=>switchMode("scene")}>人物划桨</button><button type="button" aria-pressed={mode==="product"} onClick={()=>switchMode("product")}>{backdrop?"参考图排版":"商品排版"}</button></div>}
      {showSources&&<details className="ap-canvas-refs"><summary>需求与对照素材</summary><div>
        {props.brief&&<p>{props.brief}</p>}
        {template&&<figure><Image unoptimized width={260} height={100} src={template.image} alt={template.title}/><figcaption>模板 · {template.title}{props.templateNote&&<span>{props.templateNote}</span>}</figcaption></figure>}
        {references.map((r,i)=><figure key={i}><Image unoptimized width={260} height={100} src={r.url} alt={r.name}/><figcaption>参考图{i+1} · {r.name}</figcaption></figure>)}
      </div></details>}
      <ReferenceTypographyControl type={typography}/>
      {props.onFontDesignChange&&<details className="ap-canvas-refs ap-canvas-font-menu"><summary>文字设计</summary><div>
        <FontLibrary value={props.fontDesign} onChange={props.onFontDesignChange}/>
      </div></details>}
      <button type="button" className="ap-canvas-close" onClick={props.onClose}>取消并返回</button>
    </div>
    {visited.scene&&<div hidden={mode!=="scene"}><SceneSheet {...props} products={products} main={main} textImage={props.fontDesign?"":typography.sceneImage} textPending={props.fontDesign?false:typography.pending} onSave={save}/></div>}
    {visited.replacement&&boardSource&&<div hidden={mode!=="replacement"}><ProductPoster {...props} typography={typography} products={products} sources={sources} backdrop={boardSource} replacement onSave={edits=>save({...edits,state:{...edits.state,boardRequestId:requested?.id||null}})}/></div>}
    {visited.product&&<div hidden={mode!=="product"}><ProductPoster {...props} typography={typography} products={products} sources={sources} backdrop={backdrop} onSave={save}/></div>}
  </dialog>;
}
