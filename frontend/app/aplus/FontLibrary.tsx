"use client";

import {useId, useRef, useState} from "react";
import {FONT_STYLES, getFontStyle, type FontDesign} from "./fontStyles";
import "./font-library.css";

type Props = {
  value: FontDesign | null | undefined;
  onChange: (value: FontDesign | null) => void;
  disabled?: boolean;
};

const categories = ["全部", "户外运动", "科技性能", "品牌简约", "促销活动"];

export default function FontLibrary({value, onChange, disabled}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labelId = useId();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("全部");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const current = getFontStyle(value?.styleId);

  function openLibrary() {
    setCategory("全部");
    setQuery("");
    setSelected(current?.id ?? null);
    setTitle(value?.title ?? "LIGHTWEIGHT");
    setSubtitle(value?.subtitle ?? "EASY TO CARRY");
    setOpen(true);
    dialog.current?.showModal();
  }

  const visible = FONT_STYLES.filter(style =>
    (category === "全部" || style.category === category) &&
    (style.name + style.category).toLowerCase().includes(query.trim().toLowerCase())
  );

  return <>
    <section className="ap-font-entry" aria-label="文字设计">
      <div><h3>文字设计 <small>选填</small></h3>
        <p>{current ? "已选择「" + current.name + "」" : "选择文字样式，在画布中编辑自己的文案。"}</p>
      </div>
      <div className="ap-font-entry-actions">
        <button type="button" className="ap-font-button" disabled={disabled} onClick={openLibrary}>
          <span aria-hidden="true">Aa</span> {current ? "更换字体样式" : "选择字体样式"}
        </button>
        {current && <button type="button" className="ap-font-remove" disabled={disabled} onClick={() => onChange(null)}>移除</button>}
      </div>
    </section>
    <dialog ref={dialog} className="ap-font-dialog" aria-labelledby={labelId} onClose={() => setOpen(false)}>
      {open && <>
        <header className="ap-font-header">
          <div><h2 id={labelId}>字体设计库</h2><p>选择样式，输入自己的文案预览效果。</p></div>
          <button type="button" aria-label="关闭字体设计库" className="ap-font-close" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <div className="ap-font-body">
          <input className="ap-font-search" aria-label="搜索字体风格或用途" placeholder="搜索风格或用途" value={query} onChange={event => setQuery(event.target.value)}/>
          <div className="ap-font-filters" role="group" aria-label="字体样式分类">
            {categories.map(item => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
          </div>
          <div className="ap-font-inputs">
            <label>主标题<input value={title} maxLength={120} onChange={event => setTitle(event.target.value)} placeholder="输入标题，预览字体效果"/></label>
            <label>副标题<input value={subtitle} maxLength={120} onChange={event => setSubtitle(event.target.value)} placeholder="输入副标题（选填）"/></label>
          </div>
          <div className="ap-font-grid">
            {visible.map(style => <button type="button" key={style.id} className="ap-font-card" aria-pressed={selected === style.id} onClick={() => setSelected(style.id)}>
              <span className="ap-font-card-art" style={{background:style.background}}>
                <span className="ap-font-card-title" style={{fontFamily:style.family,fontWeight:style.weight,fontStyle:style.italic?"italic":"normal",color:style.color,textShadow:style.shadow,letterSpacing:style.letterSpacing}}>
                  {title || "输入标题"}
                </span>
                <span className="ap-font-card-subtitle" style={{fontFamily:style.family,color:style.color}}>{subtitle || "副标题"}</span>
              </span>
              <span className="ap-font-card-caption"><strong>{style.name}</strong>{selected === style.id && <span aria-label="已选择">✓</span>}</span>
            </button>)}
          </div>
          {!visible.length && <p role="status" className="ap-font-empty">没有找到匹配的样式，请试试其他关键词。</p>}
          <p className="ap-font-hint">样式使用本机可用字体与文字效果，参考图仅用于展示；部分效果为近似呈现。</p>
        </div>
        <footer className="ap-font-footer">
          <button type="button" className="ap-font-plain" onClick={() => {onChange(null); dialog.current?.close();}}>暂不使用</button>
          <button type="button" className="ap-font-confirm" disabled={!selected || disabled} onClick={() => {
            if (!selected) return;
            onChange({styleId:selected,title,subtitle});
            dialog.current?.close();
          }}>使用此样式</button>
        </footer>
      </>}
    </dialog>
  </>;
}
