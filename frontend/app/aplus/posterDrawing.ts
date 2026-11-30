import { photoBounds, type BoardPlacement, type BoardPlate } from "./boardProjection";
import type { posterLayoutHints } from "./posterLayoutHints";
import type { FontStyle } from "./fontStyles";
export type ProductAsset = { id: string; name: string; url: string; role?: string; mask?:{cutoutUrl:string} };
export type ReferenceAsset = { id?:string; name: string; url: string; note?: string; purposes?: string[] };
export type Detail = {
  enabled: boolean; assetId: string; x: number; y: number; size: number;
  cropX: number; cropY: number; zoom: number; targetX: number; targetY: number;
  leader: boolean; shape: "circle" | "rect";
};
export type Layout = {
  boardPlacement?: BoardPlacement; mainId: string; imageX: number; imageY: number; zoom: number; textX: number; textY: number;
  title: string; subtitle: string; size: number; weight: number; family: string; color: string;
  spacing: number; lineHeight: number; textWidth: number; background: string; backgroundUrl: string;
  backdropId:string; backgroundX:number; backgroundY:number; backgroundZoom:number;
  personUrl: string; personX: number; personY: number; personZoom: number; details: Detail[];
};
export type Box = { x:number; y:number; w:number; h:number };
export const clamp=(value:number, low:number, high:number)=>Math.min(high,Math.max(low,value));
export const isHybrid=(value?:string)=>value==="details"||value==="scene-details";
export const isScene=(value?:string)=>value==="scene"||value==="scene-details";
export function aspectOf(ratio?:string) {
  const [width,height]=(ratio||"").split(":").map(Number);
  return width>0 && height>0 && Number.isFinite(width/height) ? clamp(width/height,.25,4) : 1;
}
const darkTemplates = new Set(["sample-02","sample-03","sample-09"]);
const skyTemplates = new Set(["sample-01","sample-04","sample-11","sample-12","sample-13"]);
export function initialPoster(saved:Record<string,unknown>,products:ProductAsset[],title:string,composition?:string,templateId?:string|null,hints:ReturnType<typeof posterLayoutHints>={}):Layout {
  const product = products.find(p=>p.role==="主体正面")||products[0];
  const detailLayout = isHybrid(composition);
  const dark = darkTemplates.has(templateId||"");
  const number=(key:string,fallback:number,min:number,max:number)=>numberOr(saved[key],fallback,min,max);
  const text=(key:string,fallback:string,max:number)=>typeof saved[key]==="string"?String(saved[key]).slice(0,max):fallback;
  const oldDetails=Array.isArray(saved.details)?saved.details:[];
  const detailPhotos=products.filter(p=>p.id!==product?.id);
  const otherPhotos=detailPhotos.filter(p=>p.role!=="EVA 纹理"&&p.role!=="把手细节");
  const first=detailPhotos.find(p=>p.role==="EVA 纹理")||otherPhotos[0]||product;
  const second=detailPhotos.find(p=>p.role==="把手细节")||otherPhotos.find(p=>p.id!==first?.id);
  const details = [first,second].map((selected,index): Detail=>{
    const source=selected||product;
    const s=oldDetails[index] as Partial<Detail>|undefined;
    return {
      enabled: s?.enabled??Boolean(detailLayout && selected),
      assetId: products.find(p=>p.id===s?.assetId)?.id||source?.id||"",
      shape:s?.shape==="circle"||s?.shape==="rect"?s.shape:index===0?(hints.detailShape??"circle"):"rect",
      x:numberOr(s?.x,index===0?.17:.84,.01,.99), y:numberOr(s?.y,index===0?.28:.73,.01,.99),
      size:numberOr(s?.size,index===0?.28:.24,.12,.65), cropX:numberOr(s?.cropX,.5,0,1),cropY:numberOr(s?.cropY,.5,0,1),
      zoom:numberOr(s?.zoom,source===product?2.1:1,1,7),targetX:numberOr(s?.targetX,.48,0,1),
      targetY:numberOr(s?.targetY,index===0?.48:.65,0,1), leader:s?.leader??(index===0),
    };
  });
  return { mainId:products.find(p=>p.id===saved.mainId)?.id||product?.id||"",
    imageX:number("imageX",hints.imageX??(detailLayout?.38:.58),.01,.99),imageY:number("imageY",detailLayout?.6:.53,.01,.99),
    zoom:number("zoom",detailLayout?.82:1,.15,2.2),
    textX:number("textX",hints.textX??(detailLayout?.63:.065),.01,.97),textY:number("textY",.08,.01,.97),
    title:text("title",hints.title??title,90),subtitle:text("subtitle",hints.subtitle??"",150),
    size:number("size",detailLayout?41:52,18,110),weight:number("weight",700,400,800),
    family:saved.family==="serif"?"serif":"sans", color:text("color",dark?"#ffffff":"#252431",20),
    spacing:number("spacing",0,-2,9),lineHeight:number("lineHeight",1.19,.85,1.8),textWidth:number("textWidth",hints.textWidth??(detailLayout?.32:.78),.1,.96),
    background:text("background",dark?"#22363a":skyTemplates.has(templateId||"")?"#e4f0f4":"#f6f5f1",20),
    backdropId:text("backdropId","",160),backgroundX:number("backgroundX",.5,0,1),backgroundY:number("backgroundY",.5,0,1),
    backgroundZoom:number("backgroundZoom",1,1,4),
    backgroundUrl:typeof saved.backgroundUrl==="string"?saved.backgroundUrl:"",personUrl:typeof saved.personUrl==="string"?saved.personUrl:"",
    personX:number("personX",hints.personX??.39,.01,.99),personY:number("personY",.37,.01,.99),personZoom:number("personZoom",1,.1,3),details };
}
function numberOr(value:unknown,fallback:number,min:number,max:number) {
  return typeof value==="number" && Number.isFinite(value)?clamp(value,min,max):fallback;
}
export function loadLocalImage(url:string) {
  return new Promise<HTMLImageElement>((resolve,reject)=>{
    const image = new Image();
    image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("图片无法读取"));
    image.src=url;
  });
}
export function hasAlpha(image:HTMLImageElement) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=80;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)return false;
  ctx.drawImage(image,0,0,80,80);
  const {data}=ctx.getImageData(0,0,80,80);
  let clear=0,solid=0;
  for(let i=3;i<data.length;i+=4){if(data[i]<32)clear++;if(data[i]>180)solid++;}
  return clear>128 && solid>12;
}
function fitBox(image:HTMLImageElement,x:number,y:number,w:number,h:number):Box {
  const scale=Math.min(w/image.naturalWidth,h/image.naturalHeight);
  const width=scale*image.naturalWidth,height=scale*image.naturalHeight;
  return {x:x-width/2,y:y-height/2,w:width,h:height};
}
function coveredCrop(img:HTMLImageElement,box:Box,zoom=1,cx=.5,cy=.5):Box {
  const iw=img.naturalWidth,ih=img.naturalHeight;
  const extent=Math.min(iw/box.w,ih/box.h)/zoom;
  const w=extent*box.w,h=extent*box.h;
  return {x:clamp(cx*iw-w/2,0,iw-w),y:clamp(cy*ih-h/2,0,ih-h),w,h};
}
function drawCovered(ctx:CanvasRenderingContext2D,img:HTMLImageElement,box:Box,zoom=1,x=.5,y=.5){
  const src=coveredCrop(img,box,zoom,x,y);
  ctx.drawImage(img,src.x,src.y,src.w,src.h,box.x,box.y,box.w,box.h);
}
function drawDetail(ctx:CanvasRenderingContext2D,img:HTMLImageElement,box:Box,detail:Detail,product:Box){
  const center={x:box.x+box.w/2,y:box.y+box.h/2};
  ctx.save();
  if(detail.leader&&product.w){
    const tx=product.x+detail.targetX*product.w,ty=product.y+detail.targetY*product.h;
    ctx.lineWidth=2.8;ctx.strokeStyle="#f1adc5";ctx.fillStyle="#f1adc5";
    ctx.beginPath();ctx.moveTo(center.x,center.y);ctx.lineTo(tx,ty);ctx.stroke();
    ctx.beginPath();ctx.arc(tx,ty,3.4,0,Math.PI*2);ctx.fill();
  }
  ctx.beginPath();
  if(detail.shape==="circle")ctx.arc(center.x,center.y,box.w/2,0,Math.PI*2);
  else ctx.roundRect(box.x,box.y,box.w,box.h,12);
  ctx.save();ctx.clip();ctx.fillStyle="#f4f3f5";ctx.fillRect(box.x,box.y,box.w,box.h);
  drawCovered(ctx,img,box,detail.zoom,detail.cropX,detail.cropY);ctx.restore();
  ctx.strokeStyle="#ffffff";ctx.lineWidth=3;ctx.stroke();ctx.restore();
}
function wrapText(ctx:CanvasRenderingContext2D,content:string,maxWidth:number){
  const lines:string[]=[];let line="";
  for(const char of content){
    if(char==="\n"||(line&&ctx.measureText(line+char).width>maxWidth)){
      lines.push(line);line="";
      if(char==="\n")continue;
    }
    line+=char;
  }
  if(line)lines.push(line);
  return lines;
}
export function drawPoster(canvas:HTMLCanvasElement,layout:Layout,assets:Record<string,HTMLImageElement>,aspect:number,resolution:number,board?:BoardPlate,referenceType?:HTMLCanvasElement|null,design?:FontStyle,renderMode:"full"|"withoutText"|"textOnly"="full"){
  const w=1000,h=w/aspect;
  canvas.width=Math.round(resolution*Math.min(1,aspect));canvas.height=Math.round(canvas.width/aspect);
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("画布不可用");
  ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
  if(renderMode!=="textOnly"){ctx.fillStyle=layout.background;ctx.fillRect(0,0,w,h);}
  const zero:Box={x:0,y:0,w:0,h:0}, main=assets[layout.mainId], background=assets.$background;
  let product=zero;
  if(renderMode!=="textOnly" && board){
    if(background){
      const frame=photoBounds(background.naturalWidth,background.naturalHeight,aspect);
      ctx.drawImage(board.composite || background,frame.x*w,frame.y*h,frame.w*w,frame.h*h);
      if(board.quad){
        const xs=board.quad.map(p=>(frame.x+frame.w*p.x)*w),ys=board.quad.map(p=>(frame.y+frame.h*p.y)*h);
        product={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
      }
    }
  }else if(renderMode!=="textOnly"){
    if(background)drawCovered(ctx,background,{x:0,y:0,w,h},layout.backgroundZoom,layout.backgroundX,layout.backgroundY);
    if(main){
      product=fitBox(main,layout.imageX*w,layout.imageY*h,.85*w*layout.zoom,.86*h*layout.zoom);
      ctx.drawImage(main,product.x,product.y,product.w,product.h);
    }
  }
  const portrait=assets.$person;
  const person=portrait?fitBox(portrait,layout.personX*w,layout.personY*h,.5*w*layout.personZoom,.66*h*layout.personZoom):zero;
  if(portrait&&renderMode!=="textOnly")ctx.drawImage(portrait,person.x,person.y,person.w,person.h);
  const insets=layout.details.map(detail=>{
    const img=assets[detail.assetId];if(!detail.enabled||!img)return zero;
    const side=Math.min(w,h)*detail.size;
    const iw=detail.shape==="circle"?side:side*1.2,ih=detail.shape==="circle"?side:side*.86;
    const box={x:detail.x*w-iw/2,y:detail.y*h-ih/2,w:iw,h:ih};
    if(renderMode!=="textOnly")drawDetail(ctx,img,box,detail,product);return box;
  });
  if(referenceType && renderMode==="full")ctx.drawImage(referenceType,0,0,w,h);
  if(renderMode==="withoutText")return {product,person,insets,text:zero};
  const x=layout.textX*w,top=layout.textY*h,limit=Math.max(30,Math.min(layout.textWidth*w,w-x-5));
  let y=top,width=0;ctx.fillStyle=layout.color;ctx.textBaseline="top";
  const font=design?.family||(layout.family==="serif"?'"Songti SC","Noto Serif CJK SC",serif':'"PingFang SC","Microsoft YaHei",sans-serif');
  for(const [index,[content,size,weight]] of ([[layout.title,layout.size,layout.weight],[layout.subtitle,layout.size*.52,400]] as const).entries()){
    const titleStyle=index===0?design:undefined;
    ctx.font=(titleStyle?.italic?"italic ":"")+(titleStyle?.weight||weight)+" "+size+"px "+font;
    if("letterSpacing" in ctx)ctx.letterSpacing=(titleStyle?.letterSpacing??(design?0:layout.spacing))+"px";
    for(const line of wrapText(ctx,content,limit)){
      if(titleStyle){
        ctx.save();
        for(const shadow of [...titleStyle.shadows].reverse()){
          const scale=size/23;
          ctx.shadowColor=shadow.color;ctx.shadowOffsetX=shadow.x*scale;ctx.shadowOffsetY=shadow.y*scale;ctx.shadowBlur=shadow.blur*scale;
          ctx.fillText(line,x,y);
        }
        ctx.restore();
      }
      ctx.fillText(line,x,y);width=Math.max(width,ctx.measureText(line).width);y+=size*layout.lineHeight;
    }
    if(content)y+=size*.17;
  }
  return {product,person,insets,text:{x,y:top,w:width,h:y-top}};
}
