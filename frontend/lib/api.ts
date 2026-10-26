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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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
};
