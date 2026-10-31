"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AssetGroup } from "@/lib/api";

export default function AssetsPage() {
  const [groups, setGroups] = useState<AssetGroup[]>([]);
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const userMsg = (e: unknown) =>
    e && typeof e === "object" && "userMessage" in e
      ? String((e as { userMessage: string }).userMessage)
      : "操作失败，请重试";

  const load = useCallback(async (q?: string) => {
    try {
      const { items } = await api.listAssetGroups(q);
      setGroups(items);
      setError(null);
    } catch (e) {
      setError(userMsg(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = useCallback(async () => {
    if (!number.trim()) {
      setError("请输入素材组编号");
      return;
    }
    if (files.length === 0) {
      setError("请至少选择一张图片");
      return;
    }
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await api.createAssetGroup(number.trim(), name.trim(), files);
      setMsg("素材组已创建");
      setNumber("");
      setName("");
      setFiles([]);
      if (fileRef.current) fileRef.current.value = "";
      await load(search.trim() || undefined);
    } catch (e) {
      setError(userMsg(e));
    } finally {
      setBusy(false);
    }
  }, [number, name, files, search, load]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFiles(Array.from(e.target.files ?? []));
  };

  const onSearch = () => load(search.trim() || undefined);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">商品素材库</h1>
        <p className="mt-1 text-gray-500">
          上传商品素材，每个素材组有独立编号，可按编号或名称搜索定位
        </p>
      </header>

      <div className="rounded-2xl border border-gray-200 p-6">
        <div className="mb-4 text-sm font-medium text-gray-700">新建素材组</div>
        <div className="mb-4 flex flex-wrap gap-3">
          <input
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            placeholder="素材组编号（如 SP-001）"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="素材组名称（可选）"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            onChange={onFileChange}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <button
            onClick={submit}
            disabled={busy}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "上传中…" : "上传"}
          </button>
        </div>
        {files.length > 0 && (
          <p className="text-sm text-gray-500">已选择 {files.length} 张图片</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSearch()}
          placeholder="按编号或名称搜索素材组"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          onClick={onSearch}
          className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:border-blue-400"
        >
          搜索
        </button>
        {search && (
          <button
            onClick={() => {
              setSearch("");
              load();
            }}
            className="text-sm text-gray-400 hover:text-blue-600"
          >
            清除
          </button>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {msg && <p className="text-sm text-green-600">{msg}</p>}

      {groups.length === 0 ? (
        <p className="text-sm text-gray-500">暂无素材组。</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <div key={g.id} className="rounded-2xl border border-gray-200 p-4">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                  编号 {g.number}
                </span>
                <span className="text-xs text-gray-400">
                  {g.image_count} 张
                </span>
              </div>
              {g.name && (
                <div className="mt-2 text-sm font-medium text-gray-900">{g.name}</div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {g.images.map((img) => (
                  <img
                    key={img.order}
                    src={img.url}
                    alt={img.filename}
                    className="h-20 w-20 rounded-lg border border-gray-100 object-cover"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
