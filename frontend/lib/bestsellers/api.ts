export type Draft = { template_ids: string[]; asset_id: string | null; brand: string; title: string; selling_points: string; notes: string; ratio: "banner" | "square" | "portrait"; branch_prompts?: Record<string, string> };
export type Quote = { id: string; project_id: string; revision: number; model: string; unit_cost: number; count: number; total_cost: number; expires_at: number };
export type Project = { id: string; revision: number; draft: Draft; updated_at: number; latest_job_id: string | null; pending_quote?: Quote | null };
export type Branch = { template_id: string; status: string; error: string | null; result_url: string | null; width?: number; height?: number };
export type Job = { id: string; project_id: string; quote_id?: string; status: string; model: string; total_cost: number; updated_at: number; confirmed_at?: number; branches: Branch[]; draft: Draft };
export type Asset = { id: string; url: string; width: number; height: number };
export type Provider = { configured: boolean; model: string; unit_cost: number; max_unit_cost: number };

const base = "/api/bestsellers";
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(base + path, { ...options, signal: AbortSignal.timeout(30000), cache: "no-store" });
  let body: unknown;
  try { body = await response.json(); } catch { throw new Error("服务暂时不可用，请稍后重试。输入内容已保留。"); }
  if (!response.ok) {
    const error = body as { error?: { message?: string } };
    throw new Error(error?.error?.message || "操作未完成，请重试。");
  }
  if (!body || typeof body !== "object") throw new Error("服务返回了无法识别的内容。");
  return body as T;
}
function json(method: string, body?: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}
export const samplesApi = {
  catalog: () => request<{ provider: Provider }>("/catalog"),
  projects: () => request<{ items: Project[] }>("/projects"),
  project: (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`),
  create: (draft: Draft) => request<Project>("/projects", json("POST", draft)),
  save: (p: Project, draft: Draft) => request<Project>(`/projects/${p.id}`, json("PUT", { revision: p.revision, draft })),
  canvas: (id: string) => request<{ canvas_project_id: string; url: string }>(`/projects/${id}/canvas`, json("POST")),
  quote: (id: string) => request<Quote>(`/projects/${id}/quote`, json("POST")),
  run: (id: string, quote: Quote) => request<Job>(`/projects/${id}/run`, json("POST", { quote_id: quote.id, confirmed: true })),
  job: (id: string) => request<Job>(`/jobs/${encodeURIComponent(id)}`),
  jobs: (id: string) => request<{ items: Job[] }>(`/projects/${id}/jobs`),
  text: (id: string, draft: Draft) => request<Job>(`/jobs/${id}/text`, json("POST", { brand: draft.brand, title: draft.title, selling_points: draft.selling_points })),
  upload: (file: File) => { const body = new FormData(); body.append("file", file); return request<Asset>("/assets", { method: "POST", body }); },
  assetUrl: (id: string) => `${base}/assets/${encodeURIComponent(id)}`,
  downloadUrl: (id: string) => `${base}/jobs/${encodeURIComponent(id)}/download`,
};

export function statusText(status: string): string {
  return ({ queued: "已排队", running: "生成中", completed: "已完成", partial: "部分完成", failed: "生成失败", interrupted: "任务已中断" } as Record<string, string>)[status] || "状态待确认";
}
