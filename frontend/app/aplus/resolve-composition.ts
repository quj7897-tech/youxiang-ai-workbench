import taxonomy from "@/components/bestsellers/gallery-taxonomy.json";
import type { Category, Composition } from "./draft";

type Request = {
  category: Category;
  brief?: string | null;
  templateId?: string | null;
  previous?: Composition | null;
};

const person = /人物|模特|人像|真人|女子|男子|女生|男生|女孩|男孩|运动员|划手|有人|单人|双人|双脚站|手持桨|站在.{0,5}[桨浆]板|水上划[桨浆]|\b(?:person|people|rider|paddler|woman|man|model)\b/i;
const detail = /细节图|细节展示|细节排版|细节拼图|功能图|功能细节|产品细节|商品细节|部件细节|材质细节|把手细节|提手细节|防滑垫细节|纹理细节|细节窗|局部图|局部展示|特写|放大(?:图|窗|框|镜)|局部放大|放大.{0,6}(?:纹理|把手|细节)|(?:纹理|把手|细节).{0,5}放大|\b(?:close[- ]?ups?|insets?|detail shots?)\b/i;
const noPerson = /(?:不(?:要|需(?:要)?|用|显示|出现|放|加|保留|参考)|禁止|去掉|移除|删除|省略|避免|无|没有|别放)\s*(?:(?:显示|出现|加入|添加|保留|参考|使用|任何|有|单独|呈现)|(?:模板|参考图|图)\s*[\d一二三四五六七八九]*[中里的]*)*\s*(?:人(?:物|像|员)?|模特|真人|女子|男子)|(?:人物|模特)(?:不要出现|不入镜|不出镜|不出现|去掉)|\b(?:no|without)\s+(?:a\s+)?(?:people|person|model|rider)\b/i;
const noDetail = /(?:不(?:要|需(?:要)?|用|加|放|做|显示|参考)|禁止|去掉|移除|删除|避免|无|没有|别加)\s*(?:(?:额外|任何|单独|使用|添加|局部|圆形|方形|产品|材质|商品|部件)\s*)*(?:特写|放大|细节)|(?:细节窗|放大窗|局部特写)(?:去掉|取消)|\b(?:no|without)\s+(?:insets?|close[- ]?ups?)\b/i;
const productOnly = /(?:纯产品|纯商品|静物|只(?:放|要|拍|保留|展示)(?:产品|商品|桨板|浆板)|套装平铺|白底(?:产品|商品)|\bproduct[- ]only\b)/i;
const wholeProduct = /(?:商品|产品|桨板|浆板)(?:全貌|全景图)|多款(?:整板|并列)|规格(?:对照|对比)表|(?:套装|配件)清单|俯拍平铺/;
const appearanceOnly = /(?:只|仅)(?:需|要|是)?\s*(?:参考|借用|借鉴|沿用|采用|取|用|看|保留).{0,24}(?:配色|颜色|色调|色彩|字[体形号]|文字排版|排字|字距|光影|留白|色系|光线)/;
const preserveDetail = /(?:保证|保持|保留|还原|不要改变|不改动).{0,12}细节|细节.{0,6}(?:不变|一致|不能变)/;

function compose(scene: boolean, details: boolean): Composition {
  if (scene) return details ? "scene-details" : "scene";
  return details ? "details" : "product";
}

function templateLayout(id: string): Composition | undefined {
  const info = taxonomy.templates[id as keyof typeof taxonomy.templates];
  if (!info || !taxonomy.categories.banner.includes(info.category)) return;
  const usesPerson = person.test(info.content) || /板上瑜伽/.test(info.content);
  const usesDetails = info.category === "部件与材质细节" || info.category === "配件功能"
    || detail.test(info.visual);
  return compose(usesPerson, usesDetails);
}

// These rules choose the starting canvas only. The full brief continues to the
// generator, including requests which have no corresponding layout preset.
export function resolveComposition({ category, brief, templateId, previous }: Request): Composition {
  let scene: boolean | undefined;
  let details: boolean | undefined;
  let useTemplate = true;
  for (const phrase of (brief || "").split(/[，,。；;！!\n]|但(?:是)?|改为|同时|另外/)) {
    let clause = phrase;
    const styleReference = appearanceOnly.exec(clause);
    if (styleReference) {
      // “图1只参考配色” restricts that upload only. “模板只参考配色” also
      // prevents the template's people or inset windows from becoming defaults.
      if (/模板/.test(clause) || !/(?:参考图|图)\s*[\d一二三四五六七八九]/.test(clause)) useTemplate = false;
      // Keep any independent direction preceding the restricted reference.
      clause = clause.slice(0, styleReference.index).replace(/(?:人物图|人物场景图|特写图|模板|参考图|图)\s*[\d一二三四五六七八九]*(?:的)?$/, "");
    }
    if (wholeProduct.test(clause)) { scene = false; details = false; }
    if (noPerson.test(clause) || productOnly.test(clause)) scene = false;
    else if (person.test(clause)) scene = true;
    if (noDetail.test(clause)) details = false;
    else if (detail.test(clause) && !preserveDetail.test(clause)) details = true;
  }

  const categoryLayout: Composition = category === "detail" || category === "accessory" ? "details"
    : category === "scene" || category === "use" ? "scene" : "product";
  const fallback = previous ?? (useTemplate && templateId ? templateLayout(templateId) : undefined) ?? categoryLayout;
  // An explicit composition takes priority over the category or template. A
  // negative instruction alone removes only the corresponding element.
  if (scene === true || details === true) return compose(scene === true, details === true);
  return compose(scene ?? (fallback === "scene" || fallback === "scene-details"),
    details ?? (fallback === "details" || fallback === "scene-details"));
}
