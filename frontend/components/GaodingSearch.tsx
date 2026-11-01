"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import catalog from "@/lib/gaoding/catalog.json";
import { modelConfig } from "@/lib/gaoding/model-config";
import {
  gaodingApi,
  type SearchResults,
  type SearchProduct,
} from "@/lib/gaoding/client";

const MODES = [
  { id: "agent", label: "Agent 模式" },
  { id: "image", label: "图片生成" },
  { id: "video", label: "视频生成" },
] as const;

type Mode = (typeof MODES)[number]["id"];

export default function GaodingSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 产品检索
  const [retrieval, setRetrieval] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [productResult, setProductResult] = useState<SearchProduct | null>(null);
  const [productSearching, setProductSearching] = useState(false);

  // 创作输入区
  const [mode, setMode] = useState<Mode>("image");
  const [model, setModel] = useState("智能图像");
  const [prompt, setPrompt] = useState("");
  const [toast, setToast] = useState("");
  const [generating, setGenerating] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }, []);

  const runSearch = useCallback(async (q: string) => {
    if (!q.trim()) {
      setResults(null);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const r = await gaodingApi.search(q);
      setResults(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "搜索失败");
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        document.getElementById("gaoding-search-input")?.focus();
      }
    };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, []);

  const searchByCode = useCallback(async () => {
    const q = productQuery.trim();
    if (!q || productSearching) return;
    setProductSearching(true);
    setProductResult(null);
    try {
      const p = await gaodingApi.productByCode(q);
      setProductResult(p);
      if (!p) showToast("未找到编号 " + q);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "检索失败");
    } finally {
      setProductSearching(false);
    }
  }, [productQuery, productSearching, showToast]);

  const searchByImage = useCallback(
    async (list: FileList | File[] | null) => {
      const f = Array.isArray(list) ? list[0] : list?.[0];
      if (!f || productSearching) return;
      setProductSearching(true);
      setProductResult(null);
      try {
        const p = await gaodingApi.productByImage(f);
        setProductResult(p);
        if (!p) showToast("未找到匹配该图片的产品");
      } catch (e) {
        showToast(e instanceof Error ? e.message : "检索失败");
      } finally {
        setProductSearching(false);
      }
    },
    [productSearching, showToast],
  );

  const models =
    mode === "agent"
      ? ["Agent"]
      : mode === "image"
        ? (catalog.imageModels as string[])
        : (catalog.videoModels as string[]);

  const config = modelConfig(mode, model);
  const totalCount = results
    ? results.catalog.length +
      results.asset_groups.length +
      results.history.length +
      results.canvas_assets.length +
      results.products.length
    : 0;

  const addImages = (list: FileList | null) => {
    if (!list?.length) return;
    const files = Array.from(list).slice(0, 4);
    setImageFiles((prev) => [...prev, ...files]);
    setImagePreviews((prev) => [
      ...prev,
      ...files.map((f) => URL.createObjectURL(f)),
    ]);
  };

  const removeImage = (index: number) => {
    setImageFiles((prev) => prev.filter((_, i) => i !== index));
    setImagePreviews((prev) => {
      URL.revokeObjectURL(prev[index]);
      return prev.filter((_, i) => i !== index);
    });
  };

  const submit = async () => {
    if (!prompt.trim() && imageFiles.length === 0) {
      showToast("请先描述你的想法或添加图片");
      return;
    }
    setGenerating(true);
    try {
      // 先把添加的图片传到画布素材库，生成时作为参考图
      const assetIds: string[] = [];
      for (const f of imageFiles) {
        const a = await gaodingApi.uploadImage(f);
        assetIds.push(a.id);
      }
      const params = new URLSearchParams({ prompt: prompt.trim(), mode });
      if (assetIds.length) params.set("image", assetIds.join(","));
      window.location.href = `/oioi?${params.toString()}`;
    } catch (e) {
      showToast(e instanceof Error ? e.message : "图片上传失败，请重试");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      {/* 顶部搜索框 */}
      <div className="flex items-center gap-2 rounded-xl border border-gray-300 px-3 py-2.5 focus-within:border-blue-400">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-gray-400">
          <path d="M21 21l-6-6M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z" />
        </svg>
        <input
          id="gaoding-search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim()) void runSearch(e.target.value);
            else setResults(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && void runSearch(query)}
          placeholder="搜索创意、工具、商品素材、生成历史…（⌘K 聚焦）"
          aria-label="搜索"
          className="flex-1 border-0 outline-none text-sm"
        />
        <button
          onClick={() => fileRef.current?.click()}
          title="以图检索"
          aria-label="以图检索"
          className="text-gray-400 hover:text-blue-600"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7V5a2 2 0 0 1 2-2h2m12 0h2a2 2 0 0 1 2 2v2m0 8v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2m10-8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />
          </svg>
        </button>
        <button
          onClick={() => setRetrieval(!retrieval)}
          className={`rounded-lg px-3 py-1 text-xs ${retrieval ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}
        >
          产品检索
        </button>
      </div>

      {/* 产品检索 */}
      {retrieval && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-3">
          <input
            value={productQuery}
            onChange={(e) => setProductQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void searchByCode()}
            placeholder="输入产品编号，如 SKU-1001"
            aria-label="产品编号"
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          />
          <button
            onClick={() => void searchByCode()}
            disabled={productSearching}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          >
            {productSearching ? "检索中…" : "按编号检索"}
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={productSearching}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-600"
          >
            上传产品图检索
          </button>
          {productResult && (
            <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3">
              <div className="flex gap-1">
                {(productResult.images && productResult.images.length > 0
                  ? productResult.images
                  : [{ order: 0, url: productResult.image }]
                ).map((img) => (
                  <img key={img.order} src={img.url} alt={productResult.name} className="h-14 w-14 rounded object-cover" />
                ))}
              </div>
              <div>
                <div className="text-sm font-medium">{productResult.name}</div>
                <div className="text-xs text-gray-500">编号 {productResult.code} · {productResult.image_count ?? 1} 张</div>
              </div>
              <Link href="/assets" className="ml-auto rounded-lg bg-blue-50 px-3 py-1.5 text-sm text-blue-600 hover:bg-blue-100">
                打开素材库 →
              </Link>
            </div>
          )}
        </div>
      )}

      {/* 搜索结果 */}
      {searching && <p className="mt-3 text-sm text-gray-500">搜索中…</p>}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {results && !searching && (
        <div className="mt-3 space-y-3">
          {totalCount === 0 && <p className="text-sm text-gray-500">没有找到相关内容</p>}

          {results.products.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-gray-500">产品</h4>
              {results.products.map((p) => (
                <div key={p.code} className="flex items-center gap-2 rounded-lg border border-gray-100 p-2">
                  <img src={`/api/gaoding/product-image/${p.image.split("/").pop()}`} alt={p.name} className="h-9 w-9 rounded object-cover" />
                  <span className="text-sm">{p.name}</span>
                  <span className="text-xs text-gray-400">{p.code}</span>
                </div>
              ))}
            </div>
          )}

          {results.asset_groups.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-gray-500">商品素材库</h4>
              {results.asset_groups.map((g) => (
                <a key={g.id} href="/assets" className="flex items-center gap-2 rounded-lg border border-gray-100 p-2 hover:border-blue-300">
                  <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">编号 {g.number}</span>
                  <span className="text-sm">{g.name || "素材组"}</span>
                  <span className="ml-auto text-xs text-gray-400">{g.image_count} 张</span>
                </a>
              ))}
            </div>
          )}

          {results.history.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-gray-500">生成历史</h4>
              {results.history.slice(0, 5).map((h) => (
                <a key={`${h.source}-${h.id}`} href="/history" className="flex items-center gap-2 rounded-lg border border-gray-100 p-2 hover:border-blue-300">
                  <span className={`rounded px-2 py-0.5 text-xs ${h.source === "canvas" ? "bg-purple-50 text-purple-700" : "bg-blue-50 text-blue-700"}`}>{h.source === "canvas" ? "画布" : "工作台"}</span>
                  <span className="text-sm">{h.type}</span>
                  {h.name && <span className="text-xs text-gray-400">{h.name}</span>}
                </a>
              ))}
            </div>
          )}

          {results.canvas_assets.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-gray-500">画布素材</h4>
              {results.canvas_assets.slice(0, 5).map((a) => (
                <a key={a.id} href="/oioi" className="flex items-center gap-2 rounded-lg border border-gray-100 p-2 hover:border-blue-300">
                  <span className="text-sm">{a.name}</span>
                  <span className="ml-auto text-xs text-gray-400">{a.type}</span>
                </a>
              ))}
            </div>
          )}

          {results.catalog.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-gray-500">AI 工具</h4>
              <div className="flex flex-wrap gap-2">
                {results.catalog.slice(0, 8).map((c) =>
                  c.route ? (
                    <Link
                      key={c.id}
                      href={c.route}
                      className="rounded-lg border border-gray-100 px-3 py-1 text-sm text-blue-600 hover:border-blue-400 hover:bg-blue-50"
                    >
                      {c.title} ↗
                    </Link>
                  ) : (
                    <span key={c.id} className="rounded-lg border border-gray-100 px-3 py-1 text-sm text-gray-500">
                      {c.title}
                    </span>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 创作输入区（搜索框下方的 composer） */}
      <div className="mt-4 border-t border-gray-100 pt-4">
        <div className="mb-3 flex gap-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              hidden={m.id === "agent"}
              onClick={() => {
                setMode(m.id);
                setModel(m.id === "agent" ? "Agent" : m.id === "image" ? "智能图像" : "Seedance 2.0 Fast");
              }}
              className={`rounded-full px-3 py-1 text-xs ${mode === m.id ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-label="选择模型"
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {mode !== "agent" && config.hasStyle && (
            <select
              value="无风格"
              onChange={() => {}}
              aria-label="选择风格"
              className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
            >
              <option>无风格</option>
              {(catalog.styles as { name: string }[]).slice(0, 30).map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          )}
          <span className="text-xs text-gray-400">
            {config.resolutions[0] || ""} {config.ratios.includes("智能比例") ? "智能比例" : config.ratios[0]}
            {mode === "video" ? ` ${config.defaultDuration}s` : ""}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={() => imageInputRef.current?.click()}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:border-blue-400"
          >
            ＋ 添加图片
          </button>
          {imagePreviews.map((src, i) => (
            <div key={i} className="relative">
              <img
                src={src}
                alt={`图片 ${i + 1}`}
                className="h-14 w-14 rounded-lg border border-gray-200 object-cover"
              />
              <button
                onClick={() => removeImage(i)}
                aria-label="移除图片"
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full bg-black/70 text-xs text-white"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void submit()}
            placeholder="描述你的灵感，例如：生成场景图，水上人物划桨板场景"
            aria-label="描述你的灵感"
            className="flex-1 rounded-xl border border-gray-300 px-3 py-2 text-sm"
          />
          <button
            onClick={() => void submit()}
            disabled={generating}
            className="rounded-xl bg-blue-600 px-4 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {generating ? "生成中…" : "生成"}
          </button>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".png,.jpg,.jpeg,.jfif,.webp,.gif,.bmp,.heic,.heif"
        className="hidden"
        onChange={(e) => (retrieval ? void searchByImage(e.target.files) : void searchByImage(e.target.files))}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.jfif,.webp,.gif,.bmp,.heic,.heif"
        multiple
        className="hidden"
        onChange={(e) => {
          addImages(e.target.files);
          e.target.value = "";
        }}
      />
      {toast && <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-black/80 px-4 py-2 text-sm text-white">{toast}</div>}
    </div>
  );
}
