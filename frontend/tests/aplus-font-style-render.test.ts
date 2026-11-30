import { describe, expect, it } from "vitest";
import { getFontStyle } from "../app/aplus/fontStyles";
import { drawPoster, initialPoster } from "../app/aplus/posterDrawing";

function captureDraw(styleId: string) {
  const calls: { text: string; color: string; blur: number; font: string }[] = [];
  const context = {
    fillStyle: "", textBaseline: "", font: "", letterSpacing: "", shadowColor: "transparent",
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    setTransform() {}, fillRect() {},
    save() { saved.push({shadowColor:this.shadowColor,shadowBlur:this.shadowBlur,shadowOffsetX:this.shadowOffsetX,shadowOffsetY:this.shadowOffsetY}); },
    restore() { Object.assign(this,saved.pop()); },
    measureText(text: string) { return {width:text.length*12}; },
    fillText(text: string) { calls.push({text,color:this.shadowColor,blur:this.shadowBlur,font:this.font}); },
  };
  const saved: {shadowColor:string;shadowBlur:number;shadowOffsetX:number;shadowOffsetY:number}[] = [];
  const canvas = {width:0,height:0,getContext:()=>context} as unknown as HTMLCanvasElement;
  const layout = initialPoster({}, [], "");
  layout.title = "TITLE";
  layout.subtitle = "SUBTITLE";
  drawPoster(canvas,layout,{},1,1000,undefined,null,getFontStyle(styleId),"textOnly");
  return calls;
}

describe("font style canvas rendering", () => {
  it("uses the cyan glow from the tech preview for the title only", () => {
    const calls=captureDraw("tech");
    expect(calls.some(call=>call.text==="TITLE" && call.color==="rgba(0,220,255,.35)" && call.blur>0)).toBe(true);
    expect(calls.filter(call=>call.text==="SUBTITLE")).toHaveLength(1);
    expect(calls.find(call=>call.text==="SUBTITLE")?.font).toMatch(/^400 /);
  });

  it("renders both gold preview shadows on the title", () => {
    const colors=captureDraw("gold").filter(call=>call.text==="TITLE").map(call=>call.color);
    expect(colors).toContain("#8b6224");
    expect(colors).toContain("rgba(0,0,0,.5)");
  });
});
