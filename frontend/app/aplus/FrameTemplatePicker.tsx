"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { moduleCategories, moduleTemplates, recommendForFrame, type StyleTemplate } from "@/components/bestsellers/style-matching";
import { categories, type Category, type FrameReference } from "./draft";
import "@/components/bestsellers/style-picker.css";
import "./frame-template-picker.css";

const templates = moduleTemplates("aplus");
const filters = moduleCategories("aplus");
type Props = {
  category: Category;
  value: string | null;
  references: FrameReference[];
  onTemplate: (id: string | null) => void;
  disabled?: boolean;
};

export default function FrameTemplatePicker({ category, value, references, onTemplate, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [recommended, setRecommended] = useState(false);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(value);
  const [matches, setMatches] = useState<{items: StyleTemplate[]; reason: string; source: FrameReference[]; category: Category} | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const chosen = templates.find(t => t.id === value);
  const currentMatches = matches?.source === references && matches.category === category ? matches : null;
  const showRecommended = recommended && references.length > 0;

  useEffect(() => {
    if (!open || !references.length || currentMatches) return;
    let active = true;
    recommendForFrame(references, templates, categories[category]).then(result => {
      if (active) setMatches({ ...result, source: references, category });
    }).catch(() => {
      if (active) setMatches({items: [], reason: "暂时无法匹配参考图，可以从全部模板中选择。", source: references, category});
    });
    return () => { active = false; };
  }, [open, references, category, currentMatches]);

  function openLibrary() {
    setFilter(""); setRecommended(false); setSelected(value); setOpen(true);
    dialog.current?.showModal();
  }
  const visible = showRecommended ? currentMatches?.items ?? [] : templates.filter(t => !filter || t.info?.category === filter);

  return <>
    {chosen ? <div className="yx-frame-template-reference" role="group" aria-label={"模板参考 · " + chosen.title}>
      <Image unoptimized src={chosen.image} alt="" width={145} height={60}/>
      <div className="yx-frame-template-caption"><small>模板参考</small><strong>{chosen.title}</strong></div>
      <div className="yx-frame-template-actions">
        <button type="button" className="yx-fm-link" disabled={disabled} onClick={openLibrary}>更换模板</button>
        <button type="button" className="yx-fm-link" disabled={disabled} onClick={() => onTemplate(null)}>移除模板</button>
      </div>
    </div> : <button type="button" className="yx-fm-button yx-frame-template-add" disabled={disabled} onClick={openLibrary}>从风格模板库添加（选填）</button>}
    <dialog ref={dialog} className="yx-style-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)}>
      <header className="yx-style-header"><h2 id={titleId}>A+ 详情模板</h2>
        <button type="button" className="yx-style-outline" onClick={() => dialog.current?.close()}>返回编辑</button>
      </header>
      {open && <><div className="yx-style-body">
        <div className="yx-style-tabs" role="group" aria-label="模板范围">
          <button type="button" aria-pressed={!showRecommended} onClick={() => setRecommended(false)}>全部模板</button>
          {references.length > 0 && <button type="button" aria-pressed={showRecommended} onClick={() => setRecommended(true)}>为你推荐</button>}
        </div>
        {!showRecommended && <div className="yx-style-filters" role="group" aria-label="按内容筛选">
          {["", ...filters].map(k => <button key={k} type="button" aria-pressed={k === filter} onClick={() => setFilter(k)}>{k || "全部"}</button>)}
        </div>}
        <p className="yx-style-summary" aria-live="polite">{showRecommended ? currentMatches?.reason || "正在匹配本张参考图…" : `共 ${visible.length} 个模板`}</p>
        <div className="yx-style-grid">{visible.map(t => <button key={t.id} type="button" className="yx-style-card" aria-pressed={t.id === selected} onClick={() => setSelected(t.id)}>
          <Image unoptimized src={t.image} alt="" width={360} height={148} sizes="(max-width: 600px) 80vw, 260px" className="yx-style-banner" />
          <span className="yx-style-cardCaption"><strong>{t.title}</strong><span>{[t.info?.category,t.info?.visual].filter(Boolean).join(" · ")}</span></span>
        </button>)}</div>
      </div><footer className="yx-style-footer"><span>{templates.find(t => t.id === selected)?.title ?? "请选择一个模板"}</span>
        <button type="button" className="yx-style-primary" disabled={!selected || disabled} onClick={() => { onTemplate(selected); dialog.current?.close(); }}>添加到参考图</button>
      </footer></>}
    </dialog>
  </>;
}
