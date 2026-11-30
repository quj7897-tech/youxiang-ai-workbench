"use client";

import { useRef, useState, type PointerEvent } from "react";
import type { ReferenceCrop } from "./draft";
import "./reference-region.css";

type Props = { url: string; region?: ReferenceCrop | null; onChange: (value: ReferenceCrop | null) => void; disabled?: boolean };
const full: ReferenceCrop = { x: 0, y: 0, width: 1, height: 1 };
const bounds = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const fields = [["x", "左侧起点"], ["y", "顶部起点"], ["width", "宽度"], ["height", "高度"]] as const;

export default function ReferenceRegion({ url, region, onChange, disabled }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<ReferenceCrop>({ ...full });
  const start = useRef<{ x: number; y: number; id: number } | null>(null);

  function point(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: bounds((e.clientX - box.left) / box.width, 0, 1), y: bounds((e.clientY - box.top) / box.height, 0, 1) };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const a = start.current;
    if (!a || a.id !== e.pointerId) return;
    const b = point(e);
    const width = Math.abs(a.x - b.x), height = Math.abs(a.y - b.y);
    if (width > .01 && height > .01) setDraft({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height });
  }
  function adjust(key: keyof ReferenceCrop, percent: string) {
    const v = Number(percent) / 100;
    if (!Number.isFinite(v)) return;
    setDraft(old => {
      const box = { ...old };
      if (key === "x" || key === "y") {
        box[key] = bounds(v, 0, .99);
        const size = key === "x" ? "width" : "height";
        box[size] = Math.min(box[size], 1 - box[key]);
      } else box[key] = bounds(v, .01, 1 - box[key === "width" ? "x" : "y"]);
      return box;
    });
  }
  return <div className="yx-ref-region">
    <button type="button" disabled={disabled} onClick={() => { setDraft(region || { ...full }); dialog.current?.showModal(); }}>
      {region ? "调整参考局部" : "框选参考局部"}
    </button>
    {region && <button type="button" disabled={disabled} onClick={() => onChange(null)}>改用整张</button>}
    <dialog ref={dialog} aria-label="选择参考图局部">
      <header><h3>框选参考局部</h3><button type="button" onClick={() => dialog.current?.close()}>取消</button></header>
      <p>在图上拖出要参考的区域，或在下方按百分比调整。</p>
      <div className="yx-ref-region-bed">
        <div className="yx-ref-region-stage" onPointerDown={e => {
          if (e.button !== 0) return;
          start.current = { ...point(e), id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={move} onPointerUp={e => { move(e); start.current = null; }} onPointerCancel={() => { start.current = null; }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- The crop coordinates must use the full, unaltered local image. */}
          <img src={url} alt="待框选的原始参考图" draggable={false}/>
          <span style={{ left: draft.x * 100 + "%", top: draft.y * 100 + "%", width: draft.width * 100 + "%", height: draft.height * 100 + "%" }}/>
        </div>
      </div>
      <div className="yx-ref-region-params">{fields.map(([key, label]) =>
        <label key={key}>{label} %<input type="number" min={key==="x"||key==="y"?0:1} max={100} value={Math.round(draft[key]*100)} onChange={e => adjust(key, e.target.value)}/></label>)}</div>
      <footer><button type="button" onClick={() => { onChange(null); dialog.current?.close(); }}>使用整张</button>
        <button type="button" className="yx-ref-region-save" onClick={() => {
          const whole = draft.x === 0 && draft.y === 0 && draft.width === 1 && draft.height === 1;
          onChange(whole ? null : draft); dialog.current?.close();
        }}>应用参考区域</button></footer>
    </dialog>
  </div>;
}
