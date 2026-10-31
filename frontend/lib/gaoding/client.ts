// 搞定 AI 搜索框客户端：对接工作台后端 /api/gaoding/*（同源，数据互通）
export interface SearchCatalogItem {
  id: string;
  title: string;
  description: string;
  image: string;
  color: string;
  kind: string;
  route: string;
}

export interface SearchAssetGroup {
  id: string;
  number: string;
  name: string;
  image_count: number;
  images: { order: number; url: string }[];
}

export interface SearchHistoryItem {
  id: string;
  source: string;
  type: string;
  name: string;
  status: string;
}

export interface SearchCanvasAsset {
  id: string;
  name: string;
  type: string;
  url: string;
}

export interface SearchProduct {
  code: string;
  name: string;
  image: string;
  images?: { order: number; url: string }[];
  image_count?: number;
  group_id?: string;
}

export interface SearchResults {
  catalog: SearchCatalogItem[];
  asset_groups: SearchAssetGroup[];
  history: SearchHistoryItem[];
  canvas_assets: SearchCanvasAsset[];
  products: SearchProduct[];
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } } | null)?.error?.message ||
      "操作未完成，请重试";
    throw new Error(msg);
  }
  return data as T;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(new Error("无法读取文件"));
    r.readAsDataURL(file);
  });
}

export const gaodingApi = {
  search: (q: string) =>
    request<SearchResults>(`/api/gaoding/search?q=${encodeURIComponent(q)}`),
  productByCode: (code: string) =>
    request<{ product: SearchProduct | null }>(
      `/api/gaoding/products?code=${encodeURIComponent(code)}`,
    ).then((d) => d.product),
  productByImage: async (file: File) => {
    const base64 = await fileToBase64(file);
    return request<{ product: SearchProduct | null }>(
      "/api/gaoding/products/search-by-image",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, base64 }),
      },
    ).then((d) => d.product);
  },
  uploadImage: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<{ id: string; name: string; type: string; url: string }>(
      "/api/gaoding/upload-image",
      { method: "POST", body: fd },
    );
  },
};
