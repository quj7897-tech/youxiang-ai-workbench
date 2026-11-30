"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type SetJob, type Template } from "@/lib/api";

import ModuleProductSources, { type ProductSources } from "@/components/ModuleProductSources";
import StyleTemplatePicker from "@/components/bestsellers/StyleTemplatePicker";

const FINAL_STATUS = ["COMPLETED", "FAILED"];

export default function SetsPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("amazon-sup-main-set");
  const [job, setJob] = useState<SetJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [productName, setProductName] = useState("");
  const [sellingPoints, setSellingPoints] = useState("");
  const [sources, setSources] = useState<ProductSources>({ file: null, sku: null });
  const [skuPending, setSkuPending] = useState(false);
  const [styleTemplateId, setStyleTemplateId] = useState<string | null>(null);

  useEffect(() => {
    api
      .getTemplates()
      .then((d) => {
        setTemplates(d.templates);
        if (d.templates.length && !d.templates.some((t) => t.id === templateId)) {
          setTemplateId(d.templates[0].id);
        }
      })
      .catch(() => {});
  }, [templateId]);

  const current = templates.find((t) => t.id === templateId);

  const poll = useCallback(async (id: string) => {
    for (let i = 0; i < 600; i++) {
      const j = await api.getSetJob(id);
      setJob(j);
      if (FINAL_STATUS.includes(j.status)) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("生成超时，请重试");
  }, []);

  const submit = useCallback(async () => {
    if (busy || skuPending) return;
    if (!sources.file && !sources.sku) {
      setError("请输入有效的 SKU 编号，或上传本地产品图");
      return;
    }
    setError(null);
    setJob(null);
    setBusy(true);
    try {
      const created = await api.createSetJob(sources.file, productName, sellingPoints, templateId, {
        skuNumber: sources.sku?.number,
        styleTemplateId,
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
  }, [busy, skuPending, sources, productName, sellingPoints, templateId, styleTemplateId, poll]);

  const doneCount = job?.images.filter((i) => i.status === "COMPLETED").length ?? 0;
  const total = job?.images.length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">主图套图</h1>
        <p className="mt-1 text-gray-500">选择商品素材和风格，按平台模板生成整套主图</p>
      </header>

      <div className="rounded-2xl border border-gray-200 p-6">
        <ModuleProductSources value={sources} onChange={setSources} disabled={busy}
          onPendingChange={setSkuPending} />
        <div className="mb-2 text-sm text-gray-700">选择平台模板</div>
        <div className="mb-4 flex flex-wrap gap-2">
          {templates.map((t) => (
            <button
              key={t.id}
              onClick={() => setTemplateId(t.id)}
              className={`rounded-full border px-4 py-1.5 text-sm ${
                t.id === templateId
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-gray-300 text-gray-600 hover:border-blue-300"
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>
        {current && (
          <div className="mb-4 text-sm text-gray-500">{current.description}</div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">产品名</span>
            <input
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="例如：站立式桨板 SUP"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">卖点（逗号分隔，会叠加到卖点图上）</span>
            <input
              value={sellingPoints}
              onChange={(e) => setSellingPoints(e.target.value)}
              placeholder="例如：便携,稳定"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
        </div>

        <StyleTemplatePicker module="sets" value={styleTemplateId}
          onChange={setStyleTemplateId} disabled={busy} />

        <button
          onClick={submit}
          disabled={busy || skuPending}
          className="mt-4 w-full rounded-full bg-blue-600 py-2.5 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? `生成中 ${doneCount}/${total}…` : "开始生成套图"}
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-red-700">{error}</div>}

      {job && (
        <div className="rounded-2xl border border-gray-200 p-6">
          <div className="mb-4 text-sm text-gray-600">
            进度：{doneCount}/{total} 张
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {job.images.map((img) => (
              <div key={img.order} className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{img.name}</span>
                  <ImageStatus status={img.status} />
                </div>
                <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-gray-50">
                  {img.result_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img.result_url}
                      alt={img.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-gray-400">生成中…</span>
                  )}
                </div>
                {img.result_url && (
                  <a
                    href={img.result_url}
                    download
                    className="text-center text-xs text-blue-600 hover:underline"
                  >
                    下载
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ImageStatus({ status }: { status: string }) {
  const map: Record<string, { text: string; cls: string }> = {
    PENDING: { text: "排队", cls: "text-gray-400" },
    GENERATING: { text: "生成中", cls: "text-blue-600" },
    COMPLETED: { text: "完成", cls: "text-green-600" },
    FAILED: { text: "失败", cls: "text-red-600" },
  };
  const s = map[status] ?? { text: status, cls: "text-gray-400" };
  return <span className={s.cls}>{s.text}</span>;
}
