import { expect, it, vi } from "vitest";
import { generationProduct, hasLegacySampleMask, maskEditingProduct, maskForDraft, previewProduct } from "../app/aplus/material-files";
import type { FrameProduct } from "../app/aplus/draft";

it("previews and submits each frame's cutout without modifying the SKU original", async () => {
  const original:FrameProduct={id:"sku-7",name:"板面.jpg",url:"/api/asset-groups/7/images/0",groupId:"7",order:0,role:"主体正面"};
  const fitted:FrameProduct={...original,mask:{source:"manual",points:[],cutoutUrl:"data:image/png;base64,AAAA"}};
  const another:FrameProduct={...fitted,mask:{...fitted.mask!,cutoutUrl:"data:image/png;base64,BBBB"}};
  expect(previewProduct(fitted).url).toBe(fitted.mask?.cutoutUrl);
  expect(previewProduct(original)).toBe(original);
  const file = new File(["prepared"],"cutout.png",{type:"image/png"});
  const load=vi.fn(async ()=>file);
  expect(await generationProduct(original,load)).toEqual({groupId:"7",order:0,role:"主体正面"});
  expect(load).not.toHaveBeenCalled();
  expect(await generationProduct(fitted,load)).toEqual({file,maskSource:"manual",role:"主体正面"});
  await generationProduct(another,load);
  expect(load).toHaveBeenNthCalledWith(1,{id:fitted.mask?.cutoutUrl,url:fitted.mask?.cutoutUrl,name:"板面-cutout.png"});
  expect(load).toHaveBeenNthCalledWith(2,{id:another.mask?.cutoutUrl,url:another.mask?.cutoutUrl,name:"板面-cutout.png"});
  expect(fitted.url).toBe(original.url);
});

it("edits the sample from the original photo while keeping legacy masks aligned", () => {
  const sample:FrameProduct={id:"sample-sup-1001",name:"桨板正面",role:"主体正面",url:"/aplus-editor/product.webp"};
  const mask={source:"sam2" as const,points:[{x:.2,y:.5,label:1 as const}],cutoutUrl:"data:image/png;base64,AAAA"};
  const studio=maskEditingProduct(sample);
  expect(studio.url).toBe("/aplus-editor/sup-1001-studio.jpg");
  const legacy={...sample,mask};
  expect(hasLegacySampleMask(legacy)).toBe(true);
  expect(maskEditingProduct(legacy)).toBe(legacy);
  expect(maskEditingProduct(legacy,true)).toEqual(studio);
  const saved=maskForDraft(studio,mask);
  expect(maskEditingProduct({...sample,mask:saved})).toEqual({...studio,mask:saved});
  const sku={...sample,id:"uploaded",url:"/my-own-photo.jpg",mask};
  expect(maskEditingProduct(sku)).toBe(sku);
});
