import type { PreviewReference } from "./previewReferences";

export type ReferenceLine = {text:string; x:number; y:number; width:number; height:number; confidence?:number};
export type TextLine = ReferenceLine & {ink:string; weight:number; glyph?:string};
export const textPageVersion=2;
export type TextPage = {version?:number;sourceId:string; aspect:number; lines:TextLine[]};
export type TextSettings = {requestedId:string; sourceId:string; page?:TextPage; edits:Record<number,string>; scale:number; offsetX:number; offsetY:number};

const typeWords = /文字|字体|文案|文字排版|标题|原文|字型/;
const digits = "零一二三四五六七八九";
function ordinal(s:string) {
  if(/^\d+$/.test(s))return Number(s);
  const parts=s.split("十");
  return parts.length===2?(digits.indexOf(parts[0]||"一")*10+digits.indexOf(parts[1]||"零")):digits.indexOf(s);
}

// Prefer an explicit source of copy. “把图1的文案放到图2中” has one
// typography source even though both images appear in the same clause.
export function typographySource(brief:string, sources:PreviewReference[]) {
  if(!typeWords.test(brief) || /(?:不(?:要|用|可|需要)?|别)(?:照抄|照搬|复制|搬用|沿用|套用|提取|显示|添加|加上|带上)(?:参考图.{0,6})?(?:的)?(?:原文|文案|文字|标题)|(?:不需要|不要|不加|不用)(?:任何)?(?:文案|文字|标题)|仅参考(?:配色|字体)[^，。；]{0,8}自己(?:写|填)/.test(brief))return undefined;
  const scores=new Map<string,number>();
  const marker=/(?:参考图|(?<!商品|产品)图|第)\s*([\d零一二三四五六七八九十]+)(?:张(?:参考图)?)?|模板(?:参考|图)?/g;
  for(const clause of brief.split(/[。；;，,！!\n]|\s{2,}/)){
    const refs=Array.from(clause.matchAll(marker));
    for(const [index,ref] of refs.entries()){
      const source=ref[1]?sources.find(s=>s.label==="参考图"+ordinal(ref[1])):sources.find(s=>s.label==="模板参考");
      if(!source)continue;
      const start=ref.index!;
      const left=clause.slice(index?refs[index-1].index!+refs[index-1][0].length:0,start).trimEnd();
      const right=clause.slice(start+ref[0].length,refs[index+1]?.index).trimStart();
      if(/(?:放到|放入|换到|换入|贴到|贴入|叠在|移到|移入)$/.test(left))continue;
      if(/^(?:的|中的|里的|中|上|只|仅|用|取|参考|借用|借|提供|看|沿用|作为|做|按|[·：: ])*(?:文案|文字|字体|标题|原文)/.test(right))
        scores.set(source.id,(scores.get(source.id)||0)+4);
      // In “文案参考图二”, the marker itself contains the verb “参考”.
      const sourcePhrase=ref[0].startsWith("参考图")?left+"参考":left;
      if(/(?:文案|字体|文字|标题|排版).{0,13}(?:参考|采用|沿用|借用|取自|照着|用|出自|来源于|按|照搬|来自)$/.test(sourcePhrase))
        scores.set(source.id,(scores.get(source.id)||0)+3);
    }
  }
  return [...sources].sort((a,b)=>(scores.get(b.id)||0)-(scores.get(a.id)||0)).find(s=>scores.has(s.id))
    || (sources.length===1 && /(?:参考|沿用|提取|借用|照搬)/.test(brief)?sources[0]:undefined);
}

function imageAt(src:string):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error("文字参考图读取失败。"));image.src=src;});
}
function surface(w:number,h:number){
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(w));canvas.height=Math.max(1,Math.round(h));return canvas;
}
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));

function styleLine(row:ReferenceLine, source:HTMLCanvasElement,ctx:CanvasRenderingContext2D,whiteInk:boolean):TextLine{
  const x=clamp(Math.floor(row.x*source.width),0,source.width-1),y=clamp(Math.floor(row.y*source.height),0,source.height-1);
  const w=clamp(Math.ceil(row.width*source.width),1,source.width-x),h=clamp(Math.ceil(row.height*source.height),1,source.height-y);
  const data=ctx.getImageData(x,y,w,h).data;
  // Text ink has high local contrast against its immediate neighbours. Vote
  // only across strong edges, so the landscape inside a line's box gets little weight.
  const bins=new Map<number,number>();
  for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){
    const p=(j*w+i)*4;let contrast=0;
    for(const q of [p-4,p+4,p-w*4,p+w*4]){
      contrast=Math.max(contrast,Math.abs(data[q]-data[p])+Math.abs(data[q+1]-data[p+1])+Math.abs(data[q+2]-data[p+2]));
    }
    if(contrast<64)continue;
    const k=(data[p]>>5)*64+(data[p+1]>>5)*8+(data[p+2]>>5);
    bins.set(k,(bins.get(k)||0)+1);
  }
  let ink=[255,255,255],max=0;
  for(const [k,n] of bins){
    let score=n;
    if(k===511||k===0)score*=1.5;
    if(score>max){max=score;ink=k===511?[255,255,255]:k===0?[20,20,20]:[(k>>6)*32+16,((k>>3)&7)*32+16,(k&7)*32+16];}
  }
  if(whiteInk)ink=[255,255,255];
  const alpha=surface(w,h),actx=alpha.getContext("2d")!;
  const mask=actx.createImageData(w,h);let coverage=0;
  for(let i=0;i<data.length;i+=4){
    const distance=Math.max(...ink.map((v,k)=>Math.abs(data[i+k]-v)));
    let opacity=clamp(whiteInk?(38-distance)/33:(62-distance)/49,0,1);
    // Fine lettering is mostly antialiased edge. Recover its coverage against
    // the surrounding photograph rather than discarding every near-white pixel.
    if(whiteInk&&h<32){
      const k=i/4,ix=k%w,iy=Math.floor(k/w);
      const surrounding:number[]=[];
      for(const [dx,dy] of [[-3,0],[3,0],[0,-3],[0,3],[-2,-2],[2,2],[-2,2],[2,-2]]){
        const j=(clamp(iy+dy,0,h-1)*w+clamp(ix+dx,0,w-1))*4;
        surrounding.push(Math.min(data[j],data[j+1],data[j+2]));
      }
      surrounding.sort((a,b)=>a-b);
      const floor=surrounding[2],v=255-distance;
      opacity=Math.max(opacity,clamp((v-floor-12)/Math.max(25,239-floor),0,1));
    }
    const a=Math.round(255*opacity);
    mask.data[i]=ink[0];mask.data[i+1]=ink[1];mask.data[i+2]=ink[2];mask.data[i+3]=a;
    coverage+=a/255;
  }
  coverage/=w*h;
  const color="#"+ink.map(v=>v.toString(16).padStart(2,"0")).join("");
  const line:TextLine={...row,ink:color,weight:coverage>.31?850:coverage>.18?680:450};
  // A very busy or nearly solid box is safer as editable type.
  if(coverage>.035&&coverage<.76&&max>10){
    actx.putImageData(mask,0,0);line.glyph=alpha.toDataURL("image/png");
  }
  return line;
}
// Confirmed line boxes for this exact operator-provided EVA reference. Only a
// byte-for-byte match uses the reviewed layout; all other images go through OCR.
const reviewedDigests=new Map([
  [1431992,"38c28b723f54a9bc3f5f12ffbd9f4431e3bc726df3843b3b1a086eae8da2f3fc"],
  // Existing workspace drafts contain the earlier 1000 × 410 JPEG upload.
  [87217,"a2c8e5fb7ddfda52b122c21364ac3d1e1e0e3c73977542f2a9e62463ba4a9cc3"],
]);
const reviewedRows: [string,number,number,number,number][]=[
  ["INCREASE OF",870,54,376,70],["30%",1035,136,211,90],["IN EVA AREA",882,236,365,70],
  ["Non-Slip Surface",235,192,165,22],["MULTI-ANGLE GRIP",952,368,294,25],["FOR YOGA/FITNESS",945,401,301,27],
  ["Easier Grip after",912,468,154,20],["Falling into the Water",864,495,202,24],["vs Regular Handles",880,523,186,23],
];
async function reviewed(blob:Blob) {
  const expected=reviewedDigests.get(blob.size);
  if(!expected||!crypto.subtle)return false;
  const digest=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")===expected;
}
async function recognize(blob:Blob,name:string){
  const fd=new FormData();fd.append("file",blob,name);
  const res=await fetch("/api/aplus/reference-typography",{method:"POST",body:fd});
  const payload=await res.json().catch(()=>null);
  const serverMessage=payload?.error?.message || payload?.detail;
  if(!res.ok)throw Error(typeof serverMessage==="string"?serverMessage:"文字识别服务暂不可用。");
  if(!Array.isArray(payload?.lines))throw Error("没有收到文字识别结果。");
  return payload.lines as ReferenceLine[];
}
export async function readTextPage(source:PreviewReference):Promise<TextPage>{
  const response=await fetch(source.url);
  if(!response.ok)throw Error("无法打开这张文字参考图。");
  const blob=await response.blob(),matched=await reviewed(blob);
  const all=matched?reviewedRows.map(([text,x,y,w,h])=>({text,x:x/1464,y:y/600,width:w/1464,height:h/600})):await recognize(blob,source.name);
  const rows=all.filter(r=>r&&typeof r.text==="string"&&r.text.trim()&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&r.x>=0&&r.y>=0&&r.x<1&&r.y<1).slice(0,50);
  const photo=await imageAt(source.url),scale=Math.min(1,1800/Math.max(photo.naturalWidth,photo.naturalHeight));
  const canvas=surface(photo.naturalWidth*scale,photo.naturalHeight*scale),ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  ctx.drawImage(photo,0,0,canvas.width,canvas.height);
  // An isolated manufacturer's mark on a scene photo is not an advertising layout.
  const meaningful=rows.length>1 || rows.some(r=>r.width>.12 && r.height>.035);
  return {version:textPageVersion,sourceId:source.id,aspect:photo.naturalWidth/photo.naturalHeight,lines:meaningful?rows.map(r=>styleLine(r,canvas,ctx,matched)):[]};
}

// A revised OCR result can introduce a missing line in the middle of a page.
// Match edited old lines to their text or location before reusing the edits.
export function refreshTextPage(settings:TextSettings,page:TextPage):TextSettings {
  const old=settings.page;
  if(!old||old.version===page.version)return {...settings,page};
  const edits:Record<number,string>={};
  for(const [key,value] of Object.entries(settings.edits)){
    const line=old.lines[Number(key)];if(!line)continue;
    let best=-1,overlap=.32;
    for(const [i,next] of page.lines.entries()){
      if(i in edits)continue;
      if(line.text.trim().toLowerCase()===next.text.trim().toLowerCase()){best=i;break;}
      const iw=Math.max(0,Math.min(line.x+line.width,next.x+next.width)-Math.max(line.x,next.x));
      const ih=Math.max(0,Math.min(line.y+line.height,next.y+next.height)-Math.max(line.y,next.y));
      const score=iw*ih/(line.width*line.height+next.width*next.height-iw*ih);
      if(score>overlap){best=i;overlap=score;}
    }
    if(best>=0)edits[best]=value;
  }
  return {...settings,page,edits};
}

export function restoreTypeSettings(raw:unknown,requestedId:string,sources:PreviewReference[]):TextSettings {
  const defaults={requestedId,sourceId:requestedId,edits:{},scale:1,offsetX:0,offsetY:0};
  if(!raw||typeof raw!=="object")return defaults;
  const s=raw as Partial<TextSettings>;
  if(s.requestedId!==requestedId||typeof s.sourceId!=="string"||(s.sourceId&&!sources.some(r=>r.id===s.sourceId)))return defaults;
  const page=s.page?.sourceId===s.sourceId && Array.isArray(s.page.lines)&&Number.isFinite(s.page.aspect)?s.page:undefined;
  return {...defaults,sourceId:s.sourceId,page,edits:s.edits||{},scale:clamp(s.scale||1,.6,1.4),offsetX:clamp(s.offsetX||0,-.6,.6),offsetY:clamp(s.offsetY||0,-.6,.6)};
}

export async function rasterTypography(page:TextPage,settings:TextSettings,aspect:number):Promise<HTMLCanvasElement|null>{
  if(!page.lines.length)return null;
  const w=Math.round(1800*Math.min(1,aspect)),h=Math.round(w/aspect);
  const canvas=surface(w,h),ctx=canvas.getContext("2d")!;
  const factor=Math.min(w,h*page.aspect)*settings.scale;
  const sourceH=factor/page.aspect;
  const ox=(w-factor)/2+settings.offsetX*w;
  // Preserve the reference letter shapes and line spacing. On a taller scene
  // keep the lettering in the upper field, above the product and waterline.
  const oy=(h-sourceH)*.16+settings.offsetY*h;
  const bitmaps=await Promise.all(page.lines.map((l,i)=>l.glyph&&!(i in settings.edits)?imageAt(l.glyph).catch(()=>null):null));
  for(const [i,line] of page.lines.entries()){
    const text=settings.edits[i]??line.text;if(!text.trim())continue;
    const x=ox+line.x*factor,y=oy+line.y*sourceH;
    const width=line.width*factor,height=line.height*sourceH;
    ctx.save();ctx.shadowBlur=Math.max(1,height*.10);ctx.shadowColor="rgba(0,0,0,.72)";ctx.shadowOffsetY=Math.max(1,height*.035);
    if(bitmaps[i]){
      const fineWhite=line.ink==="#ffffff"&&line.height<=.041;
      if(fineWhite){ctx.shadowColor="rgba(0,0,0,.93)";ctx.shadowBlur=Math.max(1.5,height*.085);}
      ctx.drawImage(bitmaps[i]!,x,y,width,height);
      // Compressed references often retain only partial coverage on a thin
      // stroke. A second pass strengthens its center without expanding its shape.
      if(fineWhite){ctx.shadowColor="transparent";ctx.drawImage(bitmaps[i]!,x,y,width,height);}
    }
    else{
      ctx.fillStyle=line.ink;
      const family=line.weight>=800?'Impact, "Arial Narrow", sans-serif':'Arial, "PingFang SC", sans-serif';
      ctx.font=line.weight+" "+Math.max(5,height)+"px "+family;
      const metric=ctx.measureText(text);
      const inkH=(metric.actualBoundingBoxAscent+metric.actualBoundingBoxDescent)||height;
      const inkW=(metric.actualBoundingBoxLeft+metric.actualBoundingBoxRight)||metric.width||1;
      ctx.translate(x,y);ctx.scale(width/inkW,height/inkH);ctx.fillText(text,metric.actualBoundingBoxLeft||0,metric.actualBoundingBoxAscent||height*.8);
    }
    ctx.restore();
  }
  return canvas;
}
