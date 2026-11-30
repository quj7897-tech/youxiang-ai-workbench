import { afterEach, expect, it, vi } from "vitest";
import type { AssetGroup } from "@/lib/api";
import { findSkuAssets } from "@/lib/skuAssets";

afterEach(() => vi.unstubAllGlobals());

function group(number: string, id: string, day: string, imageOrders: number[]): AssetGroup {
  return {
    id, number, name: number, created_at: day, image_count: imageOrders.length,
    images: imageOrders.map((order) => ({ order, filename: `${order}.png`, url: `/${id}/${order}` })),
  };
}

it("returns only the exact SKU and includes distinct images from older duplicate groups", async () => {
  const items = [
    group("A_1", "second", "2026-10-03", [0, 1]),
    group("A_12", "unrelated", "2026-10-01", [0]),
    group("A_1", "first", "2026-10-01", [0, 0, 1]),
  ];
  const fetcher = vi.fn(async () => Response.json({ items }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const assets = await findSkuAssets(" A_1 ", signal);
  expect(assets?.image_count).toBe(4);
  expect(assets?.images.map(i => i.url)).toEqual(["/first/0", "/first/1", "/second/0", "/second/1"]);
  expect(fetcher).toHaveBeenCalledWith("/api/asset-groups?number=A_1&search=A_1", { signal, cache: "no-store" });
  expect(await findSkuAssets("A", signal)).toBeNull();
});
