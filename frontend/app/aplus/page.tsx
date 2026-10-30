"use client";

import { useCallback, useRef, useState } from "react";
import { api, type AplusJob } from "@/lib/api";

const FINAL_STATUS = ["COMPLETED", "FAILED"];

const PLATFORMS = [
  { id: "amazon", name: "亚马逊" },
  { id: "taobao", name: "淘宝/天猫" },
  { id: "aliexpress", name: "速卖通" },
  { id: "walmart", name: "沃尔玛" },
];

const RATIOS = ["1:1", "3:4", "4:3", "16:9"];

export default function AplusPage() {
  const [platform, setPlatform] = useState("amazon");
  const [ratio, setRatio] = useState("1:1");
  const [count, setCount] = useState(4);
  const [brand, setBrand] = useState("");
  const [title, setTitle] = useState("");
  const [sellingPoints, setSellingPoints] = useState("");
  const [job, setJob] = useState<AplusJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const poll = useCallback(async (id: string) => {
    for (let i = 0; i < 900; i++) {
      const j = await api.getAplus(id);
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
      const created = await api.createAplus(f, {
        platform,
        ratio,
        count,
        brand: brand || undefined,
        title: title || undefined,
        sellingPoints: sellingPoints || undefined,
      });
      setJob({ ...created, original_filename: f.name } as AplusJob);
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
  }, [platform, ratio, count, brand, title, sellingPoints, poll]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileName(e.target.files?.[0]?.name ?? null);
  };

  const doneCount = job?.images.filter((i) => i.status === "COMPLETED").length ?? 0;
  const total = job?.images.length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">A+ 详情页</h1>
        <p className="mt-1 text-gray-500">
          上传产品图，按平台风格生成 A+ 详情页图文模块（顶部 banner + 卖点模块，自选比例与张数）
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

        <div className="mb-2 text-sm text-gray-700">尺寸比例</div>
        <div className="mb-4 flex flex-wrap gap-2">
          {RATIOS.map((r) => (
            <button
              key={r}
              onClick={() => setRatio(r)}
              className={`rounded-full border px-4 py-1.5 text-sm ${
                ratio === r
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-gray-300 text-gray-600 hover:border-blue-300"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="mb-2 text-sm text-gray-700">生成张数（1-8，含顶部 banner）</div>
        <div className="mb-4 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <button
              key={n}
              onClick={() => setCount(n)}
              className={`h-9 w-9 rounded-full border text-sm ${
                count === n
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-gray-300 text-gray-600 hover:border-blue-300"
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">品牌</span>
            <input
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="例如：SUPMate"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-gray-700">产品标题</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：站立式桨板 SUP"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm sm:col-span-2">
            <span className="text-gray-700">卖点（逗号分隔，会逐个叠到图文模块上）</span>
            <input
              value={sellingPoints}
              onChange={(e) => setSellingPoints(e.target.value)}
              placeholder="例如：便携,稳定,轻量"
              className="rounded-xl border border-gray-300 px-3 py-2"
            />
          </label>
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
          {busy ? `生成中 ${doneCount}/${total}…` : "开始生成 A+ 详情页"}
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-red-700">{error}</div>}

      {job && (
        <div className="rounded-2xl border border-gray-200 p-6">
          <div className="mb-4 text-sm text-gray-600">
            进度：{doneCount}/{total} 张
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {job.images.map((img) => (
              <div key={img.order} className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{img.name}</span>
                  <ImageStatus status={img.status} />
                </div>
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-gray-50">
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
                {img.status === "FAILED" && img.error && (
                  <span className="text-xs text-red-500">{img.error}</span>
                )}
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
