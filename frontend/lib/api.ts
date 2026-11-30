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
  render_mode?: "canvas" | "mock" | "model" | null;
  group_id?: string | null;
  frame_index?: number | null;
}

export type AplusModuleType = "hero" | "detail" | "accessory" | "kit" | "scene" | "spec" | "use";
export interface AplusModulePlanItem {
  type: AplusModuleType;
  title?: string;
  styleTemplateId?: string | null;
  groupId?: string;
  frameIndex?: number;
  brief?: string;
  templateNote?: string;
  composition?: string;
  ratio?: string;
  layoutGuide?: File;
  fontOverlay?: File;
  products?: { file?: File; groupId?: string; order?: number; role?: string; maskSource?:"sam2"|"manual" }[];
  references?: { file: File; purposes?: string[]; note?: string;
    region?: { x: number; y: number; width: number; height: number } | null }[];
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

interface ModuleSources {
  skuNumber?: string;
  styleTemplateId?: string | null;
}

function moduleFormData(file: File | null, sources: ModuleSources): FormData {
  const form = new FormData();
  if (file) form.append("file", file);
  if (sources.skuNumber) form.append("sku_number", sources.skuNumber);
  if (sources.styleTemplateId) form.append("style_template_id", sources.styleTemplateId);
  return form;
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
    file: File | null,
    productName: string,
    sellingPoints: string,
    templateId: string,
    sources: ModuleSources = {},
  ) => {
    const fd = moduleFormData(file, sources);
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
    file: File | null,
    opts: ModuleSources & {
      platform: string;
      ratio: string;
      count?: number;
      modulePlan?: AplusModulePlanItem[];
      previewFiles?: (File | null)[];
      referenceFiles?: (File | null)[];
      brand?: string;
      title?: string;
      sellingPoints?: string;
    },
  ) => {
    const fd = moduleFormData(file, opts);
    fd.append("platform", opts.platform);
    fd.append("ratio", opts.ratio);
    if (opts.count !== undefined) fd.append("count", String(opts.count));
    if (opts.modulePlan) {
      let previewCount = 0;
      // The same uploaded view may be used by several frames in one set.
      const productIndices = new Map<File, number>();
      const referenceIndices = new Map<File, number>();
      const guideIndices = new Map<File, number>();
      const overlayIndices = new Map<File, number>();
      const attachment = (name: string, file: File, indices: Map<File, number>) => {
        const existing = indices.get(file);
        if (existing !== undefined) return existing;
        const position = indices.size;
        fd.append(name, file);
        indices.set(file, position);
        return position;
      };
      const plan = opts.modulePlan.map((item, index) => {
        const preview = opts.previewFiles?.[index];
        const { products, references, layoutGuide, fontOverlay, ...settings } = item;
        const legacyReference = opts.referenceFiles?.[index];
        if (preview) fd.append("preview_files", preview);
        return {
          ...settings,
          layoutGuideIndex: layoutGuide ? attachment("layout_guide_files", layoutGuide, guideIndices) : undefined,
          fontOverlayIndex: fontOverlay ? attachment("font_overlay_files", fontOverlay, overlayIndices) : undefined,
          products: products?.map(({file, ...view}) => ({
            ...view, fileIndex: file ? attachment("product_files", file, productIndices) : undefined,
          })),
          references: references?.map(({file, ...use}) => ({
            ...use, fileIndex: attachment("reference_files", file, referenceIndices),
          })),
          previewIndex: preview ? previewCount++ : undefined,
          referenceIndex: !references?.length && legacyReference
            ? attachment("reference_files", legacyReference, referenceIndices) : undefined,
        };
      });
      fd.append("module_plan", JSON.stringify(plan));
    }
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
