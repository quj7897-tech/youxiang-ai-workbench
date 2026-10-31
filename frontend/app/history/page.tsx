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

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">生成历史</h1>
          <p className="mt-1 text-gray-500">
            工作台与 Oioi 画布的统一生成记录（生成历史互通）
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
          {items.map((it) => (
            <div
              key={`${it.source}-${it.id}`}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 px-4 py-3"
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
