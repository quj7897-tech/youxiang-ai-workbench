import {describe, expect, it, vi} from "vitest";
import {photoBounds,pointOnPhoto,quadToTexture,savedBoardPlacement,translatedQuad,validBoardQuad} from "../app/aplus/boardProjection";
import {drawPoster,initialPoster} from "../app/aplus/posterDrawing";
import type {BoardQuad} from "../app/aplus/replacementTarget";

const quad:BoardQuad=[{x:.13,y:.57},{x:.92,y:.75},{x:.9,y:.86},{x:.12,y:.65}];
describe("参考场景原位换板",()=>{
  it("从真实透视四角反算原片的四个角，避免 Logo 镜像或拼缝",()=>{
    const m=quadToTexture(quad)!;
    for(const [i,p] of quad.entries()){
      const den=m[6]*p.x+m[7]*p.y+m[8];
      expect((m[0]*p.x+m[1]*p.y+m[2])/den).toBeCloseTo([0,1,1,0][i]);
      expect((m[3]*p.x+m[4]*p.y+m[5])/den).toBeCloseTo([0,0,1,1][i]);
    }
    expect(validBoardQuad(quad)).toBe(true);
    expect(validBoardQuad([quad[0],quad[2],quad[1],quad[3]])).toBe(false);
  });
  it("防止换参考图或 SKU 后沿用旧板的几何；拖动不得越出照片",()=>{
    const saved={referenceId:"ref-2",productId:"sup1001",quad,reversed:true};
    expect(savedBoardPlacement(saved,"ref-2","sup1001")).toEqual(saved);
    expect(savedBoardPlacement(saved,"ref-1","sup1001")).toBeUndefined();
    expect(savedBoardPlacement(saved,"ref-2","sup1002")).toBeUndefined();
    const moved=translatedQuad(quad,.4,-.8);
    expect(Math.max(...moved.map(p=>p.x))).toBeCloseTo(1);
    expect(Math.min(...moved.map(p=>p.y))).toBeCloseTo(0);
    expect(moved[1].x-moved[0].x).toBeCloseTo(quad[1].x-quad[0].x);
  });
  it("换板模式在不同尺寸下只绘制合成结果，不额外盖一张竖直产品照",()=>{
    const ctx=new Proxy({measureText:(v:string)=>({width:v.length*8})} as Record<string,unknown>,{
      get(obj,key:string){return obj[key]||(obj[key]=vi.fn());}
    });
    const c={getContext:()=>ctx} as unknown as HTMLCanvasElement;
    const photo={naturalWidth:2000,naturalHeight:1333} as HTMLImageElement,main={naturalWidth:700,naturalHeight:1200} as HTMLImageElement;
    const merged={} as HTMLCanvasElement;
    const layout=initialPoster({},[{id:"main",name:"桨板",url:"deck.webp"}],"");
    for(const width of [1050,2000,600]){
      const bounds=drawPoster(c,layout,{$background:photo,main},1,width,{composite:merged,quad});
      expect(bounds.product.w).toBeCloseTo(800);
    }
    const calls=vi.mocked(ctx.drawImage as CanvasRenderingContext2D["drawImage"]).mock.calls;
    expect(calls.map(call=>call[0])).toEqual([merged,merged,merged]);
    const letterbox=photoBounds(2000,1333,1);
    expect(pointOnPhoto({x:.5,y:.5},letterbox)).toEqual({x:.5,y:.5});
    expect(letterbox.h).toBeCloseTo(.6665);
  });
});
