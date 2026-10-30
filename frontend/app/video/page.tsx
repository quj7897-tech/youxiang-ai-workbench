"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type VideoJob } from "@/lib/api";

const FINAL_STATUS = ["COMPLETED", "FAILED"];

const PLATFORMS = [
  { id: "amazon", name: "亚马逊" },
  { id: "taobao", name: "淘宝/天猫" },
  { id: "aliexpress", name: "速卖通" },
  { id: "walmart", name: "沃尔玛" },
];

export default function VideoPage() {
  const [platform, setPlatform] = useState("amazon");
  const [scenes, setScenes] = useState<string[]>([]);
  const [scene, setScene] = useState("");
  const [job, setJob] = useState<VideoJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .getVideoScenes()
      .then((d) => setScenes(d.scenes ?? []))
      .catch(() => {});
  }, []);

  const poll = useCallback(async (id: string) => {
    for (let i = 0; i < 660; i++) {
      const j = await api.getVideo(id);
      setJob(j);
      if (FINAL_STATUS.includes(j.status)) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("生成超时，请重试");
  }, []);

  const submit = useCallback(async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) {
      setError("请先选择产品图");
      return;
    }
    setError(null);
    setJob(null);
    setBusy(true);
    try {
      const created = await api.createVideo(f, platform, scene);
      setJob({ ...created, original_filename: f.name } as unknown as VideoJob);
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
  }, [platform, scene, poll]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileName(e.target.files?.[0]?.name ?? null);
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">爆款视频</h1>
        <p className="mt-1 text-gray-500">
          上传产品图，按平台风格 + 场景生成爆款短视频（图生视频，竖屏 9:16）
        </p>
      </header>

      <div className="rounded-2xl border border-gray-200 p-6">
        <div className="mb-2 text-sm text-gray-700">平台风格</div>
        <div className="mb-4 flex flex-wrap gap-2">
          {PLATFORMS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPlatform(p.id)}
              className={`rounded-full border px-4 py-1.5 text-sm ${
                platform === p.id
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-gray-300 text-gray-600 hover:border-blue-300"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="mb-2 text-sm text-gray-700">场景（可选）</div>
        <div className="mb-4 flex flex-wrap gap-2">
          {scenes.map((s) => (
            <button
              key={s}
              onClick={() => setScene(s)}
              className={`rounded-full border px-4 py-1.5 text-sm ${
                scene === s
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-gray-300 text-gray-600 hover:border-blue-300"
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={onFileChange}
        />
        <button
          onClick={() => fileRef.current?.click()}
          className="mt-4 w-full rounded-2xl border-2 border-dashed border-gray-300 px-6 py-8 text-center text-gray-600 hover:border-blue-400 hover:text-blue-600"
        >
          {fileName ? `已选：${fileName}` : "点击选择产品图（jpg / png / webp，≤20MB）"}
        </button>

        <button
          onClick={submit}
          disabled={busy}
          className="mt-4 w-full rounded-full bg-blue-600 py-2.5 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "生成中…（视频约需几分钟）" : "开始生成视频"}
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-red-700">{error}</div>}

      {job && (
        <div className="rounded-2xl border border-gray-200 p-6">
          <div className="mb-4 flex items-center justify-between text-sm">
            <span className="text-gray-600">
              文件名：{job.original_filename}
              {job.scene ? ` · 场景：${job.scene}` : ""}
            </span>
            <StatusBadge job={job} />
          </div>

          {job.status === "COMPLETED" && job.result_url ? (
            job.result_url.endsWith(".mp4") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <video src={job.result_url} controls className="w-full rounded-xl bg-black" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={job.result_url} alt="结果占位图" className="max-h-96 w-full object-contain" />
            )
          ) : job.status === "FAILED" ? (
            <p className="text-sm text-red-600">
              失败原因：{job.error || "生成失败"}
            </p>
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-xl bg-gray-50 text-sm text-gray-400">
              生成中…（视频耗时较长，请耐心等待）
            </div>
          )}

          {job.status === "COMPLETED" && job.result_url && (
            <a
              href={job.result_url}
              download
              className="mt-6 inline-block rounded-full bg-blue-600 px-6 py-2 text-white hover:bg-blue-700"
            >
              下载视频
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ job }: { job: VideoJob }) {
  const map: Record<string, { text: string; cls: string }> = {
    PENDING: { text: "排队中", cls: "bg-gray-100 text-gray-600" },
    GENERATING: { text: "生成中", cls: "bg-blue-100 text-blue-700" },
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
