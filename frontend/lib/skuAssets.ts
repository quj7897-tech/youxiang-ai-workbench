import type { AssetGroup } from "./api";
import { normalizeError } from "./errors";

export async function findSkuAssets(number: string, signal: AbortSignal): Promise<AssetGroup | null> {
  const sku = number.trim();
  if (!sku) return null;
  // search also narrows the response if an older asset-library service is still running.
  const query = new URLSearchParams({ number: sku, search: sku });
  const response = await fetch(`/api/asset-groups?${query}`, { signal, cache: "no-store" });
  if (!response.ok) {
    throw normalizeError(await response.json().catch(() => null), response.status);
  }
  const { items }: { items: AssetGroup[] } = await response.json();
  const matches = items.filter((group) => group.number === sku).sort((a, b) =>
    (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id)
  );
  if (!matches.length) return null;

  // Older uploads can include more than one group for the same SKU. Orders are local to each group.
  const seen = new Set<string>();
  const images = matches.flatMap((group) => group.images.filter((image) => {
    if (seen.has(image.url)) return false;
    seen.add(image.url);
    return true;
  }));
  return { ...matches[0], images, image_count: images.length };
}
