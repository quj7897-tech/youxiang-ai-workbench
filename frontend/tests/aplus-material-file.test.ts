import { afterEach, expect, it, vi } from "vitest";
import { materialFile } from "../app/aplus/material-files";

afterEach(() => vi.unstubAllGlobals());

it("submits a sample product with its fetched image extension", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Blob(["sample"], {type:"image/webp"}))));
  const product = await materialFile({name:"SUP-1001 桨板正面",url:"/aplus-editor/product.webp"});
  expect(product.name).toBe("SUP-1001 桨板正面.webp");
  expect(product.type).toBe("image/webp");
});

it("retains existing image file names", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Blob(["sample"], {type:"image/png"}))));
  const image = await materialFile({name:"图一.png",url:"data:image/png;base64,AA=="});
  expect(image.name).toBe("图一.png");
});
