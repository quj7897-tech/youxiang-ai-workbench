"use client";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { posterLayoutHints } from "./posterLayoutHints";
import { photoBounds, pointOnPhoto, savedBoardPlacement, translatedQuad, validBoardQuad, type BoardPlacement } from "./boardProjection";
import { useBoardReplacement } from "./useBoardReplacement";
import type { BoardPoint, BoardQuad } from "./replacementTarget";
import type { PreviewReference } from "./previewReferences";
import type { ReferenceTypography } from "./ReferenceTypographyControl";
import type { PosterProps } from "./CanvasPreview";
import { aspectOf, clamp, drawPoster, hasAlpha, initialPoster, isScene, loadLocalImage, type Box, type Detail, type Layout, type ProductAsset } from "./posterDrawing";
import { getFontStyle } from "./fontStyles";

type Layer = "product" | "person" | "background" | "text" | "detail0" | "detail1";
const detailLabels = ["细节窗一","细节窗二"];
const colorOptions = ["#252431","#ffffff","#24505a","#6b32a8"];
function Range({label,value,min,max,format,change,step=1}:{label:string;value:number;min:number;max:number;format?:string;step?:number;change:(n:number)=>void}){
  return <label>{label}<output>{value}{format}</output><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e=>change(Number(e.target.value))}/></label>;
}
function toDataURL(file:File):Promise<string>{
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error("图片读取失败"));reader.onload=()=>resolve(String(reader.result));reader.readAsDataURL(file);});
}
async function layerImage(file:File,person:boolean){
  if(!["image/png","image/webp","image/jpeg"].includes(file.type) || file.size>20*1024*1024)throw Error("请选择 20 MB 以内的 PNG、WebP 或 JPG 图片。");
  const img=await loadLocalImage(await toDataURL(file));
  if(person && !hasAlpha(img))throw Error("人物图层需要透明底的人物抠图，请上传带透明通道的 PNG 或 WebP。");
  const scale=Math.min(1,2000/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const context=canvas.getContext("2d");if(!context)throw Error("无法读取图片");
  context.drawImage(img,0,0,canvas.width,canvas.height);return canvas.toDataURL(person?"image/webp":"image/jpeg",.94);
}
function useImages(products:ProductAsset[],backgroundUrl:string,personUrl:string){
  const [loaded, setLoaded]=useState<Record<string,{url:string;image:HTMLImageElement|null}>>({});
  const pending=useRef(new Map<string,Promise<HTMLImageElement|null>>());
  useEffect(()=>{
    let active=true;
    const list=products.map(p=>[p.id,p.url]);
    if(backgroundUrl)list.push(["$background",backgroundUrl]);
    if(personUrl)list.push(["$person",personUrl]);
    const needed=new Set(list.map(([,url])=>url));
    for(const url of pending.current.keys())if(!needed.has(url))pending.current.delete(url);
    for(const [id,url] of list){
      let image=pending.current.get(url);
      if(!image){image=loadLocalImage(url).catch(()=>null);pending.current.set(url,image);}
      image.then(result=>{
        if(active)setLoaded(prev=>prev[id]?.url===url?prev:{...prev,[id]:{url,image:result}});
      });
    }
    return ()=>{active=false;};
  },[products,backgroundUrl,personUrl]);
  const available:Record<string,HTMLImageElement>={};
  const failed=new Set<string>();
  function include(id:string,url:string){
    const record=loaded[id];if(!url||record?.url!==url)return;
    if(record.image)available[id]=record.image;else failed.add(id);
  }
  for(const p of products)include(p.id,p.url);
  include("$background",backgroundUrl);include("$person",personUrl);
  return {available,failed};
}
export default function ProductPoster(props:PosterProps & {products:ProductAsset[]; sources:PreviewReference[]; backdrop?:PreviewReference; replacement?:boolean; typography:ReferenceTypography}) {
  const referenceOnly=props.products.length===0;
  const detailSources=referenceOnly?props.sources:props.products;
  const [layout,setLayout]=useState(()=>{
    const saved=props.initial?.mode==="product"?props.initial.state:{};
    const hints=posterLayoutHints(props.brief,props.templateNote,props.references);
    const initial=initialPoster(saved,props.products,props.title,props.composition,props.templateId,hints);
    if(props.fontDesign){
      initial.title=props.fontDesign.title;
      initial.subtitle=props.fontDesign.subtitle;
      const savedDesign=saved.fontDesign as {styleId?:string}|undefined;
      if(savedDesign?.styleId!==props.fontDesign.styleId)initial.color=getFontStyle(props.fontDesign.styleId)?.color||initial.color;
    }
    if(!props.title && saved.title===props.categoryLabel)initial.title=hints.title??"";
    // Save a stable reference ID, leaving full-resolution uploads in the frame's materials.
    if(!("backdropId" in saved) || initial.backdropId && !props.sources.some(s=>s.id===initial.backdropId))initial.backdropId=props.backdrop?.id||"";
    if(props.replacement&&props.backdrop){
      initial.backdropId=props.backdrop.id;
      initial.backgroundUrl="";
      initial.boardPlacement=savedBoardPlacement(saved.boardPlacement,props.backdrop.id,initial.mainId);
    }
    if(referenceOnly){
      const savedDetails=Array.isArray(saved.details)?saved.details:[];
      initial.details=initial.details.map((d,i)=>({...d,assetId:props.sources.find(s=>s.id===savedDetails[i]?.assetId)?.id||props.sources[i]?.id||props.sources[0]?.id||"",leader:false}));
    }
    return initial;
  });
  const [layer,setLayer]=useState<Layer>(referenceOnly?"background":"product");
  const previousDesign=useRef(props.fontDesign);
  useEffect(()=>{
    const previous=previousDesign.current;
    previousDesign.current=props.fontDesign;
    if(!props.fontDesign)return;
    if(previous?.styleId===props.fontDesign.styleId && previous.title===props.fontDesign.title && previous.subtitle===props.fontDesign.subtitle)return;
    const next=props.fontDesign;
    setLayout(old=>({...old,title:next.title,subtitle:next.subtitle,
      color:previous?.styleId===next.styleId?old.color:getFontStyle(next.styleId)?.color||old.color}));
  },[props.fontDesign]);
  const [selectTarget,setSelectTarget]=useState(false);
  const [error,setError]=useState(""),[saving,setSaving]=useState(false),[loading,setLoading]=useState(false);
  const backdrop=props.sources.find(s=>s.id===layout.backdropId);
  const backgroundUrl=layout.backgroundUrl||backdrop?.url||"";
  const alreadyPrinted=!!backdrop && !layout.backgroundUrl && !props.replacement && props.typography.source?.id===backdrop.id;
  const design=props.fontDesign?getFontStyle(props.fontDesign.styleId):undefined;
  const textArt=alreadyPrinted||design?null:props.typography.image;
  const imageAssets=useMemo(()=>referenceOnly?props.sources.filter(s=>layout.details.some(d=>d.enabled&&d.assetId===s.id)):props.products,[referenceOnly,props.sources,props.products,layout.details]);
  const {available:images,failed}=useImages(imageAssets,backgroundUrl,layout.personUrl);
  const aspect=aspectOf(props.ratio),canvas=useRef<HTMLCanvasElement>(null);
  const boxes=useRef<ReturnType<typeof drawPoster>|null>(null);
  const drag=useRef<{pointerId:number;layer:Layer;dx:number;dy:number}|null>(null);
  const detailIndex=layer==="detail0"?0:layer==="detail1"?1:-1, detail=layout.details[detailIndex];
  const selectedProduct=props.products.find(product=>product.id===layout.mainId);
  const confirmedAlpha=!!selectedProduct?.mask?.cutoutUrl && selectedProduct.url===selectedProduct.mask.cutoutUrl;
  const board=useBoardReplacement(!!props.replacement,images.$background,images[layout.mainId],
    props.sceneSupported && layout.mainId===props.products[0]?.id,confirmedAlpha,layout.backdropId,layout.mainId,layout.boardPlacement);
  const [adjust,setAdjust]=useState(false),[showOriginal,setShowOriginal]=useState(false);
  const [marking,setMarking]=useState<BoardPoint[]|null>(null);
  const boardDrag=useRef<{id:number;start:BoardPoint;quad:BoardQuad;corner:number}|null>(null);
  const markNames=["左上","右上","右下","左下"];
  const photo=images.$background;
  const frame=photo?photoBounds(photo.naturalWidth,photo.naturalHeight,aspect):null;
  const [history,setHistory]=useState<Layout[]>([]);
  function checkpoint(){setHistory(old=>[...old.slice(-19),layout]);}
  function patch(fields:Partial<Layout>,remember=true){if(remember)checkpoint();setLayout(old=>({...old,...fields}));}
  function patchDetail(index:number,fields:Partial<Detail>,remember=true){
    if(remember)checkpoint();
    setLayout(old=>({...old,details:old.details.map((d,i)=>i===index?{...d,...fields}:d)}));
  }
  function choose(next:Layer){setLayer(next);setSelectTarget(false);}
  function updateBoard(quad:BoardQuad,reversed=board.placement?.reversed??false,remember=true){
    const boardPlacement:BoardPlacement={referenceId:layout.backdropId,productId:layout.mainId,quad,reversed};
    patch({boardPlacement},remember);
  }
  useEffect(()=>{
    const c=canvas.current;if(!c)return;
    boxes.current=drawPoster(c,layout,images,aspect,1050,props.replacement?{quad:board.quad,composite:showOriginal?null:board.composite}:undefined,showOriginal?null:textArt,design);
    if(!props.replacement||!frame||(!adjust&&!marking))return;
    const ctx=c.getContext("2d");if(!ctx)return;
    const pts=marking || board.quad || [];
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.lineWidth=2;
    const rendered=pts.map(p=>({x:(p.x*frame.w+frame.x)*c.width,y:(p.y*frame.h+frame.y)*c.height}));
    ctx.beginPath();rendered.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
    if(!marking)ctx.closePath();ctx.strokeStyle="#a772ff";ctx.stroke();
    for(const [i,p] of rendered.entries()){
      ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);ctx.fillStyle="#5928a2";ctx.fill();ctx.strokeStyle="white";ctx.stroke();
      ctx.font="bold 13px sans-serif";ctx.strokeStyle="#2f1e42";ctx.strokeText(markNames[i],p.x+9,p.y-8);ctx.fillStyle="white";ctx.fillText(markNames[i],p.x+9,p.y-8);
    }
    ctx.restore();
  });
  function coords(e:PointerEvent<HTMLCanvasElement>){
    const r=e.currentTarget.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};
  }
  function center(key:Layer){
    if(key==="text")return {x:layout.textX,y:layout.textY};
    if(key==="person")return {x:layout.personX,y:layout.personY};
    if(key.startsWith("detail"))return layout.details[key==="detail0"?0:1];
    return {x:layout.imageX,y:layout.imageY};
  }
  function position(key:Layer,x:number,y:number,remember=true){
    x=clamp(x,.01,.99);y=clamp(y,.01,.99);
    if(key==="text")patch({textX:x,textY:y},remember);
    else if(key==="person")patch({personX:x,personY:y},remember);
    else if(key==="detail0"||key==="detail1")patchDetail(key==="detail0"?0:1,{x,y},remember);
    else if(key==="product")patch({imageX:x,imageY:y},remember);
  }
  function down(e:PointerEvent<HTMLCanvasElement>){
    if(e.button!==0||!boxes.current)return;
    const p=coords(e),x=p.x*1000,y=p.y*1000/aspect;
    if(props.replacement&&frame&&(marking||adjust)&&!showOriginal){
      const point=pointOnPhoto(p,frame);
      if(point.x<0||point.x>1||point.y<0||point.y>1)return;
      if(marking){
        const next=[...marking,point];
        if(next.length<4)setMarking(next);
        else if(validBoardQuad(next)){updateBoard(next);setMarking(null);setAdjust(true);setError("");}
        else{setError("四角需依次沿板面外围点击，且不能交叉。请重新点选。");setMarking([]);}
        return;
      }
      if(board.quad){
        const rect=e.currentTarget.getBoundingClientRect();
        const corner=board.quad.findIndex(q=>Math.hypot((q.x-point.x)*frame.w*rect.width,(q.y-point.y)*frame.h*rect.height)<19);
        const pbox=boxes.current.product;
        if(corner!==-1||(x>=pbox.x&&x<=pbox.x+pbox.w&&y>=pbox.y&&y<=pbox.y+pbox.h)){
          checkpoint();boardDrag.current={id:e.pointerId,start:point,quad:board.quad,corner};
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
      return;
    }
    const hit=(b:Box)=>b.w>0&&x>=b.x-3&&x<=b.x+b.w+3&&y>=b.y-3&&y<=b.y+b.h+3;
    const {product,text,person,insets}=boxes.current;
    if(selectTarget && detailIndex>=0){
      if(!hit(product)){setError("请在主体产品图的范围内点选引线落点。");return;}
      patchDetail(detailIndex,{targetX:clamp((x-product.x)/product.w,0,1),targetY:clamp((y-product.y)/product.h,0,1),leader:true});
      setError("");setSelectTarget(false);return;
    }
    const next = hit(text)?"text":hit(insets[1])?"detail1":hit(insets[0])?"detail0":hit(person)?"person":hit(product)?"product":null;
    if(!next || (next==="product"&&props.replacement))return;
    checkpoint();choose(next);const c=center(next);
    e.currentTarget.setPointerCapture(e.pointerId);drag.current={pointerId:e.pointerId,layer:next,dx:p.x-c.x,dy:p.y-c.y};
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    const editing=boardDrag.current;
    if(editing&&editing.id===e.pointerId&&frame){
      const p=pointOnPhoto(coords(e),frame);
      const next=editing.corner===-1 ? translatedQuad(editing.quad,p.x-editing.start.x,p.y-editing.start.y) :
        editing.quad.map((q,i)=>i===editing.corner?{x:clamp(p.x,0,1),y:clamp(p.y,0,1)}:q);
      if(validBoardQuad(next))updateBoard(next,board.placement?.reversed,false);
      return;
    }
    const d=drag.current;if(!d||d.pointerId!==e.pointerId)return;
    const p=coords(e);position(d.layer,p.x-d.dx,p.y-d.dy,false);
  }
  async function upload(file:File|undefined,kind:"person"|"background"){
    if(!file)return;setError("");setLoading(true);
    try{const url=await layerImage(file,kind==="person");patch(kind==="person"?{personUrl:url}:{backgroundUrl:url,backdropId:"",backgroundZoom:1,backgroundX:.5,backgroundY:.5});}
    catch(e){setError(e instanceof Error?e.message:"图片读取失败。");}finally{setLoading(false);}
  }
  const needed=layout.details.filter(d=>d.enabled).map(d=>d.assetId);
  if(layout.mainId)needed.push(layout.mainId);
  if(backgroundUrl)needed.push("$background");if(layout.personUrl)needed.push("$person");
  const ready=!props.typography.pending && needed.length>0 && needed.every(id=>!!images[id]) && (!props.replacement||!!board.composite);
  const failedLayer=needed.find(id=>failed.has(id));
  async function save(){
    if(saving||!ready)return;setSaving(true);setError("");
    try{
      const out=document.createElement("canvas");drawPoster(out,layout,images,aspect,2000,props.replacement?board:undefined,textArt,design);
      const render=await new Promise<Blob>((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(Error("保存失败")),"image/png"));
      let modelGuide:Blob|undefined,textOverlay:Blob|undefined;
      if(design){
        drawPoster(out,layout,images,aspect,2000,props.replacement?board:undefined,null,design,"withoutText");
        modelGuide=await new Promise<Blob>((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(Error("保存失败")),"image/png"));
        drawPoster(out,layout,images,aspect,2000,props.replacement?board:undefined,null,design,"textOnly");
        textOverlay=await new Promise<Blob>((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(Error("保存失败")),"image/png"));
      }
      drawPoster(out,layout,images,aspect,600,props.replacement?board:undefined,textArt,design);
      const fontDesign=props.fontDesign?{...props.fontDesign,title:layout.title,subtitle:layout.subtitle}:null;
      if(fontDesign)props.onFontDesignChange?.(fontDesign);
      props.onSave({mode:"product",state:{...layout,fontDesign,boardPlacement:props.replacement?board.placement:undefined,referenceOnly,backgroundReference:backdrop?.label||""},render,modelGuide,textOverlay,thumbnail:out.toDataURL("image/jpeg",.87)});
    }catch{setSaving(false);setError("无法保存这张图，请检查素材并重试。");}
  }
  const layers:[Layer,string][]=[["background",referenceOnly?"参考底图":"背景"],["text","文案"],["detail0",detailLabels[0]],["detail1",detailLabels[1]],["person","人物图层"]];
  if(!referenceOnly)layers.unshift(["product","商品"]);
  return <div className="ap-canvas-body">
    <section className="ap-canvas-stage">
      <div className="ap-stage-toolbar"><strong>{props.replacement?"参考图换板":referenceOnly?"参考图构图":isScene(props.composition)?"场景排版":"商品排版"}</strong><button type="button" disabled={!history.length} onClick={()=>{setLayout(history[history.length-1]);setHistory(old=>old.slice(0,-1));}}>撤销</button></div>
      <canvas aria-label={props.replacement?"参考图换板画布，可调整商品板面四角":referenceOnly?"参考图构图画布，可拖动新增文字和细节窗":"商品海报画布，可拖动商品、人物、文字与细节窗"} ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={()=>{drag.current=null;boardDrag.current=null;}} onPointerCancel={()=>{drag.current=null;boardDrag.current=null;}} style={{aspectRatio:aspect}}/>
      <p role="status">{props.replacement&&marking?"依次点击原桨板外接四角，下一点为"+markNames[marking.length]+"。":
        props.replacement&&adjust?"拖动四角调整透视，拖动板面内部移动整块板。":
        props.replacement&&showOriginal?"正在查看替换前的参考图。":
        props.replacement&&board.composite?(board.restoredOcclusion?"已替换板面，并保留原图中脚和桨的遮挡。":"已对位产品板面，请对照原图检查原板边缘、脚和桨的遮挡。"):
        props.replacement&&!photo?"正在载入参考照片…":
        props.replacement&&board.texture===null?"暂时无法从这张产品图分离板面，请选择透明底的桨板正面图。":
        props.replacement&&!board.quad?"尚未定位原板。点击「标记原板四角」指定放置位置。":
        props.replacement?"正在准备产品板面…":selectTarget?"在主体产品图上点选引线的终点。":referenceOnly||backdrop?"底图中的人物和文字随整张图片取景。新增的图层可单独拖动。":"点选画面中的图层可以拖动，也可以使用右侧位置设置。"}</p>
    </section>
    <aside className="ap-canvas-settings">
      <h3>图层</h3>
      <div className="ap-layer-tabs">{layers.map(([key,label])=><button key={key} type="button" aria-pressed={layer===key} onClick={()=>choose(key)}>{label}</button>)}</div>
      {layer==="product"&&<>
        <label>主体产品图<select value={layout.mainId} onChange={e=>{patch({mainId:e.target.value,boardPlacement:undefined});setMarking(null);}}>{props.products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {props.replacement&&<>
          <label>要替换桨板的参考图<select value={layout.backdropId} onChange={e=>{patch({backdropId:e.target.value,boardPlacement:undefined});setMarking(null);setShowOriginal(false);}}>{props.sources.map(s=><option key={s.id} value={s.id}>{s.label} · {s.name}</option>)}</select></label>
          <div className="ap-board-tools">
            <button type="button" aria-pressed={showOriginal} disabled={!photo} onClick={()=>{setShowOriginal(!showOriginal);setMarking(null);setAdjust(false);}}>{showOriginal?"查看换板效果":"对比原参考图"}</button>
            {board.quad&&<button type="button" aria-pressed={adjust} onClick={()=>{setAdjust(!adjust);setMarking(null);setShowOriginal(false);}}>{adjust?"完成位置调整":"调整板面四角"}</button>}
            <button type="button" disabled={!photo} onClick={()=>{setMarking(marking?null:[]);setShowOriginal(false);setAdjust(false);setError("");}}>{marking?"取消标记":"标记原板四角"}</button>
            {board.quad&&<button type="button" onClick={()=>{updateBoard(board.quad!,!board.placement?.reversed);setShowOriginal(false);}}>调换板头板尾</button>}
          </div>
        </>}
        {!props.replacement&&<Range label="商品大小" min={15} max={220} value={Math.round(layout.zoom*100)} format="%" change={v=>patch({zoom:v/100})}/>}
      </>}
      {layer==="person"&&<>
        <label>上传透明底人物图<input type="file" accept="image/png,image/webp" disabled={loading} onChange={e=>{void upload(e.target.files?.[0],"person");e.target.value="";}}/></label>
        {layout.personUrl&&<><button type="button" className="ap-text-control" onClick={()=>patch({personUrl:""})}>移除人物图层</button>
          <Range label="人物大小" min={10} max={300} value={Math.round(layout.personZoom*100)} format="%" change={v=>patch({personZoom:v/100})}/></>}
      </>}
      {layer==="background"&&props.replacement&&<label>参考场景<select value={layout.backdropId} onChange={e=>{patch({backdropId:e.target.value,boardPlacement:undefined});setMarking(null);}}>{props.sources.map(s=><option key={s.id} value={s.id}>{s.label} · {s.name}</option>)}</select></label>}
      {layer==="background"&&!props.replacement&&<>
        {props.sources.length>0&&<label>底图来源<select value={backdrop?.id||""} onChange={e=>patch({backdropId:e.target.value,backgroundUrl:"",backgroundX:.5,backgroundY:.5,backgroundZoom:1})}>
          <option value="">{layout.backgroundUrl?"上传的背景":"纯色背景"}</option>
          {props.sources.map(s=><option key={s.id} value={s.id}>{s.label} · {s.name}</option>)}</select></label>}
        <label>底色<input type="color" value={layout.background} onChange={e=>patch({background:e.target.value})}/></label>
        <label>上传场景背景<input type="file" accept="image/png,image/jpeg,image/webp" disabled={loading} onChange={e=>{void upload(e.target.files?.[0],"background");e.target.value="";}}/></label>
        {layout.backgroundUrl&&<button type="button" className="ap-text-control" onClick={()=>patch({backgroundUrl:""})}>移除背景图</button>}
        {backgroundUrl&&<><Range label="底图取景倍率" min={1} max={4} step={.1} format="×" value={layout.backgroundZoom} change={v=>patch({backgroundZoom:v})}/>
          <div className="ap-two"><Range label="底图水平取景" min={0} max={100} format="%" value={Math.round(layout.backgroundX*100)} change={v=>patch({backgroundX:v/100})}/>
          <Range label="底图垂直取景" min={0} max={100} format="%" value={Math.round(layout.backgroundY*100)} change={v=>patch({backgroundY:v/100})}/></div></>}
      </>}
      {layer==="text"&&<>
        {design&&<p>已选文字设计：{design.name}。返回编辑页可更换样式。</p>}
        {props.typography.source&&<p>{alreadyPrinted?"底图已含这份文案。要单独调整提取文字，请先选择另一张底图。":"参考文案逐行编辑、字号和位置可在顶部的「参考文案」菜单中调整。"}</p>}
        <label>标题<textarea maxLength={90} value={layout.title} onChange={e=>patch({title:e.target.value})} onBlur={()=>{if(props.fontDesign)props.onFontDesignChange?.({...props.fontDesign,title:layout.title,subtitle:layout.subtitle});}}/></label>
        <label>副标题<textarea maxLength={150} value={layout.subtitle} onChange={e=>patch({subtitle:e.target.value})} onBlur={()=>{if(props.fontDesign)props.onFontDesignChange?.({...props.fontDesign,title:layout.title,subtitle:layout.subtitle});}}/></label>
        <div className="ap-two"><label>字体<select disabled={!!design} value={layout.family} onChange={e=>patch({family:e.target.value})}><option value="sans">无衬线体</option><option value="serif">衬线体</option></select></label>
          <label>字重<select disabled={!!design} value={layout.weight} onChange={e=>patch({weight:Number(e.target.value)})}>{[[400,"常规"],[600,"中粗"],[700,"粗体"],[800,"特粗"]].map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label></div>
        <label>文字颜色{design?<input type="color" value={layout.color} onChange={e=>patch({color:e.target.value})}/>:<select value={layout.color} onChange={e=>patch({color:e.target.value})}>{["墨黑","白色","深青","紫色"].map((n,i)=><option key={n} value={colorOptions[i]}>{n}</option>)}</select>}</label>
        <Range label="标题字号" min={18} max={110} value={layout.size} change={v=>patch({size:v})}/>
        <Range label="字间距" min={-2} max={9} value={layout.spacing} change={v=>patch({spacing:v})}/>
        <Range label="行距" min={85} max={180} value={Math.round(layout.lineHeight*100)} format="%" change={v=>patch({lineHeight:v/100})}/>
        <Range label="文本框宽度" min={10} max={96} value={Math.round(layout.textWidth*100)} format="%" change={v=>patch({textWidth:v/100})}/>
      </>}
      {detail&&<>
        <label className="ap-check"><input type="checkbox" checked={detail.enabled} onChange={e=>patchDetail(detailIndex,{enabled:e.target.checked})}/>显示{detailLabels[detailIndex]}</label>
        {detail.enabled&&<>
          <label>细节来源<select value={detail.assetId} onChange={e=>patchDetail(detailIndex,{assetId:e.target.value,cropX:.5,cropY:.5,zoom:1})}>{detailSources.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>窗口形状<select value={detail.shape} onChange={e=>patchDetail(detailIndex,{shape:e.target.value==="circle"?"circle":"rect"})}><option value="circle">圆形</option><option value="rect">圆角矩形</option></select></label>
          <Range label="窗口大小" min={12} max={65} value={Math.round(detail.size*100)} format="%" change={v=>patchDetail(detailIndex,{size:v/100})}/>
          <Range label="细节放大倍率" min={1} max={7} step={.1} value={Math.round(detail.zoom*10)/10} format="×" change={v=>patchDetail(detailIndex,{zoom:v})}/>
          <div className="ap-two"><Range label="取景水平" min={0} max={100} value={Math.round(detail.cropX*100)} format="%" change={v=>patchDetail(detailIndex,{cropX:v/100})}/>
          <Range label="取景垂直" min={0} max={100} value={Math.round(detail.cropY*100)} format="%" change={v=>patchDetail(detailIndex,{cropY:v/100})}/></div>
          {!referenceOnly&&<label className="ap-check"><input type="checkbox" checked={detail.leader} onChange={e=>patchDetail(detailIndex,{leader:e.target.checked})}/>显示引线</label>}
          {detail.leader&&<button className="ap-text-control" type="button" onClick={()=>setSelectTarget(!selectTarget)}>{selectTarget?"取消选点":"在商品上设置引线终点"}</button>}
        </>}
      </>}
      {layer!=="background"&&!(layer==="product"&&props.replacement)&&(detail?detail.enabled:layer!=="person"||!!layout.personUrl)&&<div className="ap-two">
        <Range label="水平位置" min={1} max={99} value={Math.round(center(layer).x*100)} format="%" change={v=>position(layer,v/100,center(layer).y)}/>
        <Range label="垂直位置" min={1} max={99} value={Math.round(center(layer).y*100)} format="%" change={v=>position(layer,center(layer).x,v/100)}/>
      </div>}
      {!ready&&(!props.replacement || failedLayer)&&<p role="status">{failedLayer?"有一张画布素材读取失败，请更换图片或关闭对应图层。":needed.length?"正在读取画布图片…":"请先选择底图或添加素材。"}</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="ap-primary" type="button" disabled={saving||loading||!ready} onClick={save}>{saving?"正在保存…":"保存构图并返回"}</button>
    </aside>
  </div>;
}
