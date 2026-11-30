"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import SkuAssetPicker from "@/components/SkuAssetPicker";
import type { Draft, FrameProduct } from "./draft";
import { readFrameProduct } from "./material-files";

type Props = {
  draft: Draft;
  disabled: boolean;
  onChange: (patch: Partial<Draft>) => void;
  onPending: (pending: boolean) => void;
};
export default function SharedProducts({draft, disabled, onChange, onPending}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const [reading, setReading] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    onPending(looking || reading);
    return () => onPending(false);
  }, [looking, reading, onPending]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (!files.length || reading) return;
    setReading(true); setError("");
    try {
      const existing = draft.sharedUploads;
      const views = await Promise.all(files.map((file, index) =>
        readFrameProduct(file, !draft.file && !draft.sku && !existing.length && index === 0 ? "主体正面" : "其他视角")));
      if (alive.current) onChange({sharedUploads:[...existing,...views], example:false});
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : "无法读取产品图，请重新选择。");
    } finally {
      if (alive.current) setReading(false);
    }
  }

  const unavailable = disabled || reading;
  function remove(view: FrameProduct) {
    onChange({sharedUploads:draft.sharedUploads.filter(item => item.id!==view.id)});
  }
  return <div className="yx-aplus-shared-sources">
    <div className="yx-aplus-heading-row"><p className="yx-aplus-help">这里添加的产品图可在每张图中选用，也可以进入单张编辑后单独上传。</p>
      {!draft.sku && !draft.file && !draft.sharedUploads.length && !draft.example &&
        <button type="button" disabled={unavailable} className="yx-aplus-text-button" onClick={()=>onChange({example:true})}>使用 SUP-1001 示例</button>}
    </div>
    {draft.example && <span className="yx-aplus-sample">已选 SUP-1001 示例 <button disabled={unavailable} onClick={()=>onChange({example:false})}>移除示例</button></span>}
    <SkuAssetPicker value={draft.sku} onChange={sku=>onChange({sku,example:false})} onPendingChange={setLooking} disabled={unavailable}/>
    <input type="file" hidden ref={fileInput} accept="image/jpeg,image/png,image/webp" multiple aria-label="选择整套共用产品图" onChange={upload} disabled={unavailable}/>
    <button type="button" disabled={unavailable} className="yx-aplus-secondary" onClick={()=>fileInput.current?.click()}>{reading?"正在读取…":draft.example?"用本地产品图替换示例":"上传共用产品图"}</button>
    <p className="yx-aplus-help">可多选 JPG、PNG 或 WebP，每张最多 20 MB。直接上传时 SKU 可留空。</p>
    {(draft.file || draft.sharedUploads.length>0) && <ul className="yx-aplus-shared-list">
      {draft.file && <li><span>{draft.file.name}</span><button disabled={unavailable} onClick={()=>onChange({file:null})}>移除</button></li>}
      {draft.sharedUploads.map(view=><li key={view.id}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" src={view.url}/><span>{view.name}</span><button disabled={unavailable} aria-label={"移除 "+view.name} onClick={()=>remove(view)}>移除</button>
      </li>)}
    </ul>}
    {error && <p className="yx-aplus-warning" role="alert">{error}</p>}
  </div>;
}
