"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { findSkuAssets } from "@/lib/skuAssets";
import { skuFrameProducts, withPrimary, type Frame, type FrameProduct, type ProductMask, type Reference } from "./draft";
import { hasLegacySampleMask, maskEditingProduct, maskForDraft, persistFrameProducts, readFrameProduct, readFrameReference } from "./material-files";
import ProductMaskEditor from "./ProductMaskEditor";
import "./frame-materials.css";

type Props = {
  frame: Frame;
  sharedProducts: FrameProduct[];
  templateSlot?: ReactNode;
  onChange: (patch: Partial<Frame>) => void;
  onPendingChange?: (pending: boolean) => void;
  disabled?: boolean;
};
type Operation = "products" | "references" | "sku";
const accepted = "image/jpeg,image/png,image/webp";

function Photo({item}: {item: Reference}) {
  // This thumbnail also supports uploaded data, legacy blob URLs and local SKU assets.
  // eslint-disable-next-line @next/next/no-img-element
  return item.url ? <img src={item.url} alt={item.name} loading="lazy"/> : null;
}

export default function FrameMaterials({frame, sharedProducts, templateSlot, onChange, onPendingChange, disabled = false}: Props) {
  const productInput = useRef<HTMLInputElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(frame.skuSource?.number ?? "");
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState<Operation | null>(null);
  const [maskEditor,setMaskEditor] = useState<FrameProduct|null>(null);
  const working = useRef(false);
  const active = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const latestPending = useRef(onPendingChange);

  useEffect(() => { latestPending.current = onPendingChange; }, [onPendingChange]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
      latestPending.current?.(false);
    };
  }, []);

  const locked = disabled || reading !== null;
  const selected = frame.products ?? sharedProducts;
  const sampleOnly = selected.length === 1 && selected[0].id === "sample-sup-1001";

  async function run(kind: Operation, action: () => Promise<void>) {
    if (disabled || working.current) return;
    working.current = true;
    setReading(kind);
    setMessage("");
    latestPending.current?.(true);
    try {
      await action();
    } catch (error) {
      if (active.current) {
        const detail = error && typeof error === "object" && "userMessage" in error ? String(error.userMessage) : null;
        setMessage(detail || (error instanceof Error ? error.message : "素材读取失败，请重试。"));
      }
    } finally {
      working.current = false;
      if (active.current) {
        setReading(null);
        latestPending.current?.(false);
      }
    }
  }

  function chooseProducts(next: FrameProduct[], notice: string) {
    void run("products", async () => {
      const products = await persistFrameProducts(withPrimary(next));
      if (active.current) {
        onChange({products});
        if (frame.brief.trim()) setMessage(notice);
      }
    });
  }

  function upload(event: ChangeEvent<HTMLInputElement>, kind: "products" | "references") {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    void run(kind, async () => {
      if (kind === "references") {
        const references = [...frame.references];
        for (const file of files) references.push(await readFrameReference(file));
        if (active.current) onChange({references, reference: references[0] ?? null});
      } else {
        const products = await persistFrameProducts(sampleOnly ? [] : selected);
        for (const file of files) products.push(await readFrameProduct(file));
        if (active.current) onChange({products: withPrimary(products)});
      }
    });
  }

  function lookup() {
    const number = query.trim();
    if (!number) return;
    void run("sku", async () => {
      const request = new AbortController();
      controller.current = request;
      const skuSource = await findSkuAssets(number, request.signal);
      if (!active.current || request.signal.aborted) return;
      if (!skuSource?.images.length) {
        setMessage(skuSource ? "这个 SKU 尚无产品图。" : "未找到该 SKU，可核对编号或直接上传。");
        return;
      }
      const skuProducts = skuFrameProducts(skuSource);
      const available = new Set(skuProducts.map(item => item.id));
      const retained = selected.filter(item => item.id !== "sample-sup-1001" && (!item.skuNumber || available.has(item.id)));
      const existing = new Set(retained.map(item => item.id));
      const combined = [...retained, ...skuProducts.filter(item => !existing.has(item.id))];
      const products = await persistFrameProducts(withPrimary(combined));
      if (!active.current) return;
      onChange({skuSource, products});
      setMessage(`已调取 ${skuSource.number} 的 ${skuProducts.length} 张产品图。`);
    });
  }

  function removeReference(id: string) {
    const references = frame.references.filter(item => item.id !== id);
    onChange({references, reference: references[0] ?? null});
    setMessage(frame.brief.trim() ? "参考图已移除，请核对需求中的图片编号。" : "");
  }

  async function saveMask(item:FrameProduct,mask:ProductMask) {
    const products=await persistFrameProducts(selected.map(p=>p.id===item.id?{...p,mask:maskForDraft(item,mask)}:p));
    if(!active.current)return;
    onChange({products});
    setMaskEditor(null);
    setMessage("商品蒙版已保存到本张画面。");
  }

  return <div className="yx-frame-materials">
    <section aria-label="本张参考图" className="yx-fm-section">
      <div className="yx-fm-heading">
        <div><h2>参考图</h2><p>可上传多张，在生成需求中按编号说明各图想参考的部分。</p></div>
        <button type="button" className="yx-fm-button" disabled={locked} onClick={() => referenceInput.current?.click()}>上传参考图</button>
      </div>
      <input ref={referenceInput} aria-label="本张上传参考图" type="file" multiple accept={accepted} hidden disabled={locked}
        onChange={event => upload(event, "references")}/>
      {frame.references.length > 0 && <ul className="yx-fm-assets" aria-label="本张使用的参考图">
        {frame.references.map((item, index) => <li key={item.id}>
          <Photo item={item}/>
          <div className="yx-fm-caption"><strong>参考图{index + 1}</strong><span title={item.name}>{item.name}</span></div>
          <button type="button" className="yx-fm-link" aria-label={"移除参考图 " + item.name} disabled={locked}
            onClick={() => removeReference(item.id)}>移除</button>
        </li>)}
      </ul>}
      {templateSlot}
    </section>

    <section aria-label="本张产品图" className="yx-fm-section">
      <div className="yx-fm-heading">
        <div><h2>产品图 <small>选填</small></h2><p>{sampleOnly ? "上传产品图将替换当前示例。" : "可上传商品实拍或细节图，也可通过 SKU 调取。"}</p></div>
        <button type="button" className="yx-fm-button" disabled={locked} onClick={() => productInput.current?.click()}>上传产品图</button>
      </div>
      <input ref={productInput} aria-label="本张上传产品图" type="file" multiple accept={accepted} hidden disabled={locked}
        onChange={event => upload(event, "products")}/>
      <div className="yx-fm-search">
        <label>SKU 编号（选填）
          <input type="search" value={query} placeholder="输入商品素材库编号" disabled={locked}
            onChange={event => setQuery(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); lookup(); }
            }}/>
        </label>
        <button type="button" className="yx-fm-button" disabled={locked || !query.trim()} onClick={lookup}>查询素材</button>
      </div>
      {selected.length > 0 && <ul className="yx-fm-assets" aria-label="本张使用的产品图">
        {selected.map((item, index) => <li key={item.id}>
          <Photo item={item.mask?{name:item.name,url:item.mask.cutoutUrl}:item}/>
          <div className="yx-fm-caption">
            <strong>产品图{index + 1}{index === 0 && <small>主图</small>}</strong><span title={item.name}>{item.name}</span>
            {item.mask&&<span>已应用商品蒙版</span>}
          </div>
          <div className="yx-fm-actions">
            <button type="button" className="yx-fm-link" disabled={locked} onClick={()=>setMaskEditor(maskEditingProduct(item))}>调整商品蒙版</button>
            {hasLegacySampleMask(item)&&<button type="button" className="yx-fm-link" disabled={locked}
              onClick={()=>setMaskEditor(maskEditingProduct(item,true))}>用实拍原图重新描边</button>}
            {item.mask&&<button type="button" className="yx-fm-link" disabled={locked}
              onClick={()=>chooseProducts(selected.map(p=>p.id===item.id?{...p,mask:undefined}:p),"已恢复原始产品图。")}>恢复原图</button>}
            {index > 0 && <button type="button" className="yx-fm-link" disabled={locked}
              onClick={() => chooseProducts([item, ...selected.filter(other => other.id !== item.id)], "主图已调整，请核对需求中的产品图编号。")}>设为主图</button>}
            <button type="button" className="yx-fm-link" disabled={locked} aria-label={"移除产品图 " + item.name}
              onClick={() => chooseProducts(selected.filter(other => other.id !== item.id), "产品图已移除，请核对需求中的图片编号。")}>移除</button>
          </div>
        </li>)}
      </ul>}
      {frame.products !== null && sharedProducts.length > 0 && <button type="button" className="yx-fm-link yx-fm-inherit" disabled={locked}
        onClick={() => {onChange({products: null, skuSource: null});setQuery("");setMessage("");}}>沿用整套产品图</button>}
    </section>
    {maskEditor&&<ProductMaskEditor key={maskEditor.id} product={maskEditor} onClose={()=>setMaskEditor(null)} onSave={mask=>saveMask(maskEditor,mask)}/>}
    {(reading || message) && <p role="status" className="yx-fm-message">
      {reading ? (reading === "sku" ? "正在查询 SKU…" : "正在读取图片…") : message}
    </p>}
  </div>;
}
