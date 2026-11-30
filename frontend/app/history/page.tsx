"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type HistoryItem } from "@/lib/api";

const STATUS_LABEL: Record<string, string> = {
  COMPLETED: "完成",
  FAILED: "失败",
  PENDING: "处理中",
  PROCESSING: "处理中",
  succeeded: "完成",
  failed: "失败",
  queued: "排队中",
  running: "处理中",
  interrupted: "已中断",
  submission_unknown: "待核对",
};

const STATUS_COLOR: Record<string, string> = {
  COMPLETED: "text-green-600",
  succeeded: "text-green-600",
  FAILED: "text-red-600",
  failed: "text-red-600",
  PENDING: "text-blue-600",
  PROCESSING: "text-blue-600",
  queued: "text-gray-500",
  running: "text-blue-600",
  interrupted: "text-amber-600",
  submission_unknown: "text-amber-600",
};

export default function HistoryPage() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { items } = await api.getHistory();
      setItems(items);
      setError(null);
    } catch (e) {
      const msg =
        e && typeof e === "object" && "userMessage" in e
          ? String((e as { userMessage: string }).userMessage)
          : "加载失败，请重试";
      setError(msg);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openItem = (it: HistoryItem) => {
    if (it.results.length > 0) {
      setSelected(it);
      setImportMsg(null);
    }
  };

  const closeModal = () => {
    setSelected(null);
    setImportMsg(null);
  };

  const importToCanvas = useCallback(async () => {
    if (!selected || selected.source !== "workbench" || selected.results.length === 0) return;
    setImporting(true);
    setImportMsg(null);
    let ok = 0;
    try {
      for (const r of selected.results) {
        await api.importToCanvas(r.url, `${selected.type}-${selected.name || "结果"}`);
        ok += 1;
      }
      setImportMsg(`已加入画布素材库（${ok} 个）`);
    } catch (e) {
      const msg =
        e && typeof e === "object" && "userMessage" in e
          ? String((e as { userMessage: string }).userMessage)
          : "导入失败";
      setImportMsg(msg);
    } finally {
      setImporting(false);
    }
  }, [selected]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">生成历史</h1>
          <p className="mt-1 text-gray-500">
            工作台与 Agent 画布的统一生成记录（点击有结果的记录查看生图结果）
          </p>
        </div>
        <button
          onClick={load}
          className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:border-blue-400"
        >
          刷新
        </button>
      </header>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {items === null ? (
        <p className="text-sm text-gray-500">加载中…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-500">暂无生成记录。</p>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((it) => {
            const hasResult = it.results.length > 0;
            return (
              <button
                key={`${it.source}-${it.id}`}
                onClick={() => openItem(it)}
                disabled={!hasResult}
                className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-left ${
                  hasResult
                    ? "border-gray-200 hover:border-blue-400 hover:bg-blue-50/40"
                    : "border-gray-100 opacity-60"
                }`}
              >
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    it.source === "canvas"
                      ? "bg-purple-50 text-purple-700"
                      : "bg-blue-50 text-blue-700"
                  }`}
                >
                  {it.source === "canvas" ? "画布" : "工作台"}
                </span>
                <span className="text-sm font-medium text-gray-900">{it.type}</span>
                {it.name && (
                  <span className="max-w-[240px] truncate text-sm text-gray-500">
                    {it.name}
                  </span>
                )}
                <span
                  className={`text-sm ${STATUS_COLOR[it.status] ?? "text-gray-600"}`}
                >
                  {STATUS_LABEL[it.status] ?? it.status}
                </span>
                <span className="ml-auto text-sm text-gray-400">
                  {new Date(it.created_at).toLocaleString("zh-CN")}
                </span>
                {hasResult && (
                  <span className="text-sm text-blue-600">查看结果 →</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
          onClick={closeModal}
        >
          <div
            className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">{selected.type}</div>
                <div className="mt-1 text-sm text-gray-500">
                  {selected.name} ·{" "}
                  {new Date(selected.created_at).toLocaleString("zh-CN")}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {selected.source === "workbench" && (
                  <button
                    onClick={importToCanvas}
                    disabled={importing}
                    className="rounded-lg border border-blue-300 px-3 py-1.5 text-sm text-blue-600 hover:bg-blue-50 disabled:opacity-50"
                  >
                    {importing ? "导入中…" : "加入画布"}
                  </button>
                )}
                <button
                  onClick={closeModal}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:border-blue-400"
                >
                  关闭 ✕
                </button>
              </div>
            </div>
            {importMsg && (
              <p className="mb-3 text-sm text-green-600">{importMsg}</p>
            )}
            <div
              className={`grid gap-4 ${
                selected.results.length === 1
                  ? "grid-cols-1"
                  : "grid-cols-1 sm:grid-cols-2"
              }`}
            >
              {selected.results.map((r, i) => (
                <div key={i} className="overflow-hidden rounded-lg border border-gray-200">
                  {r.type === "video" ? (
                    <video src={r.url} controls className="w-full" />
                  ) : (
                    <img src={r.url} alt={`${selected.type} 结果 ${i + 1}`} className="w-full" />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
