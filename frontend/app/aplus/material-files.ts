import type { FrameProduct, FrameReference, Reference, ReferenceCrop } from "./draft";
import { cropReferenceFile } from "./reference-region";

const types=["image/jpeg","image/png","image/webp"];
const maxBytes=20*1024*1024;

function asDataUrl(file:Blob):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(new Error("图片读取失败，请重新选择。"));
    reader.readAsDataURL(file);
  });
}

async function readImage(file:File):Promise<string> {
  if (!file.size || file.size>maxBytes || !types.includes(file.type)) {
    throw new Error(file.name+" 需要是 20 MB 以内的 JPG、PNG 或 WebP 图片。");
  }
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const isJpeg=header[0]===0xff && header[1]===0xd8 && header[2]===0xff;
  const isPng=[137,80,78,71,13,10,26,10].every((byte,index)=>byte===header[index]);
  const isWebp=String.fromCharCode(...header.slice(0,4))==="RIFF" && String.fromCharCode(...header.slice(8,12))==="WEBP";
  if(!(isJpeg||isPng||isWebp))throw new Error(file.name+" 的图片内容无法识别。");
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    try { await image.decode(); } catch { throw new Error(file.name+" 无法打开，请重新选择图片。"); }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(file.name+" 无法读取尺寸。");
    if(image.naturalWidth*image.naturalHeight>40_000_000) throw new Error(file.name+" 超过 4000 万像素，请缩小后上传。");
  } finally {
    URL.revokeObjectURL(url);
  }
  return asDataUrl(file);
}

export async function readFrameProduct(file:File,role="其他视角"):Promise<FrameProduct> {
  return {id:crypto.randomUUID(),name:file.name,url:await readImage(file),role};
}

export async function readFrameReference(file:File):Promise<FrameReference> {
  return {id:crypto.randomUUID(),name:file.name,url:await readImage(file),purposes:[],note:""};
}

// A prior-version shared local File has a session-only preview URL. Snapshot it
// before branching the set's material selection into a frame-specific draft.
export async function persistFrameProducts(products:FrameProduct[]):Promise<FrameProduct[]> {
  return Promise.all(products.map(async product=>{
    if (!product.file || (product.url && !product.url.startsWith("blob:"))) return product;
    const {file,...rest}=product;
    return {...rest,url:await asDataUrl(file)};
  }));
}

export async function materialFile(asset:Reference & {file?:File;region?:ReferenceCrop|null}):Promise<File> {
  let file=asset.file;
  if (!file) {
    const res=await fetch(asset.url);
    if (!res.ok) throw new Error("无法读取素材「"+asset.name+"」，请检查图片或重新选择。");
    const blob=await res.blob();
    const extensions:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
    const extension=extensions[blob.type];
    if (!extension) throw new Error("素材「"+asset.name+"」不是支持的 JPG、PNG 或 WebP 图片。");
    const name=/\.(jpe?g|png|webp)$/i.test(asset.name) ? asset.name : asset.name+"."+extension;
    file=new File([blob],name,{type:blob.type});
  }
  return asset.region ? cropReferenceFile(file,asset.region) : file;
}

const studioPhoto = "/aplus-editor/sup-1001-studio.jpg";

export function hasLegacySampleMask(item:FrameProduct) {
  return item.id==="sample-sup-1001" && item.url==="/aplus-editor/product.webp" &&
    !!item.mask && item.mask.samplePhoto!=="studio";
}

// The sample card uses a lightweight, already cut-out thumbnail. Its old
// masks are in thumbnail coordinates; keep them on that source when reopened.
export function maskEditingProduct(item:FrameProduct, restartFromStudio=false):FrameProduct {
  if(item.id!=="sample-sup-1001" || item.url!=="/aplus-editor/product.webp")return item;
  if(hasLegacySampleMask(item) && !restartFromStudio)return item;
  return {...item,url:studioPhoto,file:undefined,mask:restartFromStudio?undefined:item.mask};
}

export function maskForDraft(editing:FrameProduct,mask:NonNullable<FrameProduct["mask"]>) {
  return editing.id==="sample-sup-1001" && editing.url===studioPhoto
    ? {...mask,samplePhoto:"studio" as const} : mask;
}

export function previewProduct(product:FrameProduct):FrameProduct {
  return product.mask?.cutoutUrl
    ? {...product,url:product.mask.cutoutUrl,file:undefined}
    : product;
}

export async function generationProduct(product:FrameProduct,load:(asset:Reference & {id:string;file?:File})=>Promise<File>) {
  if (product.mask?.cutoutUrl) {
    const url=product.mask.cutoutUrl;
    const ext=url.startsWith("data:image/webp")?"webp":"png";
    const name=product.name.replace(/\.[^.]+$/,"")+"-cutout."+ext;
    // A SKU can have a different confirmed mask in every slide.
    return {file:await load({id:url,url,name}),role:product.role,maskSource:product.mask.source};
  }
  if (product.groupId && product.order!==undefined)
    return {groupId:product.groupId,order:product.order,role:product.role};
  return {file:await load(product),role:product.role};
}
