"use client";

import Image from "next/image";
import { useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { moduleCategories, moduleTemplates, recommendFromImage, type StyleModule, type StyleTemplate } from "./style-matching";
import "./style-picker.css";

type Reference =
  | { status: "empty" }
  | { status: "loading"; name: string }
  | { status: "error"; message: string }
  | { status: "ready"; name: string; matches: StyleTemplate[] };

type Props = {
  module: StyleModule;
  value: string | null;
  onChange: (templateId: string | null) => void;
  disabled?: boolean;
};

export default function StyleTemplatePicker({ module, value, onChange, disabled }: Props) {
  const templates = useMemo(() => moduleTemplates(module), [module]);
  const categories = moduleCategories(module);
  const libraryName = module === "sets" ? "主副图模板" : "A+详情模板";
  const chosen = templates.find(template => template.id === value);
  const [tab, setTab] = useState<"recommended" | "all">("all");
  const [category, setCategory] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [reference, setReference] = useState<Reference>({ status: "empty" });
  const requestNumber = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const entryFileInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleId = useId();

  function openLibrary() {
    setDraft(value);
    setTab(reference.status === "ready" ? "recommended" : "all");
    setCategory("");
    dialog.current?.showModal();
  }

  async function matchFile(file?: File) {
    if (!file) return;
    const current = ++requestNumber.current;
    setTab("all");
    setCategory("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) {
      setReference({ status: "error", message: "请选择 20 MB 以内的 JPG、PNG 或 WebP 图片。" });
      return;
    }
    setReference({ status: "loading", name: file.name });
    try {
      const matches = await recommendFromImage(file, templates);
      if (requestNumber.current !== current) return;
      setReference({ status: "ready", name: file.name, matches });
      setTab("recommended");
    } catch {
      if (requestNumber.current === current) setReference({ status: "error", message: "未能比对这张参考图。可更换参考图，或在全部模板中选择。" });
    }
  }

  const visible = reference.status === "ready" && tab === "recommended"
    ? reference.matches
    : templates.filter(template => !category || template.info?.category === category);
  const hasReference = reference.status === "ready" || reference.status === "loading";

  function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void matchFile(file);
  }

  return (
    <section className="yx-style-entry" aria-label="风格模板">
      <div className="yx-style-entryHead">
        <div>
          <strong>风格模板</strong>
          <p>{chosen ? chosen.title : "可选用首页模板的配色与版式。"}</p>
          {hasReference && <p>参考图：{reference.name}</p>}
          {reference.status === "error" && <p role="alert" className="yx-style-error">{reference.message}</p>}
        </div>
        <div className="yx-style-actions">
          {chosen && <button type="button" className="yx-style-link" disabled={disabled} onClick={() => onChange(null)}>移除</button>}
          <button type="button" className="yx-style-link" disabled={disabled} onClick={() => entryFileInput.current?.click()}>
            {hasReference ? "更换风格参考图" : "上传风格参考图"}
          </button>
          <input ref={entryFileInput} aria-label="选择风格参考图" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={readFile} />
          <button type="button" className="yx-style-outline" disabled={disabled} onClick={openLibrary}>
            {chosen ? "更换风格模板" : hasReference ? "下一步：选择风格模板" : "进入风格模板库"}
          </button>
        </div>
      </div>
      <dialog ref={dialog} className="yx-style-dialog" aria-labelledby={titleId}>
        <header className="yx-style-header">
          <h2 id={titleId}>{libraryName}</h2>
          <button type="button" className="yx-style-outline" onClick={() => dialog.current?.close()}>返回编辑</button>
        </header>
        <div className="yx-style-body">
          <div className="yx-style-reference">
            <div>
              <strong>风格参考图</strong>
              <p>{reference.status === "ready" || reference.status === "loading" ? reference.name : "可上传参考图，按配色和画面布局匹配模板。"}</p>
            </div>
            <div className="yx-style-actions">
              {(reference.status === "ready" || reference.status === "loading") && <button type="button" className="yx-style-link" onClick={() => {
                requestNumber.current++;
                setReference({ status: "empty" });
                setTab("all");
                setCategory("");
              }}>移除参考图</button>}
              <button type="button" className="yx-style-outline" onClick={() => fileInput.current?.click()}>
                {reference.status === "ready" || reference.status === "loading" ? "更换参考图" : "上传参考图"}
              </button>
              <input ref={fileInput} aria-label="选择模板匹配参考图" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={readFile} />
            </div>
          </div>
          <div className="yx-style-tabs" role="group" aria-label="模板范围">
            <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>全部模板</button>
            {reference.status === "ready" && (
              <button type="button" aria-pressed={tab === "recommended"} onClick={() => setTab("recommended")}>为你推荐</button>
            )}
          </div>
          {tab === "all" && <div role="group" className="yx-style-filters" aria-label={module === "sets" ? "按配色筛选" : "按内容筛选"}>
            {["", ...categories].map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item || "全部"}</button>)}
          </div>}
          {reference.status === "error" && <p role="alert" className="yx-style-error">{reference.message}</p>}
          <p aria-live="polite" className="yx-style-summary">
            {reference.status === "loading" ? "正在匹配参考图，可继续浏览全部模板。"
              : tab === "recommended" ? "按参考图的配色和画面布局排序"
              : `共 ${visible.length} 个模板`}
          </p>
          <div className="yx-style-grid">
            {visible.map(template => <button type="button" className="yx-style-card" key={template.id}
              aria-pressed={draft === template.id} onClick={() => setDraft(template.id)}>
              <Image src={template.image} alt="" width={360} height={module === "sets" ? 450 : 148}
                sizes="(max-width: 600px) 80vw, 260px" className={module === "sets" ? "yx-style-selling" : "yx-style-banner"} />
              <span className="yx-style-cardCaption">
                <strong>{template.title}</strong>
                <span>{[template.info?.category, template.info?.visual].filter(Boolean).join(" · ")}</span>
              </span>
            </button>)}
          </div>
        </div>
        <footer className="yx-style-footer">
          <span aria-live="polite">{draft ? `已选：${templates.find(template => template.id === draft)?.title ?? ""}` : "请选择一个风格模板"}</span>
          <button className="yx-style-primary" type="button" disabled={!draft || disabled} onClick={() => {
            if (!draft) return;
            onChange(draft);
            dialog.current?.close();
          }}>使用此模板</button>
        </footer>
      </dialog>
    </section>
  );
}
