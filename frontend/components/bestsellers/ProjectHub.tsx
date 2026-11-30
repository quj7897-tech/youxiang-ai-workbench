"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import catalog from "@/lib/bestsellers/catalog.json";
import { samplesApi, type Project } from "@/lib/bestsellers/api";
import "./samples.css";
import { styles } from "./styles";

export default function ProjectHub() {
  const [items, setItems] = useState<Project[] | null>(null), [error, setError] = useState("");
  useEffect(() => { let active = true; samplesApi.projects().then(r => { if (active) setItems(r.items); }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, []);
  return <div className={styles.studio}>
    <Link href="/#bestsellers" className={styles.back}>← 返回首页样板</Link>
    <header className={styles.studioHead}><div><span className={styles.eyebrow}>YOUR TEMPLATE WORKSPACE</span><h1>我的模板项目</h1><p>保存商品资料，接着完成你的下一张商品图。</p></div><Link className={styles.primary} href="/#bestsellers">选择一个样板 ↗</Link></header>
    {error ? <p role="alert" className={styles.error}>{error}</p> : items === null ? <p className={styles.empty}>正在读取项目…</p> : !items.length ? <div className={styles.empty}><h2>从一个喜欢的样板开始</h2><p>选择首页样板、上传商品后，制作项目会自动保存在这里。</p><Link href="/#bestsellers">去选样板 →</Link></div> : <div className={styles.projectGrid}>{items.map(p => {
      const t = catalog.find(t => t.id === p.draft.template_ids[0]);
      return <Link key={p.id} href={`/bestsellers/${p.draft.template_ids[0]}?project=${p.id}`} className={styles.projectCard}>
        {/* eslint-disable-next-line @next/next/no-img-element */}<img src={t?.image} alt={t?.title || "模板项目"} />
        <h2>{p.draft.title || t?.title || "未命名项目"}</h2><p>{p.draft.template_ids.length} 个样板 · {p.latest_job_id ? "查看生成记录" : "继续填写商品资料"}</p><small>{new Date(p.updated_at * 1000).toLocaleString("zh-CN")}</small>
      </Link>;
    })}</div>}
  </div>;
}
