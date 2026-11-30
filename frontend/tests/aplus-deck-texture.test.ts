import { describe, expect, it } from "vitest";
import { measureDeck, prepareDeck } from "../app/aplus/replacementTexture";

function mask(w: number, h: number, inside: (x: number, y: number) => boolean) {
  const rgba = new Uint8ClampedArray(w*h*4);
  for (let y=0; y<h; y++) for(let x=0; x<w; x++) {
    if(inside(x,y)) rgba[(y*w+x)*4+3]=255;
  }
  return rgba;
}

describe("实拍板面贴图", () => {
  it("保留透明板面真实长宽并将纵向照片转入横轴坐标", () => {
    const surface=mask(100,240,(x,y)=>((x-50)/21)**2+((y-120)/95)**2 < 1);
    const bounds=measureDeck(surface,100,240,false);
    expect(bounds).not.toBeNull();
    expect(Math.abs(Math.sin(bounds!.angle))).toBeCloseTo(1);
    expect(bounds!.right-bounds!.left).toBeGreaterThan(185);
    expect(bounds!.bottom-bounds!.top).toBeLessThan(46);
  });

  it("透明像素不足 6% 的已确认白色板沿保持原 alpha 和颜色", () => {
    const w=240,h=64,rgba=new Uint8ClampedArray(w*h*4);
    let cleared=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      rgba.fill(244,i,i+3);
      rgba[i+3]=y===0||y===h-1||x===0||x===w-1?0:y===1?73:255;
      if(rgba[i+3]===0)cleared++;
    }
    expect(cleared/(w*h)).toBeLessThan(.06);
    const original=rgba.slice();
    // The old unconfirmed studio-photo route cannot separate this white outline.
    expect(prepareDeck(rgba.slice(),w,h,false,false)).toBeNull();
    const bounds=prepareDeck(rgba,w,h,false,true);
    expect(bounds).not.toBeNull();
    expect(rgba).toEqual(original);
    expect(bounds!.top).toBeLessThanOrEqual(1);
  });

  it("复杂的不连贯轮廓与宽形物体均不作为桨板贴图", () => {
    const split=mask(220,90,(x,y)=>((x-55)/38)**2+((y-45)/21)**2<1 || ((x-175)/38)**2+((y-45)/21)**2<1);
    const logo=mask(100,100,(x,y)=>(x-50)**2+(y-50)**2<400);
    const parallel=mask(240,120,(x,y)=> ((x-120)/100)**2+((y-39)/16)**2<1 || ((x-120)/100)**2+((y-80)/16)**2<1);
    expect(measureDeck(split,220,90,false)).toBeNull();
    expect(measureDeck(logo,100,100,false)).toBeNull();
    expect(measureDeck(parallel,240,120,false)).toBeNull();
  });
});
