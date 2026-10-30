"use client";

import { useCallback, useRef, useState } from "react";
import { api, type Job } from "@/lib/api";

const FINAL_STATUS = ["COMPLETED", "FAILED"];

export default function ClarifyPage() {
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const poll = useCallback(async (id: string) => {
    for (let i = 0; i < 300; i++) {
      const j = await api.getClarify(id);
      setJob(j);
      if (FINAL_STATUS.includes(j.status)) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("处理超时，请重试");
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setJob(null);
      setBusy(true);
      try {
        const created = await api.createClarify(file);
        setJob({ ...created, original_filename: file.name } as Job);
        await poll(created.id);
      } catch (e) {
        const msg =
          e && typeof e === "object" && "userMessage" in e
            ? String((e as { userMessage: string }).userMessage)
            : "处理失败，请重试";
        setError(msg);
      } finally {
        setBusy(false);
      }
    },
    [poll],
  );

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void handleFile(f);
  };

  const pick = () => inputRef.current?.click();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">图片变清晰</h1>
        <p className="mt-1 text-gray-500">
          上传模糊/低清产品图，一键高清修复 + 2x 放大 + 去噪（已接入真实模型）
        </p>
      </header>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={onInputChange}
      />

      <button
        onClick={pick}
        disabled={busy}
        className="rounded-2xl border-2 border-dashed border-gray-300 px-6 py-12 text-center text-gray-600 hover:border-blue-400 hover:text-blue-600 disabled:opacity-50"
      >
        {busy ? "处理中…" : "点击上传图片（jpg / png / webp，≤20MB）"}
      </button>

      {error && (
        <div className="rounded-xl bg-red-50 px-4 py-3 text-red-700">{error}</div>
      )}

      {job && (
        <div className="rounded-2xl border border-gray-200 p-6">
          <div className="mb-4 flex items-center justify-between text-sm">
            <span className="text-gray-600">文件名：{job.original_filename}</span>
            <StatusBadge job={job} />
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <PreviewCard label="原图" src={job.original_url ?? undefined} alt="原图" />
            <PreviewCard label="变清晰后" src={job.result_url ?? undefined} alt="变清晰结果" />
          </div>

          {job.status === "FAILED" && job.error && (
            <p className="mt-4 text-sm text-red-600">失败原因：{job.error}</p>
          )}

          {job.status === "COMPLETED" && job.result_url && (
            <a
              href={job.result_url}
              download
              className="mt-6 inline-block rounded-full bg-blue-600 px-6 py-2 text-white hover:bg-blue-700"
            >
              下载高清图
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ job }: { job: Job }) {
  const map: Record<string, { text: string; cls: string }> = {
    PENDING: { text: "排队中", cls: "bg-gray-100 text-gray-600" },
    PROCESSING: { text: "处理中", cls: "bg-blue-100 text-blue-700" },
    COMPLETED: { text: "已完成", cls: "bg-green-100 text-green-700" },
    FAILED: { text: "失败", cls: "bg-red-100 text-red-700" },
  };
  const s = map[job.status] ?? { text: job.status, cls: "bg-gray-100 text-gray-600" };
  return (
    <span className={`rounded-full px-3 py-1 text-xs ${s.cls}`}>
      {s.text}
      {job.status === "COMPLETED"
        ? ` · ${job.processor_mode === "real" ? "真实模型" : "演示"}`
        : ""}
    </span>
  );
}

function PreviewCard({ label, src, alt }: { label: string; src?: string; alt: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-gray-50">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-sm text-gray-400">处理中…</span>
        )}
      </div>
    </div>
  );
}
