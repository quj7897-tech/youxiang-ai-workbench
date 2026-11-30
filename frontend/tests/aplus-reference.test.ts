import { describe, expect, it } from "vitest";
import { sourceRectangle } from "@/app/aplus/reference-region";
import { posterLayoutHints } from "@/app/aplus/posterLayoutHints";
import { moduleTemplates, recommendForFrame, templateReferenceSignals } from "@/components/bestsellers/style-matching";

describe("per-frame reference intent", () => {
  it("keeps the blue action reference out of both palette and layout ranking", () => {
    expect(templateReferenceSignals({ purposes: ["人物动作"], note: "穿蓝色服装，参照握桨姿势" }))
      .toEqual({ pose: true, detail: false, arrangement: false, palette: false });
    expect(templateReferenceSignals({ purposes: ["文字排版"], note: "右边大标题" }))
      .toEqual({ pose: false, detail: false, arrangement: true, palette: false });
  });
  it("ranks intent-only references by catalog tags without reading the action image", async () => {
    const templates = moduleTemplates("aplus");
    const result = await recommendForFrame([{ url: "unused://pose", purposes: ["人物动作"], note: "" }], templates, "适用场景");
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.reason).toContain("人物场景标签");
    expect(result.reason).not.toContain("配色");
  });
  it("uses the selected region at full source resolution and clips the far edge", () => {
    expect(sourceRectangle(1200, 800, { x: .5, y: .25, width: .4, height: .5 }))
      .toEqual({ x: 600, y: 200, width: 480, height: 400 });
    expect(sourceRectangle(1200, 800, { x: .5, y: .25, width: .9, height: .9 }))
      .toEqual({ x: 600, y: 200, width: 600, height: 600 });
  });
  it("only adopts structural directions for their assigned purpose and lets the frame brief decide conflicts", () => {
    expect(posterLayoutHints("", "", [{ purposes:["人物动作"], note:"右侧大标题" }])).toEqual({});
    expect(posterLayoutHints("人物放左侧，右侧留给英文卖点。","标题靠左，圆形放大窗",[]))
      .toMatchObject({ textSide:"right", subjectSide:"left", detailShape:"circle" });
    expect(posterLayoutHints("不要照搬右侧大标题")).toEqual({});
  });
});
