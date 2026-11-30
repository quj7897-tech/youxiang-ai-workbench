import type { AssetGroup } from "@/lib/api";
import type { CanvasEdits } from "./CanvasPreview";
import type { FontDesign } from "./fontStyles";

export const platforms = {
  amazon: ["亚马逊", "Amazon"],
  taobao: ["淘宝 / 天猫", "Taobao / Tmall"],
  ozon: ["OZON", ""],
  walmart: ["沃尔玛", "Walmart"],
  aliexpress: ["速卖通", "AliExpress"],
} as const;
export const categories = {
  hero: "首屏·商品全貌", detail: "部件与材质细节", accessory: "配件功能", kit: "套装清单",
  scene: "适用场景", spec: "规格与选型", use: "使用演示",
} as const;

export type Platform = keyof typeof platforms;
export type Category = keyof typeof categories;
export type Reference = { name: string; url: string };
export type ReferenceCrop = { x:number; y:number; width:number; height:number };
export type FrameReference = Reference & { id:string; purposes:string[]; note:string; region?:ReferenceCrop|null; file?:File };
export type MaskPoint = { x:number; y:number; label:0|1 };
export type ProductMask = { cutoutUrl:string; source:"sam2"|"manual"; points:MaskPoint[]; samplePhoto?:"studio" };
export type FrameProduct = Reference & { id:string; role:string; skuNumber?:string; groupId?:string; order?:number; file?:File; mask?:ProductMask };
export type Composition = "product" | "details" | "scene" | "scene-details";
export type Frame = {
  id: string; title: string; templateId: string | null; reference: Reference | null; edits: CanvasEdits | null;
  fontDesign: FontDesign | null;
  references: FrameReference[]; products: FrameProduct[] | null; skuSource: AssetGroup | null;
  brief:string; templateNote:string; composition:Composition; ratio:string|null;
};
export type Draft = {
  order: Category[];
  frames: Partial<Record<Category, Frame[]>>;
  file: File | null;
  sku: AssetGroup | null;
  sharedUploads: FrameProduct[];
  example: boolean;
  ratio: string;
  brand: string;
  title: string;
  sellingPoints: string;
  jobId: string | null;
};
export const freshFrame = (key: Category, id: string = key, title: string = categories[key]): Frame =>
  ({ id, title, templateId: null, reference: null, edits: null, fontDesign: null,
    references:[], products:null, skuSource:null, brief:"", templateNote:"", ratio:null,
    composition: ["hero", "scene", "use"].includes(key) ? "scene" : "product" });
export const freshDraft = (): Draft => ({
  order: [], frames: {}, file: null, sku: null, sharedUploads:[], example: false, ratio: "1:1", brand: "", title: "", sellingPoints: "", jobId: null,
});

export function skuFrameProducts(sku: AssetGroup): FrameProduct[] {
  return sku.images.map((image,index) => {
    // A lookup can merge two historic material groups for the same SKU.
    const route = /^\/api\/asset-groups\/([^/]+)\/images\/(\d+)$/.exec(image.url);
    const groupId=route?.[1]??sku.id, order=route ? Number(route[2]) : image.order;
    return {id:"sku-"+groupId+"-"+order, name:image.filename, url:image.url, skuNumber:sku.number,
      groupId,order,role:index===0?"主体正面":"其他视角"};
  });
}

export function sharedFrameProducts(draft:Draft, legacyFileUrl:string|null):FrameProduct[] {
  const products:FrameProduct[]=[];
  if(draft.example) products.push({id:"sample-sup-1001",name:"SUP-1001 桨板正面",url:"/aplus-editor/product.webp",role:"主体正面",skuNumber:"SUP-1001"});
  if(draft.file) products.push({id:"set-file-"+draft.file.name+"-"+draft.file.lastModified,name:draft.file.name,url:legacyFileUrl??"",file:draft.file,role:"主体正面"});
  products.push(...draft.sharedUploads.filter(p=>p.role==="主体正面"));
  if(draft.sku) products.push(...skuFrameProducts(draft.sku));
  products.push(...draft.sharedUploads.filter(p=>p.role!=="主体正面"));
  return withPrimary(products);
}

export function withPrimary(products:FrameProduct[]):FrameProduct[] {
  return products.map((p,i)=>{
    const role=i===0?"主体正面":p.role==="主体正面"?"其他视角":p.role;
    return role===p.role?p:{...p,role};
  });
}

export function applySharedProductChange(draft:Draft,patch:Partial<Draft>):Draft {
  const next={...draft,...patch};
  const before=sharedFrameProducts(draft,null), after=sharedFrameProducts(next,null);
  const sameView=(a:FrameProduct,b?:FrameProduct)=>a.id===b?.id && a.url===b.url && a.file===b.file && a.mask?.cutoutUrl===b.mask?.cutoutUrl;
  if (before.length===after.length && before.every((p,i)=>sameView(p,after[i]) && p.role===after[i].role)) return next;
  const sameMain=before.length>0 && sameView(before[0],after[0]);
  const frames={...draft.frames};
  for(const key of Object.keys(categories) as Category[]) {
    if(!frames[key])continue;
    frames[key]=frames[key]!.map(frame=>{
      if(frame.products!==null || !frame.edits)return frame;
      return {...frame,edits:sameMain?{mode:frame.edits.mode,state:frame.edits.state,thumbnail:""}:null};
    });
  }
  return {...next,frames};
}

export function groupFrames(draft: Draft, key: Category): Frame[] {
  const frames = draft.frames[key];
  return frames?.length ? frames : [freshFrame(key)];
}

export function flattenFrames(draft: Draft): { type: Category; frame: Frame; index: number }[] {
  return draft.order.flatMap(type => groupFrames(draft, type).map((frame, index) => ({ type, frame, index })));
}

type StoredFrame = Partial<Frame>;
type StoredDraft = Omit<Partial<Draft>, "frames"> & {
  frames?: Partial<Record<Category, StoredFrame | StoredFrame[]>>;
};

// Surface old per-image instructions in the same editable brief as new requests.
// A saved crop becomes a spatial instruction; future generations receive the full source.
function mergeReferenceInstructions(frame: StoredFrame, sources: FrameReference[]) {
  const parts = [frame.brief || ""];
  const references = sources.map((source, index) => {
    const instructions = [...(source.purposes || []), source.note?.trim()].filter(Boolean);
    if (source.region) {
      const {x, y, width, height} = source.region;
      const percent = (n: number) => Math.round(100 * n) + "%";
      instructions.push(`参考区域在图内横向 ${percent(x)}–${percent(x + width)}、纵向 ${percent(y)}–${percent(y + height)}`);
    }
    if (!instructions.length) return source;
    parts.push(`参考图${index + 1}（${source.name}） · ${instructions.join("，")}`);
    return {...source, purposes: [], note: "", region: null};
  });
  if (frame.templateNote?.trim()) parts.push("模板参考 · " + frame.templateNote.trim());
  return {references, brief: parts.filter(Boolean).join("\n"), templateNote: ""};
}

// IndexedDB structured-clones the original product file and each exported PNG Blob.
// Keep these objects intact when upgrading the earlier one-image-per-category shape.
export function restoreDraft(stored?: StoredDraft): Draft {
  const draft = { ...freshDraft(), ...stored, frames: {} as Draft["frames"] };
  for (const type of Object.keys(categories) as Category[]) {
    const saved = stored?.frames?.[type];
    if (!saved) continue;
    const group = Array.isArray(saved) ? saved : [saved];
    draft.frames[type] = group.map((item, index) => {
      const id = item.id || (index ? `${type}-${index + 1}` : type);
      const initial = freshFrame(type,id);
      const sources = item.references ?? (item.reference
        ? [{...item.reference,id:id+"-reference",purposes:[],note:""}] : []);
      const migrated = mergeReferenceInstructions(item, sources);
      return {...initial,...item,id,...migrated,reference:migrated.references[0]??null,
        ratio:item.ratio===undefined && item.edits?.mode==="scene" ? "8:5" : item.ratio??null,
        composition:item.composition??(item.edits?.mode==="scene"?"scene":item.edits?.mode==="product"?"product":initial.composition)};
    });
  }
  return draft;
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("youxiang-aplus-workspace", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("platforms");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  return connection;
}

const memory = new Map<Platform, Draft>();
const pending = new Map<Platform, Promise<void>>();
export async function loadDraft(site: Platform): Promise<Draft> {
  await pending.get(site)?.catch(() => undefined);
  const cached = memory.get(site);
  if (cached) return cached;
  const db = await database();
  const stored = await new Promise<StoredDraft | undefined>((resolve, reject) => {
    const read = db.transaction("platforms").objectStore("platforms").get(site);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
  return restoreDraft(stored);
}
export function saveDraft(site: Platform, draft: Draft): Promise<void> {
  memory.set(site, draft);
  // Serialize same-site writes; mobile navigation can switch pages during an IndexedDB write.
  const next = (pending.get(site) || Promise.resolve()).catch(() => undefined).then(async () => {
    if (memory.get(site) !== draft) return;
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("platforms", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
      tx.objectStore("platforms").put(draft, site);
    });
  });
  pending.set(site, next);
  return next;
}
