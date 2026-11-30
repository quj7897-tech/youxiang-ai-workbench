import { expect, it } from "vitest";
import { applySharedProductChange, flattenFrames, freshFrame, groupFrames, restoreDraft, sharedFrameProducts, skuFrameProducts } from "@/app/aplus/draft";

it("migrates a single-frame draft while keeping its original reference, template and image blob", () => {
  const render = new Blob(["sample PNG"], { type: "image/png" });
  const reference = { name: "detail.jpg", url: "data:image/jpeg;base64,YQ==" };
  const edits = { mode: "product" as const, state: { size: 44 }, thumbnail: "thumb", render };
  const draft = restoreDraft({
    order: ["detail"], frames: { detail: { title: "脚垫边缘", templateId: "template-4", reference, edits } },
  });
  const [frame] = groupFrames(draft, "detail");
  expect(frame).toMatchObject({ id: "detail", title: "脚垫边缘", templateId: "template-4", reference, edits,
    references:[{...reference,id:"detail-reference",note:"",purposes:[]}],products:null,composition:"product" });
  expect(frame.edits?.render).toBe(render);
});

it("moves old image and template instructions into the editable brief exactly once",()=>{
  const original=freshFrame("detail");
  const ref={id:"ref-A",name:"action.png",url:"data:image/png;base64,YQ==",purposes:["人物动作"],note:"只参考左手姿势",
    region:{x:.2,y:.1,width:.5,height:.7}};
  const shared={id:"set",name:"主体",url:"/product.png",role:"主体正面"};
  const draft=restoreDraft({sharedUploads:[shared],frames:{detail:[{...original,references:[ref],products:[],brief:"右边留白",
    composition:"scene-details",templateNote:"参考字体",ratio:"16:9"}]}});
  expect(sharedFrameProducts(draft,null)).toEqual([shared]);
  const frame=groupFrames(draft,"detail")[0];
  expect(frame).toMatchObject({products:[],references:[{...ref,purposes:[],note:"",region:null}],
    composition:"scene-details",templateNote:"",ratio:"16:9"});
  expect(frame.brief).toBe("右边留白\n参考图1（action.png） · 人物动作，只参考左手姿势，参考区域在图内横向 20%–70%、纵向 10%–80%\n模板参考 · 参考字体");
  expect(groupFrames(restoreDraft(draft),"detail")[0].brief).toBe(frame.brief);
});

it("keeps an accurate source key for merged historical SKU groups with overlapping image orders",()=>{
  const first="/api/asset-groups/a/images/1", second="/api/asset-groups/b/images/1";
  const group={id:"a",number:"SUP-1001",name:"板",created_at:null,image_count:2,
    images:[{filename:"deck.png",url:first,order:1},{filename:"handle.png",url:second,order:1}]};
  expect(skuFrameProducts(group).map(p=>[p.groupId,p.order,p.role])).toEqual([["a",1,"主体正面"],["b",1,"其他视角"]]);
});

it("keeps scene positions when adding a shared detail and invalidates only frames using the changed set",()=>{
  const sharedSku={id:"sku",number:"SUP-1001",name:"桨板",created_at:null,image_count:1,
    images:[{filename:"deck.png",url:"/api/asset-groups/sku/images/0",order:0}]};
  const edit={mode:"scene" as const,state:{footLeft:[.2,.3],title:"保持这个标题"},thumbnail:"data:image/jpeg;base64,a",
    render:new Blob(["image"],{type:"image/png"})};
  const inheritance={...freshFrame("scene"),edits:edit};
  const ownProduct={id:"own",name:"local.png",url:"/local.png",role:"主体正面"};
  const custom={...freshFrame("detail"),products:[ownProduct],edits:edit};
  const draft=restoreDraft({sku:sharedSku,frames:{scene:[inheritance],detail:[custom]}});
  const supplemented=applySharedProductChange(draft,{sharedUploads:[{...ownProduct,role:"把手细节"}]});
  expect(sharedFrameProducts(supplemented,null)[0].skuNumber).toBe("SUP-1001");
  expect(groupFrames(supplemented,"scene")[0].edits).toEqual({mode:"scene",state:edit.state,thumbnail:""});
  expect(groupFrames(supplemented,"detail")[0]).toBe(groupFrames(draft,"detail")[0]);
  const same=applySharedProductChange(draft,{sku:sharedSku});
  expect(groupFrames(same,"scene")[0].edits).toBe(edit);
  const replaced=applySharedProductChange(draft,{sku:null,sharedUploads:[ownProduct]});
  expect(groupFrames(replaced,"scene")[0].edits).toBeNull();
  expect(groupFrames(replaced,"detail")[0].edits).toBe(edit);
});

it("restores carousel identities and flattens by category selection order then by frame order", () => {
  const draft = restoreDraft({
    order: ["detail", "hero"],
    frames: {
      detail: [freshFrame("detail", "edges", "边缘"), freshFrame("detail", "texture", "纹理")],
      hero: [freshFrame("hero")],
      spec: [freshFrame("spec")],
    },
  });
  expect(flattenFrames(draft).map(({ type, frame, index }) => [type, frame.id, index])).toEqual([
    ["detail", "edges", 0], ["detail", "texture", 1], ["hero", "hero", 0],
  ]);
  expect(groupFrames(draft, "scene")[0].id).toBe("scene");
});

it("preserves the original 8:5 dimensions of a verified first-version scene",()=>{
  const edits={mode:"scene" as const,state:{title:"实拍"},thumbnail:"",render:new Blob(["PNG"])};
  const older=restoreDraft({ratio:"1:1",frames:{hero:{id:"old",edits}}});
  expect(groupFrames(older,"hero")[0].ratio).toBe("8:5");
  const current=restoreDraft({ratio:"1:1",frames:{hero:{...freshFrame("hero"),edits,ratio:null}}});
  expect(groupFrames(current,"hero")[0].ratio).toBeNull();
});

it("keeps the approved product mask and original SKU photograph separately for each frame",()=>{
  const product={id:"sku-one-0",name:"板面.jpg",url:"/api/asset-groups/one/images/0",
    role:"主体正面",skuNumber:"SUP",groupId:"one",order:0};
  const mask={source:"sam2" as const,cutoutUrl:"data:image/png;base64,bWFzaw==",points:[{x:.52,y:.47,label:1 as const}]};
  const masked={...product,mask};
  const draft=restoreDraft({order:["detail","use"],sharedUploads:[product],
    frames:{detail:[{...freshFrame("detail"),products:[masked]}],use:[freshFrame("use")]}});
  expect(groupFrames(draft,"detail")[0].products?.[0]).toEqual(masked);
  expect(sharedFrameProducts(draft,null)).toEqual([product]);
  expect(groupFrames(draft,"use")[0].products).toBeNull();
});
