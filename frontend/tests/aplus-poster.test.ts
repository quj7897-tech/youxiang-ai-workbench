import { describe, expect, it, vi } from "vitest";
import { previewReferences, productDetailRoles, referenceBackdrop, replacementReference, waterSceneAvailable } from "../app/aplus/previewReferences";
import { posterLayoutHints } from "../app/aplus/posterLayoutHints";
import { aspectOf, drawPoster, initialPoster, type ProductAsset } from "../app/aplus/posterDrawing";

const products:ProductAsset[]=[
  {id:"deck",name:"海龟桨板",url:"deck.webp",role:"主体正面"},
  {id:"handle",name:"把手细节",url:"handle.webp",role:"把手细节"},
  {id:"eva",name:"防滑纹理",url:"eva.webp",role:"EVA 纹理"},
];
function fakeSurface(){
  const ctx=new Proxy({measureText:(value:string)=>({width:value.length*10})} as unknown as Record<string,unknown>,{
    get(obj,key:string){return obj[key]|| (obj[key]=vi.fn());}
  });
  const canvas={width:0,height:0,getContext:()=>ctx} as unknown as HTMLCanvasElement;
  return {ctx,canvas};
}
const images=Object.fromEntries(products.map(p=>[p.id,{naturalWidth:1000,naturalHeight:2000}])) as Record<string,HTMLImageElement>;
describe("分层商品海报",()=>{
  it("根据角色取两张真实细节图，并保留重新打开的取景范围",()=>{
    const layout=initialPoster({},products,"材质展示","details");
    expect(layout.details.map(i=>i.assetId)).toEqual(["eva","handle"]);
    const expected={...layout,details:[{...layout.details[0],cropX:.32,zoom:3},layout.details[1]]};
    expect(initialPoster(expected,products,"旧标题","details")).toMatchObject(expected);
  });
  it("同一主体移动后，引线随主体移动，细节窗留在原位置",()=>{
    const {ctx,canvas}=fakeSurface();
    const aspect=aspectOf("2.4:1"), layout=initialPoster({},products,"","scene-details");
    const before=drawPoster(canvas,layout,images,aspect,2000);
    const first=vi.mocked(ctx.lineTo as CanvasRenderingContext2D["lineTo"]).mock.calls[0][0];
    const after=drawPoster(canvas,{...layout,imageX:layout.imageX+.08},images,aspect,2000);
    const last=vi.mocked(ctx.lineTo as CanvasRenderingContext2D["lineTo"]).mock.calls[1][0];
    expect(last-first).toBeCloseTo(80);
    expect(after.insets).toEqual(before.insets);
    expect(canvas.width).toBe(2000);
    expect(canvas.height).toBe(833);
    const drawn=vi.mocked(ctx.drawImage as CanvasRenderingContext2D["drawImage"]).mock.calls;
    expect(drawn.some(([image])=>image===images.eva)).toBe(true);
    expect(drawn.some(([image])=>image===images.handle)).toBe(true);
  });
  it("只有产品正面时，放大窗可从正面裁取并单独关闭",()=>{
    const layout=initialPoster({},[products[0]],"单图","details");
    expect(layout.details[0]).toMatchObject({enabled:true,assetId:"deck"});
    expect(layout.details[1].enabled).toBe(false);
    const {canvas}=fakeSurface();
    const result=drawPoster(canvas,{...layout,details:layout.details.map(d=>({...d,enabled:false}))},images,aspectOf("3:4"),2000);
    expect(result.insets[0].w).toBe(0);
    expect([canvas.width,canvas.height]).toEqual([1500,2000]);
  });
});

describe("按统一需求选择预览素材",()=>{
  const refs=previewReferences([
    {id:"copy",name:"英文排版",url:"copy.jpg"},
    {id:"photo",name:"实拍",url:"photo.jpg"},
  ],{id:"banner",title:"横幅",image:"banner.jpg"});

  it("按编号取场景并保留模板的独立身份",()=>{
    expect(referenceBackdrop("参考图一只参考文字排版；参考图二参考人物和背景。",refs,true)?.url).toBe("photo.jpg");
    expect(referenceBackdrop("背景用第2张参考图，模板只参考文字",refs,true)?.url).toBe("photo.jpg");
    expect(referenceBackdrop("以模板参考作底图，参考图2参照字体",refs,true)?.label).toBe("模板参考");
    expect(referenceBackdrop("产品图2只是细节",refs,false)).toBeUndefined();
    expect(referenceBackdrop("",refs.slice(-1),true)?.url).toBe("banner.jpg");
    expect(referenceBackdrop("沿用参考图中的人物和环境",refs,false)?.url).toBe("copy.jpg");
  });

  it("从运营自由描述中找到要换板的照片，产品编号和文字参考不混用",()=>{
    const brief="将上面预览的这个人在水中浆板场景图 人物浆板的角度风格参考图2 文字的排版参考图1的 文案字体排版可以完全用图1的文字 将图1的文案放到图2中 然后保证图2 图片和字体的排版保持协调 图片中的人物和浆板和场景整体保持协调 要将我自己的这个浆板 替换掉参考图2的这个浆板";
    for(const request of [brief,"把图二里的旧板换成产品图1","把自己的桨板替换到参考图2里","用产品图1替换参考图二里的桨板，图1只借排版"]){
      expect(replacementReference(request,refs)?.url).toBe("photo.jpg");
    }
    for(const request of ["只借图2的站姿，图1借排版","不要替换图2中的桨板","将参考图2里的桨板换成背景中的人物","把标题换成参考图1上的文字","用我的桨板替换图3中的桨板"]){
      expect(replacementReference(request,refs)).toBeUndefined();
    }
  });

  it("通用商品和纯参考预览不进入专用桨板标定",()=>{
    const appliance={id:"sku-73",name:"咖啡机正面.jpg",url:"appliance.jpg"};
    expect(waterSceneAvailable(appliance,false,false,"BREW-001","参考图1取人物和厨房环境，右侧排萃取功能信息")).toBe(false);
    expect(waterSceneAvailable(undefined,true,false,"SUP-1001","划桨板")).toBe(false);
    expect(waterSceneAvailable(appliance,false,false,"SUP-1001","")).toBe(true);
    expect(waterSceneAvailable({...appliance,name:"IMG_0001.jpg"},false,false,null,"模特站在桨板上划桨")).toBe(true);
    expect(waterSceneAvailable({...appliance,name:"红色桨板正面"},false,false,null,"")).toBe(true);
    expect(waterSceneAvailable(appliance,false,true,null,"")).toBe(true);
  });

  it("把需求明确指定的标题与副标题设成可编辑文案",()=>{
    const hints=posterLayoutHints("参考图2的排版。副标题写「轻松握持」，主标题写‘防滑 EVA’。");
    expect(initialPoster({},[],"适用场景",undefined,undefined,hints)).toMatchObject({title:"防滑 EVA",subtitle:"轻松握持"});
    expect(initialPoster({title:"已修改"},[],"适用场景",undefined,undefined,hints).title).toBe("已修改");
    expect(posterLayoutHints("标题参考图2，不需要照搬示例").title).toBeUndefined();
  });

  it("无商品时用真实底图绘制背景，导出中不出现虚构商品",()=>{
    const {ctx,canvas}=fakeSurface();
    const refImage={naturalWidth:1400,naturalHeight:700} as HTMLImageElement;
    const layout=initialPoster({},[],"","","");
    const result=drawPoster(canvas,layout,{$background:refImage},2,2000);
    expect(result.product.w).toBe(0);
    expect(result.insets.every(b=>b.w===0)).toBe(true);
    expect(vi.mocked(ctx.drawImage as CanvasRenderingContext2D["drawImage"]).mock.calls.map(c=>c[0])).toEqual([refImage]);
  });

  it("从文字提取两张真实产品图的细节用途，并遵守重新排序",()=>{
    const unassigned=products.map(p=>({...p,role:"其他视角"}));
    const assigned=productDetailRoles(unassigned,"参考图2借用字体。产品图2是提手，产品图3展示 EVA 脚垫。");
    expect(assigned.map(a=>a.role)).toEqual(["其他视角","把手细节","EVA 纹理"]);
    expect(initialPoster({},assigned,"","scene-details").details.map(d=>d.assetId)).toEqual(["eva","handle"]);
    expect(productDetailRoles(unassigned,"产品图3是提手，第二张产品图是 EVA 脚垫").map(a=>a.role)).toEqual(["其他视角","EVA 纹理","把手细节"]);
    expect(productDetailRoles(unassigned,"不要用产品图2当作把手")).toBe(unassigned);
  });
});
