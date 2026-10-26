"use client";

import { useCallback, useRef, useState } from "react";
import { api, type RemixJob } from "@/lib/api";

const FINAL_STATUS = ["COMPLETED", "FAILED"];

export default function RemixPage() {
  const [job, setJob] = useState<RemixJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [productName, setProductName] = useState<string | null>(null);
  const [refName, setRefName] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [brand, setBrand] = useState("");
  const [title, setTitle] = useState("");
  const [sellingPoints, setSellingPoints] = useState("");
  const productRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  const poll = useCallback(async (id: string) => {
    for (let i = 0; i < 180; i++) {
      const j = await api.getRemix(id);
      setJob(j);
      if (FINAL_STATUS.includes(j.status)) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("生成超时，请重试");
  }, []);

  const submit = useCallback(async () => {
    const product = productRef.current?.files?.[0];
    const ref = refInputRef.current?.files?.[0];
    if (!product || !ref) {
      setError("请同时选择「产品图」和「参考图」");
      return;
    }
    setError(null);
    setJob(null);
    setBusy(true);
    try {
      const created = await api.createRemix(product, ref, {
        prompt: prompt || undefined,
        brand: brand || undefined,
        title: title || undefined,
        sellingPoints: sellingPoints || undefined,
      });
      setJob(created);
      await poll(created.id);
    } catch (e) {
      const msg =
        e && typeof e === "object" && "userMessage" in e
          ? String((e as { userMessage: string }).userMessage)
          : "生成失败，请重试";
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [prompt, brand, title, sellingPoints, poll]);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">爆款主图复刻</h1>
        <p className="mt-1 text-gray-500">
          上传热卖主图做版式参考 + 你的产品图，填入产品信息，生成同风格新主图（信息替换 + 风格随产品）
        </p>
      </header>

      <div className="rounded-2xl border border-gray-200 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <span className="text-sm text-gray-700">参考图（热卖主图，复刻其版式）</span>
            <input
              ref={refInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => setRefName(e.target.files?.[0]?.name ?? null)}
            />
            <button
              onClick={() => refInputRef.current?.click()}
              className="mt-2 w-full rounded-xl border-2 border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600 hover:border-blue-400"
            >
              {refName ? `已选：${refName}` : "点击选择参考图"}
            </button>
          </div>
          <div>
            <span className="text-sm text-gray-700">产品图（替换成你的产品）</span>
            <input
              ref={productRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => setProductName(e.target.files?.[0]?.name ?? null)}
            />
            <button
              onClick={() => productRef.current?.click()}
              className="mt-2 w-full rounded-xl border-2 border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-600 hover:border-blue-400"
            >
              {productName ? `已选：${productName}` : "点击选择产品图"}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">品牌名</span>
            <input
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="例如：SUPGO"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">标题</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：全能站立式桨板"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">卖点（逗号分隔，替换图中信息）</span>
            <input
              value={sellingPoints}
              onChange={(e) => setSellingPoints(e.target.value)}
              placeholder="例如：便携,稳定,亲子"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
        </div>

        <label className="mt-4 flex flex-col gap-1 text-sm">
          <span className="text-gray-700">补充描述（可选）</span>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="例如：夏日清凉风、暖色调"
            className="rounded-xl border border-gray-300 px-3 py-2"
          />
        </label>

        <button
          onClick={submit}
          disabled={busy}
          className="mt-4 w-full rounded-full bg-blue-600 py-2.5 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "生成中…" : "开始复刻"}
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-red-700">{error}</div>}

      {job && (
        <div className="rounded-2xl border border-gray-200 p-6">
          <div className="mb-4 text-sm text-gray-600">
            状态：
            <span className={job.status === "COMPLETED" ? "text-green-600" : job.status === "FAILED" ? "text-red-600" : "text-blue-600"}>
              {job.status === "COMPLETED" ? "已完成" : job.status === "FAILED" ? "失败" : "生成中"}
            </span>
            {job.status === "FAILED" && job.error ? `（${job.error}）` : ""}
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            <Pic label="参考图" src={job.reference_url ?? undefined} />
            <Pic label="产品图" src={job.product_url ?? undefined} />
            <Pic label="复刻结果" src={job.result_url ?? undefined} />
          </div>

          {job.status === "COMPLETED" && job.result_url && (
            <a
              href={job.result_url}
              download
              className="mt-6 inline-block rounded-full bg-blue-600 px-6 py-2 text-white hover:bg-blue-700"
            >
              下载复刻主图
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function Pic({ label, src }: { label: string; src?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-gray-50">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-xs text-gray-400">生成中…</span>
        )}
      </div>
    </div>
  );
}
