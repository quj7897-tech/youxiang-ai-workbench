import { describe, expect, it } from "vitest";
import { resolveComposition } from "../app/aplus/resolve-composition";

describe("单张需求选择起始画布", () => {
  it("同一分类可以根据图片用途选择三种完全不同的构图", () => {
    const resolve = (brief: string) => resolveComposition({ category:"detail", brief });
    expect(resolve("图1沿用人物和环境，图2参考文字排版，右侧介绍防滑功能。")).toBe("scene");
    expect(resolve("参考图一的人物动作，右侧用产品图二展示 EVA 的局部放大。")).toBe("scene-details");
    expect(resolve("只展示产品，使用把手特写和功能图排版。")).toBe("details");
  });

  it("忽略颜色参考图中的人物和保持实物细节一致的要求", () => {
    expect(resolveComposition({ category:"kit", brief:"只参考图1人物场景的配色，保证产品细节保持一致。" })).toBe("product");
    expect(resolveComposition({ category:"kit", templateId:"sample-01", brief:"模板只借用字体。" })).toBe("product");
    expect(resolveComposition({ category:"kit", templateId:"sample-01", brief:"图1只参考配色。" })).toBe("scene");
  });

  it("尊重排除指令，也不把“人物不变”误解为去掉人物", () => {
    expect(resolveComposition({ category:"scene", brief:"不需要人物，给气阀一个特写。" })).toBe("details");
    expect(resolveComposition({ category:"detail", brief:"人物保持不变，不要圆形放大窗。" })).toBe("scene");
    expect(resolveComposition({ category:"scene", previous:"scene-details", brief:"不出现人物" })).toBe("details");
  });

  it("按具体卖点排版，保留同一句里其他独立指令", () => {
    expect(resolveComposition({ category:"scene", brief:"俯拍平铺套装清单，标注尺寸" })).toBe("product");
    expect(resolveComposition({ category:"kit", brief:"人物在水上划桨，图2只参考文字排版，但要补充把手细节。" })).toBe("scene-details");
    expect(resolveComposition({ category:"kit", brief:"模特手持桨，人物场景图只参考颜色。" })).toBe("scene");
  });

  it("无明确要求时保留旧构图，再按模板内容或分类处理", () => {
    expect(resolveComposition({ category:"scene", previous:"product", brief:"加英文标题" })).toBe("product");
    expect(resolveComposition({ category:"spec", templateId:"sample-11" })).toBe("details");
    expect(resolveComposition({ category:"hero", templateId:"sample-13" })).toBe("product");
    expect(resolveComposition({ category:"scene", templateId:"removed" })).toBe("scene");
  });
});
