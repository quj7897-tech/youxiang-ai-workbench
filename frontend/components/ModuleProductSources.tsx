"use client";

import { useCallback, useId, useRef, type Dispatch, type SetStateAction } from "react";
import type { AssetGroup } from "@/lib/api";
import SkuAssetPicker from "./SkuAssetPicker";

export type ProductSources = { sku: AssetGroup | null; file: File | null };

type Props = {
  value: ProductSources;
  onChange: Dispatch<SetStateAction<ProductSources>>;
  disabled: boolean;
  onPendingChange: (pending: boolean) => void;
};

export default function ModuleProductSources({ value, onChange, disabled, onPendingChange }: Props) {
  const inputId = useId();
  const upload = useRef<HTMLInputElement>(null);
  const selectSku = useCallback((sku: AssetGroup | null) => {
    onChange(current => ({ ...current, sku }));
  }, [onChange]);

  function selectFile(file: File | null) {
    onChange(current => ({ ...current, file }));
  }

  return (
    <section aria-label="产品素材" className="mb-6">
      <SkuAssetPicker value={value.sku} onChange={selectSku} disabled={disabled}
        onPendingChange={onPendingChange} />
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <input ref={upload} id={inputId} type="file" accept="image/jpeg,image/png,image/webp"
          aria-label="本地产品图" hidden disabled={disabled}
          onChange={e => selectFile(e.target.files?.[0] ?? null)} />
        <button type="button" disabled={disabled} onClick={() => upload.current?.click()}
          className="rounded-lg border border-gray-300 px-3 py-2 disabled:opacity-50">
          {value.file ? "更换本地产品图" : "上传本地产品图"}
        </button>
        {value.file ? (
          <>
            <span>{value.file.name}</span>
            <button type="button" disabled={disabled} aria-label="移除本地产品图"
              className="text-gray-500 hover:underline" onClick={() => {
                if (upload.current) upload.current.value = "";
                selectFile(null);
              }}>移除</button>
          </>
        ) : (
          <span className="text-xs text-gray-500">
            {value.sku ? "可额外补充一张实拍图" : "也可直接上传一张产品图"} · JPG / PNG / WebP，≤20 MB
          </span>
        )}
      </div>
    </section>
  );
}
