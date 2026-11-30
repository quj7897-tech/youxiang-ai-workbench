import { getImageProps } from "next/image";
import catalog from "@/lib/bestsellers/catalog.json";
import taxonomy from "./gallery-taxonomy.json";
import { sourceRectangle } from "@/app/aplus/reference-region";
import type { ReferenceCrop } from "@/app/aplus/draft";

export type StyleModule = "sets" | "aplus";
type CategoryInfo = (typeof taxonomy.templates)[keyof typeof taxonomy.templates];
const infoById: Partial<Record<string, CategoryInfo>> = taxonomy.templates;

export function moduleCategories(module: StyleModule) {
  return taxonomy.categories[module === "sets" ? "selling" : "banner"];
}

export function moduleTemplates(module: StyleModule) {
  const group = module === "sets" ? "selling" : "banner";
  return catalog.filter(template => template.group === group).map(template => ({
    ...template,
    info: infoById[template.id],
  }));
}

export type StyleTemplate = ReturnType<typeof moduleTemplates>[number];

const side = 32;
const cells = 4;
const bucketsPerChannel = 8;

function imageSignature(img: HTMLImageElement, region?: ReferenceCrop | null) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("图像分析不可用");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, side, side);
  const crop = sourceRectangle(img.naturalWidth, img.naturalHeight, region);
  ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, side, side);
  const pixels = ctx.getImageData(0, 0, side, side).data;
  const histogram = new Float64Array(3 * bucketsPerChannel);
  const layout = new Float64Array(cells * cells * 3);
  const cellSide = side / cells;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const cell = Math.floor(y / cellSide) * cells + Math.floor(x / cellSide);
      for (let channel = 0; channel < 3; channel++) {
        const value = pixels[(y * side + x) * 4 + channel];
        histogram[channel * bucketsPerChannel + Math.floor(value * bucketsPerChannel / 256)] += 1 / (side * side);
        layout[cell * 3 + channel] += value / (255 * cellSide * cellSide);
      }
    }
  }
  return { histogram, layout };
}

type Signature = ReturnType<typeof imageSignature>;
const templateCache = new Map<string, Promise<Signature>>();

async function loadSignature(src: string, region?: ReferenceCrop | null) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return imageSignature(image, region);
}

function templateSignature(template: StyleTemplate) {
  const cached = templateCache.get(template.image);
  if (cached) return cached;
  const { props } = getImageProps({ src: template.image, width: side, height: side, alt: "" });
  const request = loadSignature(props.src)
    .catch(() => loadSignature(template.image))
    .catch((error: unknown) => {
      templateCache.delete(template.image);
      throw error;
    });
  templateCache.set(template.image, request);
  return request;
}

function distance(left: Signature, right: Signature) {
  let colorDifference = 0;
  let layoutDifference = 0;
  for (let i = 0; i < left.histogram.length; i++) {
    colorDifference += Math.abs(left.histogram[i] - right.histogram[i]);
  }
  for (let i = 0; i < left.layout.length; i++) {
    layoutDifference += Math.abs(left.layout[i] - right.layout[i]);
  }
  return 0.6 * colorDifference / 6 + 0.4 * layoutDifference / left.layout.length;
}

export async function recommendFromImage(file: File, templates: StyleTemplate[]) {
  const url = URL.createObjectURL(file);
  try {
    const reference = await loadSignature(url);
    const scores = await Promise.allSettled(templates.map(async template => ({
      template,
      distance: distance(reference, await templateSignature(template)),
    })));
    const matches = scores.flatMap(score => score.status === "fulfilled" ? [score.value] : []);
    if (!matches.length) throw new Error("暂无可比对的模板");
    return matches.sort((a, b) => a.distance - b.distance).slice(0, 4).map(match => match.template);
  } finally {
    URL.revokeObjectURL(url);
  }
}

type FrameReference = { url: string; purposes: string[]; note: string; region?: ReferenceCrop | null };

// A blue action reference should never outweigh the black-and-white reference picked for its type layout.
export function templateReferenceSignals(reference: Pick<FrameReference, "purposes" | "note">) {
  const selected = reference.purposes.join(" ");
  const specified = selected && !/^(整体|整体风格|其他)$/.test(selected);
  const intent = specified ? selected : reference.note;
  let palette = /配色|色彩|色调|颜色|色系|光影|氛围/.test(intent);
  let arrangement = /构图|布局|版式|排版|字体|文字|标题|留白|分栏|放大窗/.test(intent);
  const pose = /姿势|姿态|人物|动作/.test(intent);
  const detail = /细节|局部|纹理|材质|特写/.test(intent);
  if (!palette && !arrangement && !pose && !detail) {
    palette = true; arrangement = true;
  }
  return { palette, arrangement, pose, detail };
}

function paletteDifference(a: Signature, b: Signature) {
  let total = 0;
  for (let i=0;i<a.histogram.length;i++) total += Math.abs(a.histogram[i]-b.histogram[i]);
  return total / 6;
}

// Compare relative luminance across the grid. A warm photo and a cool photo can share a layout.
function layoutPattern(signature: Signature) {
  const luminance = Array.from({ length: cells*cells }, (_, i) => {
    const index = i*3;
    return .2126*signature.layout[index] + .7152*signature.layout[index+1] + .0722*signature.layout[index+2];
  });
  const mean = luminance.reduce((sum, value) => sum + value, 0) / luminance.length;
  const scale = Math.max(.09, Math.sqrt(luminance.reduce((sum, v) => sum + (v-mean)**2, 0)/luminance.length));
  return luminance.map(v => (v-mean)/scale);
}

export async function recommendForFrame(references: FrameReference[], templates: StyleTemplate[], category?: string) {
  if (!references.length) return { items: [], reason: "" };
  const signals = references.map(templateReferenceSignals);
  const readers = await Promise.all(references.map(async (ref, i) => {
    const signal = signals[i];
    if (!signal.palette && !signal.arrangement) return null;
    const signature = await loadSignature(ref.url, ref.region);
    return { signature, pattern: layoutPattern(signature), signal };
  }));
  const visual = readers.filter(item => item !== null);
  const hasPose = signals.some(v => v.pose), hasDetail = signals.some(v => v.detail);
  const ranked = await Promise.allSettled(templates.map(async (template, index) => {
    let visualScore = 0, checks = 0;
    if (visual.length) {
      const candidate = await templateSignature(template);
      const pattern = layoutPattern(candidate);
      for (const { signature, pattern: referencePattern, signal } of visual) {
        if (signal.palette) {
          visualScore += paletteDifference(signature, candidate); checks++;
        }
        if (signal.arrangement) {
          const difference = pattern.reduce((sum,v,j) => sum + Math.abs(v-referencePattern[j]), 0);
          visualScore += Math.min(1, difference/(2*pattern.length)); checks++;
        }
      }
    }
    const info = template.info;
    const description = info ? Object.values(info).join(" ") : "";
    const tagBonus = (hasPose && /人物|场景|体验|运动|携板|划行/.test(description) ? .075 : 0)
      + (hasDetail && /特写|局部|材质|细节|配件/.test(description) ? .075 : 0)
      + (category && info?.category===category ? .045 : 0);
    return { template, index, score: (checks ? visualScore/checks : 0) - tagBonus };
  }));
  const matches = ranked.flatMap(value => value.status === "fulfilled" ? [value.value] : []);
  if (templates.length && !matches.length) throw new Error("未能读取模板图片。");
  const evidence = [
    signals.some(v=>v.arrangement) && "排版参考图的明暗分布",
    signals.some(v=>v.palette) && "配色参考图的色彩",
    hasPose && "人物场景标签", hasDetail && "局部细节标签",
  ].filter(Boolean);
  return { items: matches.sort((a,b) => a.score-b.score || a.index-b.index).slice(0,4).map(v=>v.template),
    reason: "按" + evidence.join("、") + "匹配" };
}
