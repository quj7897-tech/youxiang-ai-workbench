import {describe, expect, it} from "vitest";
import {findLightBoardOnWater, matchesHarborBoard} from "../app/aplus/replacementTarget";

function image(width:number,height:number,pixel:(x:number,y:number)=>number[]){
  const data=new Uint8ClampedArray(4*width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...pixel(x,y),255],4*(y*width+x));
  return {data,width,height};
}

describe("定位水面参考照片中的桨板",()=>{
  it("在有水色上下边界的侧面长板上返回按原图归一化的角点",()=>{
    const pixels=image(240,160,(x,y)=>{
      const mid=92+x*.09;
      if(x>24&&x<218&&Math.abs(y-mid)<5)return [220,227,231];
      return [38,103,120];
    });
    const quad=findLightBoardOnWater(pixels);
    expect(quad).not.toBeNull();
    expect(quad![0].x).toBeCloseTo(25/240,2);
    expect(quad![1].x).toBeCloseTo(217/240,2);
    expect(quad![0].y).toBeLessThan(quad![3].y);
    expect(quad![0].y).toBeLessThan(quad![1].y);
  });
  it("不将白色画册、单独的小文字、灰色陆地上的白条或整幅水面误认成板",()=>{
    expect(findLightBoardOnWater(image(120,80,()=>[255,255,255]))).toBeNull();
    expect(findLightBoardOnWater(image(120,80,()=>[24,90,122]))).toBeNull();
    expect(findLightBoardOnWater(image(120,80,(x,y)=>x>20&&x<40&&y>42&&y<52?[255,255,255]:[20,91,132]))).toBeNull();
    expect(findLightBoardOnWater(image(120,80,(x,y)=>x>7&&x<109&&y>42&&y<51?[220,224,221]:[154,141,128]))).toBeNull();
  });
  it("同尺寸或相似海水色的照片不能套用专用遮挡蒙版",()=>{
    expect(matchesHarborBoard(image(60,40,()=>[90,147,159]),2000/1333)).toBe(false);
    expect(matchesHarborBoard(image(60,40,()=>[90,147,159]),1)).toBe(false);
  });
});
