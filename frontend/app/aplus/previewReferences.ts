import type { ProductAsset, ReferenceAsset } from "./posterDrawing";

export type PreviewReference = { id:string; label:string; name:string; url:string };
type Template = { id:string; title:string; image:string };
const chineseDigits = "零一二三四五六七八九";

function imageNumber(label:string) {
  if (/^\d+$/.test(label)) return Number(label);
  const [tens, units] = label.split("十");
  return label.includes("十") ? (chineseDigits.indexOf(tens || "一") * 10 + chineseDigits.indexOf(units || "零")) : chineseDigits.indexOf(label);
}

export function previewReferences(references:ReferenceAsset[], template?:Template) {
  const images:PreviewReference[]=references.map((r,i)=>({
    id:"ref-"+(r.id || String(i+1)), label:"参考图"+(i+1), name:r.name, url:r.url,
  }));
  if(template) images.push({id:"template-"+template.id,label:"模板参考",name:template.title,url:template.image});
  return images;
}

export function waterSceneAvailable(main:ProductAsset|undefined, calibrated:boolean, restored:boolean, sku:string|null, brief:string) {
  if(!main)return false;
  if(calibrated||restored||/^SUP(?:[-_ ]|\d|$)/i.test(sku||""))return true;
  const paddle=/桨板|浆板|划桨|划浆|paddle[ -]?board|stand[ -]up paddl|\bSUP\b/i;
  if(paddle.test(main.name))return true;
  return brief.split(/[，,。；;\n]/).some(clause=>
    paddle.test(clause)&&!/(?:不要|不用|忽略|不沿用|不参考).*(?:桨板|浆板|划桨|划浆)|只参考.*(?:配色|字体|排版)/.test(clause));
}

// Free-form guidance is kept intact for generation. Only explicit, numbered
// scene/background requests are interpreted locally for the compositing canvas.
export function referenceBackdrop(brief:string, sources:PreviewReference[], referenceOnly:boolean) {
  const label=/(?:产品图|商品图|参考图|图)\s*([\d零一二三四五六七八九十]+)|第\s*([\d零一二三四五六七八九十]+)\s*张(?:参考图)?|模板(?:参考|图)?/g;
  const scene=/背景|环境|底图|底层|场景|人物|模特|动作|姿势/;
  const excluded=/不要|不用|不采用|不沿用|不参考|忽略/;
  let preferred:PreviewReference|undefined;
  const secondary=new Set<string>();
  for(const fragment of brief.split(/[。；;，,\n]/)){
    const matches=Array.from(fragment.matchAll(label));
    for(const [i,match] of matches.entries()){
      if(/^(产品|商品)图/.test(match[0]))continue;
      const number=imageNumber(match[1]||match[2]||"");
      const source=match[0].startsWith("模板") ? sources.find(s=>s.label==="模板参考") : sources.find(s=>s.label==="参考图"+number);
      if(!source)continue;
      const before=fragment.slice(0,match.index);
      const following=fragment.slice(match.index!+match[0].length,matches[i+1]?.index);
      const usage=following.trim() || (matches.length===1 ? before : "");
      if(excluded.test(usage) || (i===0 && excluded.test(before))){secondary.add(source.id);continue;}
      if(scene.test(usage))preferred=source;
      else if(/文字|字体|排版|标题|配色|纹理|细节|图标/.test(usage))secondary.add(source.id);
    }
  }
  const firstScene=sources.find(s=>s.label!=="模板参考"&&!secondary.has(s.id));
  if(!preferred && /(?:参考图|照片)(?:里的|中的|的)(?:真实)?(?:人物|模特|背景|环境|场景)/.test(brief))
    preferred=firstScene;
  return preferred || (referenceOnly ? sources.find(s=>!secondary.has(s.id))||sources[0] : undefined);
}

// A replacement has two distinct sources: the photographed product and the
// reference that contains the old board. A typography reference is never the
// target just because it was uploaded first.
export function replacementReference(brief:string, sources:PreviewReference[]) {
  if (!sources.length) return undefined;
  const board = /桨板|浆板|板身|板子|旧板|原板|原来的板|paddle[ -]?board/i;
  const change = /替换(?:掉|到|进|成|为)?|换(?:掉|成|为|到|进|上)|更换|换板|replace/gi;
  const frameNumber = /(?:参考图|参考照(?:片)?|(?<!产品|商品)图)\s*([\d零一二三四五六七八九十]+)|第\s*([\d零一二三四五六七八九十]+)\s*张(?:参考图|参考照(?:片)?)/g;
  const referenceFor = (m:RegExpMatchArray) => sources.find(s=>s.label==="参考图"+imageNumber(m[1]||m[2]));
  let requested = false;
  for (const clause of brief.split(/[。；;，,！!？?\n]/)) {
    for (const action of clause.matchAll(change)) {
      const before = clause.slice(0,action.index).trimEnd();
      const after = clause.slice(action.index!+action[0].length).trimStart();
      if (/(?:不要|不用|不必|不需要|禁止|别|不)(?:再|去|把[^，。；]{0,24})?$/.test(before)) continue;
      // “替换文案”“更换背景” have distinct targets even on a board poster.
      if (/^(?:参考图\s*[\d一二三四五六七八九十]+(?:中|里)?的?)?(?:背景|字体|文字|标题|文案|人物|模特|桨板的颜色)/.test(after)) continue;
      const afterRefs=Array.from(after.matchAll(frameNumber));
      const beforeRefs=Array.from(before.matchAll(frameNumber));
      const following=afterRefs[0];
      const preceding=beforeRefs.at(-1);
      if (!board.test(before.slice(-38)+after.slice(0,42)) && !(/^换板$/.test(action[0]))) continue;
      requested=true;
      // “把产品换到图2中” vs “把图2里的板换成产品图1”.
      if (following && following.index!<=14 &&
          (board.test(after.slice(following.index!+following[0].length,following.index!+following[0].length+18)) || /到|进/.test(action[0]))) return referenceFor(following);
      if (preceding && before.length-preceding.index!-preceding[0].length<=26 &&
          board.test(before.slice(preceding.index!+preceding[0].length))) return referenceFor(preceding);
    }
  }
  if (!requested) return undefined;
  const uploaded=sources.filter(s=>s.label!=="模板参考");
  return referenceBackdrop(brief, sources, false) || (uploaded.length===1 ? uploaded[0] : undefined);
}

export function productDetailRoles(products:ProductAsset[],brief:string) {
  const roles=new Map<number,string>();
  const marker=/(?:产品|商品)(?:图|实拍)\s*([\d零一二三四五六七八九十]+)|第\s*([\d零一二三四五六七八九十]+)\s*张(?:产品图|商品图)/g;
  for(const clause of brief.split(/[，,。；;\n]/)){
    const mentions=Array.from(clause.matchAll(marker));
    for(const [index,match] of mentions.entries()){
      const n=imageNumber(match[1]||match[2]||"")-1;
      // The first product photograph remains the identity source.
      if(n<=0 || n>=products.length)continue;
      const after=clause.slice(match.index!+match[0].length,mentions[index+1]?.index);
      const use=after.trim()||(mentions.length===1?clause.slice(0,match.index):"");
      if(/不(?:要|参考|使用|用|采用)|忽略/.test(clause))continue;
      if(/把手|提手|握把|手柄/i.test(use))roles.set(n,"把手细节");
      else if(/eva|脚垫|防滑(?:垫|纹理)/i.test(use))roles.set(n,"EVA 纹理");
    }
  }
  return roles.size?products.map((p,i)=>roles.has(i)?{...p,role:roles.get(i)}:p):products;
}
