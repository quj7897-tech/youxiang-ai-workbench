"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AssetGroup } from "@/lib/api";
import { findSkuAssets } from "@/lib/skuAssets";

interface SkuAssetPickerProps {
  value: AssetGroup | null;
  onChange: (group: AssetGroup | null) => void;
  onPendingChange?: (pending: boolean) => void;
  disabled?: boolean;
}

export default function SkuAssetPicker({ value, onChange, onPendingChange, disabled }: SkuAssetPickerProps) {
  const id = useId();
  const [query, setQuery] = useState(value?.number ?? "");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => {
    clearTimeout(timer.current);
    request.current?.abort();
  }, []);

  function search(text: string, delay: number) {
    clearTimeout(timer.current);
    request.current?.abort();
    setMessage("");
    if (value) onChange(null);
    const number = text.trim();
    setLoading(Boolean(number));
    onPendingChange?.(Boolean(number));
    if (!number) return;

    const controller = new AbortController();
    request.current = controller;
    timer.current = setTimeout(async () => {
      try {
        const group = await findSkuAssets(number, controller.signal);
        if (controller.signal.aborted) return;
        if (group?.images.length) {
          onChange(group);
        } else {
          setMessage(group ? "这个 SKU 尚未上传产品图。" : "未找到这个 SKU，请核对商品素材库中的编号。");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setMessage(error && typeof error === "object" && "userMessage" in error
            ? String(error.userMessage) : "素材库暂时无法读取，请重新查询。");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          onPendingChange?.(false);
        }
      }
    }, delay);
  }

  return (
    <div className="my-4">
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-gray-700">SKU 编号</label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} type="search" autoComplete="off" maxLength={64}
          value={query} disabled={disabled} placeholder="输入商品素材库中的编号"
          className="min-w-0 flex-1 rounded-xl border border-gray-300 px-3 py-2 text-sm"
          onChange={(event) => {
            setQuery(event.target.value);
            search(event.target.value, 400);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              search(query, 0);
            }
          }}
        />
        <button type="button" disabled={disabled || !query.trim()} onClick={() => search(query, 0)}
          className="rounded-xl border px-4 py-2 text-sm text-blue-700 disabled:opacity-50">查询素材</button>
      </div>
      <p role="status" className="mt-2 text-sm text-gray-600">
        {loading ? "正在查询素材…" : message || (value && `${value.name || value.number} · 已调取 ${value.images.length} 张产品图`)}
      </p>
      {value && (
        <ul aria-label={`${value.number} 的产品图`} className="mt-2 flex max-h-52 flex-wrap gap-2 overflow-auto">
          {value.images.map((image) => (
            <li key={image.url} title={image.filename} className="h-16 w-16 overflow-hidden rounded-lg border border-gray-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt={image.filename} width={64} height={64} loading="lazy" className="h-full w-full object-contain"/>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
