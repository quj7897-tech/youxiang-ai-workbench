import { normalizeError, type AppError } from "./errors";

export interface Job {
  id: string;
  status: string;
  original_filename: string;
  processor_mode: string;
  error: string | null;
  original_url: string | null;
  result_url: string | null;
  created_at: string | null;
}

export interface JobCreated {
  id: string;
  status: string;
  processor_mode: string;
}

export interface SetImage {
  order: number;
  type: string;
  name: string;
  status: string;
  error: string | null;
  result_url: string | null;
}

export interface SetJob {
  id: string;
  status: string;
  template_id: string;
  platform: string;
  product_name: string;
  selling_points: string[];
  original_filename: string;
  original_url: string | null;
  images: SetImage[];
  created_at: string | null;
}

export interface RemixJob {
  id: string;
  status: string;
  processor_mode: string;
  error: string | null;
  product_filename: string;
  reference_filename: string;
  reference_url: string | null;
  product_url: string | null;
  result_url: string | null;
  created_at: string | null;
}

export interface Template {
  id: string;
  name: string;
  platform: string;
  description: string;
}

export interface AplusImage {
  order: number;
  module_type: string;
  name: string;
  status: string;
  error: string | null;
  result_url: string | null;
}

export interface AplusJob {
  id: string;
  status: string;
  platform: string;
  ratio: string;
  brand: string;
  title: string;
  selling_points: string[];
  original_filename: string;
  original_url: string | null;
  images: AplusImage[];
  created_at: string | null;
}

export interface VideoJob {
  id: string;
  status: string;
  platform: string;
  scene: string;
  processor_mode: string;
  error: string | null;
  original_filename: string;
  original_url: string | null;
  result_url: string | null;
  created_at: string | null;
}

export interface VideoCreated {
  id: string;
  status: string;
  platform: string;
  scene: string;
  processor_mode: string;
  scenes: string[];
}

export interface HistoryResult {
  type: "image" | "video";
  url: string;
}

export interface HistoryItem {
  id: string;
  source: "workbench" | "canvas";
  type: string;
  status: string;
  name: string;
  created_at: string;
  results: HistoryResult[];
}

export interface CanvasAsset {
  id: string;
  name: string;
  type: string;
  url: string;
  width: number | null;
  height: number | null;
  duration: number | null;
}

export interface AssetGroupImage {
  order: number;
  filename: string;
  url: string;
}

export interface AssetGroup {
  id: string;
  number: string;
  name: string;
  created_at: string | null;
  image_count: number;
  images: AssetGroupImage[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // 只对查询类请求（GET）重试，避免 POST 重复提交任务
  const method = (init?.method ?? "GET").toUpperCase();
  const maxAttempts = method === "GET" ? 3 : 1;
  let lastError: AppError | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let res: Response;
      try {
        res = await fetch(path, init);
      } catch {
        throw {
          code: "NETWORK_ERROR",
          message: "网络连接失败",
          userMessage: "网络连接失败，请确认后端服务已启动",
          retryable: true,
        } satisfies AppError;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw normalizeError(data, res.status);
      }
      return data as T;
    } catch (e) {
      const err = e as AppError;
      lastError = err;
      const shouldRetry =
        attempt < maxAttempts - 1 &&
        (err.retryable === true || (typeof err.status === "number" && err.status >= 500));
      if (!shouldRetry) {
        throw e;
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

export const api = {
  createJob: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    // 注意：multipart 请求不能手动设置 Content-Type，交给浏览器带 boundary
    return request<JobCreated>("/api/jobs", { method: "POST", body: fd });
  },
  getJob: (id: string) => request<Job>(`/api/jobs/${id}`),
  createSetJob: (
    file: File,
    productName: string,
    sellingPoints: string,
    templateId: string,
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("template_id", templateId);
    fd.append("product_name", productName);
    fd.append("selling_points", sellingPoints);
    return request<SetJob>("/api/setjobs", { method: "POST", body: fd });
  },
  getSetJob: (id: string) => request<SetJob>(`/api/setjobs/${id}`),
  createRemix: (
    file: File,
    reference: File,
    opts?: { prompt?: string; brand?: string; title?: string; sellingPoints?: string },
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("reference", reference);
    if (opts?.prompt) fd.append("prompt", opts.prompt);
    if (opts?.brand) fd.append("brand", opts.brand);
    if (opts?.title) fd.append("title", opts.title);
    if (opts?.sellingPoints) fd.append("selling_points", opts.sellingPoints);
    return request<RemixJob>("/api/remix", { method: "POST", body: fd });
  },
  getRemix: (id: string) => request<RemixJob>(`/api/remix/${id}`),
  getTemplates: () => request<{ templates: Template[] }>("/api/templates"),
  createClarify: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<JobCreated>("/api/clarify", { method: "POST", body: fd });
  },
  getClarify: (id: string) => request<Job>(`/api/clarify/${id}`),
  createAplus: (
    file: File,
    opts: {
      platform: string;
      ratio: string;
      count: number;
      brand?: string;
      title?: string;
      sellingPoints?: string;
    },
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("platform", opts.platform);
    fd.append("ratio", opts.ratio);
    fd.append("count", String(opts.count));
    if (opts.brand) fd.append("brand", opts.brand);
    if (opts.title) fd.append("title", opts.title);
    if (opts.sellingPoints) fd.append("selling_points", opts.sellingPoints);
    return request<AplusJob>("/api/aplus", { method: "POST", body: fd });
  },
  getAplus: (id: string) => request<AplusJob>(`/api/aplus/${id}`),
  createVideo: (file: File, platform: string, scene: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("platform", platform);
    if (scene) fd.append("scene", scene);
    return request<VideoCreated>("/api/videos", { method: "POST", body: fd });
  },
  getVideo: (id: string) => request<VideoJob>(`/api/videos/${id}`),
  getVideoScenes: () => request<{ scenes: string[] }>("/api/videos/scenes"),
  getHistory: () => request<{ items: HistoryItem[] }>("/api/history"),
  getCanvasAssets: () => request<{ items: CanvasAsset[] }>("/api/canvas/assets"),
  importToCanvas: (url: string, name?: string) =>
    request<{ id: string; name: string; type: string; url: string }>(
      "/api/canvas/import",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, name: name || "工作台结果" }),
      },
    ),
  createAssetGroup: (number: string, name: string, files: File[]) => {
    const fd = new FormData();
    fd.append("number", number);
    fd.append("name", name);
    files.forEach((f) => fd.append("files", f));
    return request<AssetGroup>("/api/asset-groups", { method: "POST", body: fd });
  },
  listAssetGroups: (search?: string) =>
    request<{ items: AssetGroup[] }>(
      `/api/asset-groups${search ? `?search=${encodeURIComponent(search)}` : ""}`,
    ),
};
