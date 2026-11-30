"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import catalog from "@/lib/bestsellers/catalog.json";
import { samplesApi, statusText, type Draft, type Job, type Project, type Provider, type Quote } from "@/lib/bestsellers/api";
import "./samples.css";
import { styles } from "./styles";

function Picture({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return <div className={`${styles.picture} ${className}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={src} alt={alt} /></div>;
}

function QuoteDialog({ quote, busy, error, onClose, onConfirm }: { quote: Quote; busy: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => { d?.close(); }; }, []);
  return <dialog ref={ref} className={styles.dialog} onCancel={e => { if (busy) e.preventDefault(); else onClose(); }} aria-labelledby="quote-title">
    <span className={styles.eyebrow}>READY TO CREATE</span><h2 id="quote-title">确认这次制作</h2><p>商品图片会发送给当前图像模型。确认后开始制作，离开页面不会取消已提交的任务。</p>
    <div className={styles.quotePrice}>¥{quote.total_cost.toFixed(2)}<small>{quote.count} 张 × ¥{quote.unit_cost.toFixed(2)} / 张</small></div>
    <p className={styles.muted}>模型：{quote.model}<br />报价有效期 5 分钟；超时不会自动重复提交。</p>
    {error && <p className={styles.error} role="alert">{error}</p>}<div className={styles.actions}><button className={styles.secondary} disabled={busy} onClick={onClose}>返回调整</button><button className={styles.primary} disabled={busy} onClick={onConfirm}>{busy ? "正在提交…" : `确认 ¥${quote.total_cost.toFixed(2)}，开始生成`}</button></div>
  </dialog>;
}

export default function TemplateStudio({ initialTemplateId, projectId }: { initialTemplateId: string; projectId?: string }) {
  const initial = catalog.find(t => t.id === initialTemplateId)!;
  const [draft, setDraft] = useState<Draft>({ template_ids: [initial.id], asset_id: null, brand: "", title: "", selling_points: "", notes: "", ratio: initial.defaultRatio as Draft["ratio"] });
  const [project, setProject] = useState<Project | null>(null), [job, setJob] = useState<Job | null>(null), [pastJobs, setPastJobs] = useState<Job[]>([]);
  const [provider, setProvider] = useState<Provider | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState("");
  const [loaded, setLoaded] = useState(!projectId), [dirty, setDirty] = useState(false), [saved, setSaved] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null), [view, setView] = useState<"template" | "workflow">("template");
  const [previewId, setPreviewId] = useState(initial.id), [disconnected, setDisconnected] = useState(false), [reconnect, setReconnect] = useState(0);
  const draftRef = useRef(draft), projectRef = useRef<Project | null>(null), saving = useRef<Promise<Project> | null>(null), fileRef = useRef<HTMLInputElement>(null);
  const running = job?.status === "running" || job?.status === "queued";
  const jobId = job?.id, jobStatus = job?.status;
  const preview = catalog.find(t => t.id === previewId) || initial;

  const change = useCallback((patch: Partial<Draft>) => {
    const next = { ...draftRef.current, ...patch }; draftRef.current = next; setDraft(next); setDirty(true); setQuote(null); setSaved("有修改，等待保存");
  }, []);

  const persist = useCallback(async (): Promise<Project> => {
    if (saving.current) await saving.current;
    const data = { ...draftRef.current };
    const action = projectRef.current ? samplesApi.save(projectRef.current, data) : samplesApi.create(data);
    saving.current = action;
    try {
      const p = await action; projectRef.current = p; setProject(p);
      if (JSON.stringify(draftRef.current) === JSON.stringify(data)) { setDirty(false); setSaved("已保存"); }
      const u = new URL(window.location.href); u.searchParams.set("project", p.id); window.history.replaceState(null, "", u);
      return p;
    } finally { saving.current = null; }
  }, []);

  useEffect(() => {
    let active = true;
    samplesApi.catalog().then(r => { if (active) setProvider(r.provider); }).catch(e => { if (active) setError(e.message); });
    if (projectId) samplesApi.project(projectId).then(async p => {
      if (!active) return; projectRef.current = p; draftRef.current = p.draft; setProject(p); setDraft(p.draft); setPreviewId(p.draft.template_ids[0]); setSaved("已恢复保存的项目");
      if (p.latest_job_id) { const j = await samplesApi.job(p.latest_job_id); if (active) setJob(j); }
      if (p.pending_quote && p.pending_quote.expires_at > Date.now() / 1000 && active) setQuote(p.pending_quote);
      if (active) setLoaded(true);
    }).catch(e => { if (active) { setError(e.message); setLoaded(false); } });
    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    if (!dirty || busy || !loaded) return;
    const timer = setTimeout(() => { persist().catch(e => { setError(e.message); setSaved("保存失败，请点击重试"); }); }, 1000);
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, loaded, persist]);

  useEffect(() => {
    if (!jobId || !jobStatus || !["queued", "running"].includes(jobStatus)) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>, failures = 0;
    const id = jobId;
    async function poll() {
      try { const j = await samplesApi.job(id); if (stopped) return; failures = 0; setDisconnected(false); setJob(j); if (!["queued", "running"].includes(j.status)) return; }
      catch { if (stopped) return; failures++; if (failures >= 3) { setDisconnected(true); return; } }
      timer = setTimeout(poll, document.hidden ? 10000 : 2000 * (failures + 1));
    }
    timer = setTimeout(poll, 1000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId, jobStatus, reconnect]);

  useEffect(() => {
    if (!project?.id) return;
    let active = true; samplesApi.jobs(project.id).then(r => { if (active) setPastJobs(r.items); }).catch(() => {});
    return () => { active = false; };
  }, [project?.id, job?.status]);

  async function action(name: string, fn: () => Promise<void>) {
    if (busy) return; setBusy(name); setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "操作未完成，请重试。"); } finally { setBusy(""); }
  }
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { setError("图片不能超过20MB。"); return; }
    await action("upload", async () => { const a = await samplesApi.upload(file); change({ asset_id: a.id }); await persist(); });
  }
  async function openCanvas() {
    await action("canvas", async () => { const p = await persist(); const result = await samplesApi.canvas(p.id); window.location.assign(result.url); });
  }
  async function prepare() {
    if (!draftRef.current.asset_id || !draftRef.current.title.trim()) { setError("请先上传商品图片并填写商品标题。"); return; }
    await action("quote", async () => { const p = await persist(); setQuote(await samplesApi.quote(p.id)); });
  }
  async function confirm() {
    if (!quote || !project) return;
    await action("run", async () => {
      try { const j = await samplesApi.run(project.id, quote); setJob(j); setQuote(null); setView("workflow"); }
      catch (e) { const p = await samplesApi.project(project.id); if (p.latest_job_id) { const j = await samplesApi.job(p.latest_job_id); if (j.quote_id === quote.id) { setJob(j); setQuote(null); setView("workflow"); return; } } throw e; }
    });
  }
  function toggle(id: string) {
    if (running || busy) return;
    const ids = draft.template_ids;
    if (ids.includes(id)) { if (ids.length > 1) change({ template_ids: ids.filter(x => x !== id) }); }
    else if (ids.length < 4) change({ template_ids: [...ids, id] });
    else setError("一次最多制作4张。你可以先取消一个样板，再加入新的。");
  }

  return <div className={styles.studio}>
    <div className={styles.breadcrumb}><Link href="/#bestsellers">← 首页样板</Link><span>/</span><Link href="/bestsellers">我的模板项目</Link><span className={styles.saveStatus} role="status">{saved || "商品资料会自动保存"}</span></div>
    <header className={styles.studioHead}><div><span className={styles.eyebrow}>MAKE IT YOURS</span><h1>{preview.title}</h1><p>参考好版式，把主角换成你的商品。</p></div><div className={styles.tabs} aria-label="查看方式"><button onClick={() => setView("template")} aria-pressed={view === "template"}>模板详情</button><button disabled={!!busy || !loaded} onClick={() => void openCanvas()}>制作工作流 ↗</button></div></header>
    {error && <div className={styles.error} role="alert">{error}<button onClick={() => setError("")} aria-label="收起提示">×</button></div>}
    {!loaded ? <div className={styles.empty}>{error ? "无法恢复此项目。请返回项目列表，输入内容不会被覆盖。" : "正在恢复项目…"}</div> : <>
      <div className={styles.steps} aria-label="制作步骤">{["选择样板", "填写商品", "确认费用", "预览与下载"].map((s, i) => <div key={s} className={(i === 0 || (i === 1 && draft.asset_id) || (i === 2 && job) || (i === 3 && job?.status === "completed")) ? styles.stepDone : ""}><span>{i + 1}</span>{s}{i < 3 && <b>→</b>}</div>)}</div>
      {view === "workflow" && <div className={styles.workflow} aria-label="样板制作工作流">
        <div className={styles.flowNode}><span>01 · 商品输入</span><h3>{draft.title || "你的商品"}</h3>{draft.asset_id ? <Picture src={samplesApi.assetUrl(draft.asset_id)} alt="上传的商品" /> : <p>在下方上传商品图</p>}<small>统一商品与真实卖点</small></div>
        <div className={styles.connector}>→</div><div className={styles.flowNode}><span>02 · 样板分支</span><h3>{draft.template_ids.length} 个版式</h3><div className={styles.flowThumbs}>{draft.template_ids.map(id => { const t = catalog.find(t => t.id === id)!; return <Picture key={id} src={t.image} alt={t.title} />; })}</div><small>每个版式独立生成</small></div>
        <div className={styles.connector}>→</div><div className={styles.flowNode}><span>03 · AI 制作</span><h3>{job ? statusText(job.status) : quote ? "等待费用确认" : "准备制作"}</h3><p>{job ? `${job.branches.filter(b => b.status === "completed").length} / ${job.branches.length} 张已完成` : "确认费用后才会运行"}</p><small>失败分支可单独重试</small></div>
        <div className={styles.connector}>→</div><div className={styles.flowNode}><span>04 · 人工预览</span><h3>核对后下载</h3><p>检查商品外形、颜色、配件与文字。</p><small>文案可免费重新排版</small></div>
      </div>}
      <div className={styles.editor}>
        <section className={styles.reference}><div className={styles.panelHeading}><h2>版式参考</h2><span>{preview.group === "banner" ? "横幅模板" : "商品卖点模板"}</span></div><Picture src={preview.image} alt={preview.title} className={styles.referenceImage} /><p className={styles.muted}>仅参考构图与风格。AI仍可能误生成配件或细节，成图须与实物核对。</p><a href={preview.image} target="_blank" rel="noreferrer" className={styles.textLink}>查看原图 ↗</a></section>
        <section className={styles.formPanel}><div className={styles.panelHeading}><h2>换成你的商品</h2><span>已选 {draft.template_ids.length} 个样板</span></div>
          <fieldset disabled={!!busy || running} className={styles.fields}>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            <button className={styles.upload} onClick={() => fileRef.current?.click()}>{draft.asset_id ? <><Picture src={samplesApi.assetUrl(draft.asset_id)} alt="你的商品图" /><span>替换商品图片</span></> : <><strong>＋ 上传商品图片</strong><span>JPG / PNG / WebP · 最大20MB</span></>}</button>
            <div className={styles.twoFields}><label><span>商品标题 <em>*</em></span><input value={draft.title} maxLength={60} placeholder="例如：海龟系列充气桨板" onChange={e => change({ title: e.target.value })} /></label><label>品牌名称<input value={draft.brand} maxLength={30} placeholder="填写你自己的品牌" onChange={e => change({ brand: e.target.value })} /></label></div>
            <label>真实卖点与规格<textarea rows={3} maxLength={240} value={draft.selling_points} placeholder="例如：加宽防滑甲板、可拆卸尾鳍；尺寸和承重请填写已核实的数据" onChange={e => change({ selling_points: e.target.value })} /><small>这些文字由程序排版，保留你填写的文字和数字。</small></label>
            <div className={styles.twoFields}><label>输出比例<select value={draft.ratio} onChange={e => change({ ratio: e.target.value as Draft["ratio"] })}><option value="banner">横幅 · 约2.44:1</option><option value="square">方图 · 1:1</option><option value="portrait">竖图 · 4:5</option></select></label><label>视觉补充<input value={draft.notes} maxLength={1000} placeholder="例如：清透海水、清爽夏日" onChange={e => change({ notes: e.target.value })} /></label></div>
          </fieldset>
          <div className={styles.formFoot}><span>{provider?.configured ? `参考费用 ¥${provider.unit_cost.toFixed(2)} / 张` : provider ? "当前模型暂不可用，商品资料可以保存" : "正在核对图像模型配置"}</span><button className={styles.textLink} disabled={!!busy || running} onClick={() => void action("save", async () => { await persist(); })}>保存项目</button></div>
          <button className={styles.primary} disabled={!!busy || running} onClick={() => void prepare()}>{busy === "upload" ? "正在上传…" : running ? "正在制作，项目已保存…" : busy ? "正在保存与核对…" : `查看费用，制作 ${draft.template_ids.length} 张`}</button>
        </section>
      </div>
      <section className={styles.selection}><div className={styles.panelHeading}><div><h2>再选几张，一起制作</h2><p>一次最多4张，共用同一份商品资料。也可以只做当前这一张。</p></div><span>{draft.template_ids.length} / 4</span></div><div className={styles.picker}>{catalog.map(t => <div key={t.id} className={draft.template_ids.includes(t.id) ? styles.picked : ""}><button className={styles.thumbButton} onClick={() => setPreviewId(t.id)} aria-label={`预览：${t.title}`}><Picture src={t.image} alt={t.title} /></button><label><input type="checkbox" checked={draft.template_ids.includes(t.id)} disabled={running || !!busy} onChange={() => toggle(t.id)} /><span>{t.title}</span></label></div>)}</div></section>
      {job && <section className={styles.results} id="sample-results"><div className={styles.panelHeading}><div><h2>制作结果 <span className={styles.resultStatus}>{statusText(job.status)}</span></h2><p>请核对商品结构、外观与真实信息，再用于商品页面。</p></div>{job.branches.some(b => b.status === "completed") && <a className={styles.secondary} href={samplesApi.downloadUrl(job.id)}>打包下载 PNG ↓</a>}</div>
        {disconnected && <div className={styles.error}>暂时连不上服务，任务可能仍在进行。<button onClick={() => { setDisconnected(false); setReconnect(x => x + 1); }}>重新连接</button></div>}
        <div className={styles.resultGrid}>{job.branches.map(b => <article key={b.template_id} className={styles.resultCard}><h3>{catalog.find(t => t.id === b.template_id)?.title}</h3>{b.result_url ? <a href={`${b.result_url}?v=${job.updated_at}`} target="_blank" rel="noreferrer"><Picture src={`${b.result_url}?v=${job.updated_at}`} alt="生成结果，点击放大" /></a> : <div className={styles.resultPlaceholder}>{statusText(b.status)}</div>}<p>{b.error || (b.status === "completed" ? `${b.width} × ${b.height} · 点击图片放大` : "已保存任务，可离开页面稍后查看")}</p>{["failed", "interrupted"].includes(b.status) && !running && <button className={styles.secondary} disabled={!!busy} onClick={() => { change({ template_ids: [b.template_id] }); void prepare(); }}>只重试这张 · 重新报价</button>}</article>)}</div>
        {!running && job.branches.some(b => b.status === "completed") && <div className={styles.textEdit}><p>想调整标题或卖点？修改上方文字后，免费更新排版，无需重新生成商品图。</p><button className={styles.secondary} disabled={!!busy || !draft.title.trim()} onClick={() => void action("text", async () => { await persist(); setJob(await samplesApi.text(job.id, draftRef.current)); })}>更新文案排版</button></div>}
        {pastJobs.length > 1 && <details className={styles.history}><summary>查看这个项目的 {pastJobs.length} 次制作记录</summary>{pastJobs.map(j => <button key={j.id} disabled={running || !!busy} onClick={() => void action("history", async () => { setJob(await samplesApi.job(j.id)); })}>{new Date(j.updated_at * 1000).toLocaleString("zh-CN")} · {statusText(j.status)}</button>)}</details>}
      </section>}
    </>}
    {quote && <QuoteDialog quote={quote} busy={busy === "run"} error={error} onClose={() => setQuote(null)} onConfirm={() => void confirm()} />}
  </div>;
}
