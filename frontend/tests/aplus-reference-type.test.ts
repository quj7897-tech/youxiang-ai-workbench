import { describe,expect,it,vi } from "vitest";
import { refreshTextPage,restoreTypeSettings,textPageVersion,typographySource } from "../app/aplus/referenceTypography";
import { previewReferences } from "../app/aplus/previewReferences";
import { drawPoster,initialPoster } from "../app/aplus/posterDrawing";
const refs=previewReferences([{id:"copy",name:"A+ 海报.png",url:"copy"},{id:"photo",name:"水上实拍.jpg",url:"photo"}]);
describe("参考文案进入预览和输出",()=>{
  it("区分文字来源、场景底图和粘贴目的地，两张调换顺序同样成立",()=>{
    expect(typographySource("人物桨板的角度风格参考图2  文字的排版参考图1的  文案字体排版可以完全用图1的文字  将图1的文案放到图2中",refs)?.label).toBe("参考图1");
    expect(typographySource("文案参考图二的文字字体、排版，人物动作来自图一",refs)?.label).toBe("参考图2");
    expect(typographySource("场景参考图一，文案参考图二",refs)?.label).toBe("参考图2");
    expect(typographySource("文字的排版参考图二",refs)?.label).toBe("参考图2");
    expect(typographySource("图二只参考配色，不要复制文案",refs)).toBeUndefined();
    expect(typographySource("将产品图1换到图2的场景里",refs)).toBeUndefined();
  });
  it("同一需求恢复手动选项与逐行编辑，无关来源与旧参考不沿用",()=>{
    const a=refs[0].id,b=refs[1].id;
    const current={requestedId:a,sourceId:b,edits:{2:"另一条文案"},offsetX:.2};
    expect(restoreTypeSettings(current,a,refs)).toMatchObject({sourceId:b,edits:{2:"另一条文案"}});
    expect(restoreTypeSettings(current,b,refs)).toMatchObject({sourceId:b,edits:{}});
    expect(restoreTypeSettings(current,a,[refs[0]])).toMatchObject({sourceId:a,edits:{}});
    expect(restoreTypeSettings({...current,sourceId:""},a,refs).sourceId).toBe("");
  });
  it("旧草稿补回漏字后，已修改的行仍绑定原文",()=>{
    const row=(text:string,y:number)=>({text,y,x:.6,width:.25,height:.1,ink:"#fff",weight:800});
    const first=row("INCREASE OF",.093),last=row("IN EVA AREA",.397),sourceId=refs[0].id;
    const oldPage={sourceId,aspect:1000/410,lines:[first,last]};
    const newPage={...oldPage,version:textPageVersion,lines:[first,row("30%",.228),last]};
    const draft={...restoreTypeSettings(null,sourceId,refs),page:oldPage,edits:{1:"ON THE DECK"},offsetX:.05};
    const upgraded=refreshTextPage(draft,newPage);
    expect(upgraded.edits).toEqual({2:"ON THE DECK"});
    expect(upgraded.offsetX).toBe(.05);
    expect(upgraded.page).toBe(newPage);
  });
  it("主预览、缩略图和高分辨率 PNG 走同一个叠印路径",()=>{
    const drawImage=vi.fn(),fake=new Proxy({drawImage} as Record<string,unknown>,{get:(o,k:string)=>o[k]||(o[k]=vi.fn())});
    const canvas={getContext:()=>fake} as unknown as HTMLCanvasElement;
    const overlay={} as HTMLCanvasElement,layout=initialPoster({},[],"","product");
    for(const width of [600,1050,2000])drawPoster(canvas,layout,{},16/9,width,undefined,overlay);
    expect(drawImage.mock.calls).toEqual(Array(3).fill([overlay,0,0,1000,562.5]));
  });
});
