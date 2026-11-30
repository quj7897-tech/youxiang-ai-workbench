"use client";

import Link from "next/link";
import { useState } from "react";
import catalog from "@/lib/bestsellers/catalog.json";
import taxonomy from "./gallery-taxonomy.json";
import { styles } from "./styles";
import "./samples.css";
import "./gallery-categories.css";

const sections = {
  banner: { title: "A+详情模板", filter: "按展示内容筛选" },
  selling: { title: "主副图模板", filter: "按画面配色筛选" },
} as const;

const tagFields = [
  ["function", "功能"],
  ["content", "内容"],
  ["use", "用途"],
  ["visual", "视觉"],
] as const;

type TemplateInfo = (typeof taxonomy.templates)[keyof typeof taxonomy.templates];
const details: Partial<Record<string, TemplateInfo>> = taxonomy.templates;

function TemplateSection({ group }: { group: keyof typeof sections }) {
  const [selected, setSelected] = useState("");
  const { title, filter } = sections[group];
  const categories = taxonomy.categories[group];
  const entries = catalog.filter(template => template.group === group).map((template, index) => ({
    template,
    number: String(index + 1).padStart(2, "0"),
    info: details[template.id],
  }));
  const visible = entries.filter(({ info }) => !selected || info?.category === selected);

  function categoryPosition(info?: TemplateInfo) {
    const index = info ? categories.indexOf(info.category) : -1;
    return index < 0 ? categories.length : index;
  }

  visible.sort((a, b) => categoryPosition(a.info) - categoryPosition(b.info));

  return (
    <section className={styles.group} aria-labelledby={`gallery-${group}-title`}>
      <div className={styles.groupHead}>
        <div>
          <h3 id={`gallery-${group}-title`}>{title}</h3>
          <p>{filter}</p>
        </div>
        <span aria-live="polite">{visible.length} 个样板 · 点击做同款</span>
      </div>
      <div className="bs_galleryFilters" role="group" aria-label={`${title} · ${filter}`}>
        {["", ...categories].map(category => (
          <button key={category} type="button" aria-pressed={selected === category}
            onClick={() => setSelected(category)}>
            {category || "全部"}
          </button>
        ))}
      </div>
      <div className={`${styles.grid} ${group === "banner" ? styles.banners : styles.selling}`}>
        {visible.map(({ template, info, number }) => (
          <Link href={`/bestsellers/${template.id}`} className={styles.card} key={template.id}
            prefetch={false} aria-label={`使用模板：${template.title}`}>
            <div className={styles.frame}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={template.image} alt={template.title} loading="lazy" width={600}
                height={group === "banner" ? 246 : 750} />
              <span className={styles.use}>使用模板 ↗</span>
            </div>
            <div className={styles.caption}><span>{number}</span>{template.title}</div>
            {info && (
              <div className="bs_galleryDetails">
                <span className="bs_galleryCategory">{info.category}</span>
                <dl className="bs_galleryTags">
                  {tagFields.map(([field, label]) => (
                    <div key={field}><dt>{label}</dt><dd>{info[field]}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function Gallery() {
  return (
    <section className={styles.gallery} id="bestsellers" aria-label="爆款样板">
      <div className={styles.galleryHead}>
        <div><h2><i />爆款样板</h2><p>从好设计出发，找到适合商品的表达</p></div>
        <Link href="/bestsellers" className={styles.pill}>我的模板项目 ↗</Link>
      </div>
      <TemplateSection group="banner" />
      <TemplateSection group="selling" />
    </section>
  );
}
