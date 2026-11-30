"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import FrameMaterials from "./FrameMaterials";
import { resolveComposition } from "./resolve-composition";
import SharedProducts from "./SharedProducts";
import { generationProduct, materialFile, previewProduct } from "./material-files";
import { api, type AplusJob } from "@/lib/api";
import CanvasPreview from "./CanvasPreview";
import FrameTemplatePicker from "./FrameTemplatePicker";
import FontLibrary from "./FontLibrary";
import { categories, platforms, freshDraft, freshFrame, groupFrames, flattenFrames, loadDraft, saveDraft, sharedFrameProducts, applySharedProductChange, type FrameProduct, type Category, type Draft, type Frame, type Platform } from "./draft";
import "./aplus-workspace.css";

const typeKeys = Object.keys(categories) as Category[];
const siteKeys = Object.keys(platforms) as Platform[];
const selectableSites: Platform[] = ["amazon", "taobao", "ozon"];
const ratios = ["1:1", "3:4", "4:3", "8:5", "16:9", "2.4:1"];
const finished = (s?: string) => s === "FAILED" || s === "COMPLETED";
function frameProducts(frame: Frame, shared: FrameProduct[]) {
  const views = frame.products ?? shared;
  const main = views.find(view => view.role === "主体正面");
  return main && views[0] !== main ? [main, ...views.filter(view => view !== main)] : views;
}

function hasMaterials(frame: Frame, shared: FrameProduct[]) {
  return Boolean(frame.references.length || frame.templateId || frameProducts(frame, shared).length);
}
function frameComposition(category: Category, frame: Frame) {
  const previous = frame.edits || frame.composition !== freshFrame(category).composition ? frame.composition : undefined;
  return resolveComposition({brief: frame.brief, category, templateId: frame.templateId, previous});
}
function isLayoutGuide(frame: Frame) {
  return Boolean(frame.edits?.state.layoutGuide || frame.edits?.state.referenceOnly);
}

function issue(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "userMessage" in error) return String(error.userMessage);
  return error instanceof Error ? error.message : fallback;
}
function invalidate(frame: Frame, title?: string): Frame {
  if (!frame.edits) return frame;
  return { ...frame, edits: {
    mode: frame.edits.mode, thumbnail: "",
    state: title === undefined ? frame.edits.state : { ...frame.edits.state, title },
  } };
}
function useProductUrl(file: File | null) {
  const [current, setCurrent] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const photo = new window.Image();
    photo.onload = () => setCurrent({ file, url });
    photo.src = url;
    return () => { photo.onload = null; URL.revokeObjectURL(url); };
  }, [file]);
  return file && current?.file === file ? current.url : null;
}

// This SHA-256 identifies the actual front photograph used to prepare the sample board.
const calibratedFrontDigest = "4b6874bd26d421443d399714ce8dfd11f21fa0bfefbcbd9946a82af830c56216";
const calibratedFrontBytes = 13110753;
function possibleCalibratedFront(main?:FrameProduct) {
  if (!main?.url || main.mask) return null;
  if (main.file && main.file.size !== calibratedFrontBytes) return null;
  // Data URLs from uploads preserve the original file, including when renamed.
  if (main.url.startsWith("data:") &&
      main.url.length-main.url.indexOf(",")-1 !== 4*Math.ceil(calibratedFrontBytes/3)) return null;
  return main.url;
}

function MaterialCanvas({main, ...props}: Omit<ComponentProps<typeof CanvasPreview>, "sceneSupported"> & {main?:FrameProduct}) {
  const packaged = !main?.mask && main?.id === "sample-sup-1001" && main.url === "/aplus-editor/product.webp";
  const candidate = packaged ? null : possibleCalibratedFront(main);
  const [checked,setChecked] = useState<{url:string;verified:boolean}|null>(null);
  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    async function identify(url:string) {
      try {
        const response = await fetch(url,{signal:controller.signal});
        if (!response.ok) throw new Error();
        const length=response.headers.get("Content-Length");
        let verified=false;
        if (length===null || Number(length)===calibratedFrontBytes) {
          const bytes=await response.arrayBuffer();
          if(bytes.byteLength===calibratedFrontBytes){
            const digest=await crypto.subtle.digest("SHA-256",bytes);
            verified=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("")===calibratedFrontDigest;
          }
        } else {
          await response.body?.cancel();
        }
        if (!controller.signal.aborted) setChecked({url,verified});
      } catch {
        if (!controller.signal.aborted) setChecked({url,verified:false});
      }
    }
    void identify(candidate);
    return () => controller.abort();
  }, [candidate]);
  if (candidate && checked?.url!==candidate) return <div className="yx-aplus-page" role="status">正在核对当前选中的板面素材…</div>;
  return <CanvasPreview {...props} sceneSupported={packaged || !!(candidate && checked?.verified)}/>;
}

// All A+ work views use the same client page and the same site draft.
const viewScroll = new Map<string, number>();
function currentView() {
  return window.location.pathname + window.location.search;
}
function scrollKey() {
  return window.history.state?.aplusEntry || currentView();
}
function navigateView(url: string, returning = false) {
  const origin = currentView();
  if (origin === url) return;
  viewScroll.set(scrollKey(), window.scrollY);
  if (returning && window.history.state?.aplusOrigin === url) {
    window.history.back();
    return;
  }
  const entry = { aplusEntry: crypto.randomUUID(), aplusOrigin: returning ? null : origin };
  if (returning) window.history.replaceState(entry, "", url);
  else window.history.pushState(entry, "", url);
}
function useViewScroll(query: string, ready: boolean) {
  useLayoutEffect(() => {
    if (!ready) return;
    const key = scrollKey();
    const top = viewScroll.get(key);
    if (top !== undefined || window.history.state?.aplusEntry) window.scrollTo(0, top ?? 0);
    function save() { viewScroll.set(key, window.scrollY); }
    window.addEventListener("scroll", save, {passive: true});
    return () => window.removeEventListener("scroll", save);
  }, [query, ready]);
}
function ViewLink({href, returning, ...props}: Omit<ComponentProps<"a">, "href"> & {href:string;returning?:boolean}) {
  return <a {...props} href={href} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigateView(href, returning);
  }}/>;
}

function PlatformSelector() {
  useViewScroll("", true);
  return <div className="yx-aplus-page">
    <header className="yx-aplus-header"><h1>A+ 详情页</h1><p>选择销售站点，制作商品详情图。</p></header>
    <section aria-labelledby="platform-label" className="yx-aplus-panel">
      <h2 id="platform-label">选择站点</h2>
      <div className="yx-aplus-platforms">{selectableSites.map(site =>
        <ViewLink href={"/aplus?site=" + site} key={site} className="yx-aplus-platform-card">
          <span className="yx-aplus-platform-en">{platforms[site][1]}</span>
          <span className="yx-aplus-platform-name">{platforms[site][0]}<span aria-hidden="true">↗</span></span>
        </ViewLink>)}
      </div>
    </section>
  </div>;
}

function Results({ job }: { job: AplusJob }) {
  const names: Record<string, string> = { PENDING: "排队中", GENERATING: "生成中", PROCESSING: "处理中", RUNNING: "处理中", COMPLETED: "已完成", FAILED: "失败" };
  const modes: Record<string, string> = { canvas: "已确认画布", model: "模型生成", mock: "本地模拟" };
  return <section className="yx-aplus-panel" aria-label="最近一次生成结果">
    <div className="yx-aplus-heading-row"><h2>最近一次生成结果</h2><span role="status">{names[job.status] || job.status} · {job.images.filter(i => i.status === "COMPLETED").length}/{job.images.length}</span></div>
    <div className="yx-aplus-result-grid">{job.images.map(img => {
      const mode = (img as typeof img & { render_mode?: string }).render_mode;
      return <article key={img.order} className="yx-aplus-result"><strong>{img.name}</strong><small>{[names[img.status] || img.status, mode ? modes[mode] : null].filter(Boolean).join(" · ")}</small>
        {img.result_url && <><Image unoptimized width={720} height={450} alt={img.name} src={img.result_url}/><a href={img.result_url} download>下载图片</a></>}
        {img.error && <p role="alert">{img.error}</p>}</article>;
    })}</div>
  </section>;
}

function Workspace({ site }: { site: Platform }) {
  const params = useSearchParams();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [frameIds, setFrameIds] = useState<Partial<Record<Category, string>>>({});
  const [skuPending, setSkuPending] = useState(false);
  const [framePending, setFramePending] = useState(false);
  const [sending, setSending] = useState(false);
  const [polling, setPolling] = useState(false);
  const [job, setJob] = useState<AplusJob | null>(null);
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [retry, setRetry] = useState(0);
  const mounted = useRef(true);
  const submission = useRef(false);
  const fileUrl = useProductUrl(draft?.file || null);
  const siteUrl = "/aplus?site=" + site;
  const isOverview = params.get("overview") === "1";
  const editType = typeKeys.find(type => type === params.get("edit"));
  const previewKey = params.get("preview");
  const previewType = typeKeys.find(t => t === previewKey);
  useViewScroll(params.toString(), draft !== null);
  const shared = draft ? sharedFrameProducts(draft, fileUrl) : [];

  useEffect(() => {
    mounted.current = true;
    let active = true;
    loadDraft(site).then(d => { if (active) setDraft(d); }).catch(() => {
      if (active) { setDraft(freshDraft()); setStorageError("此浏览器暂时无法保存草稿，当前修改保留在本次打开期间。"); }
    });
    return () => { active = false; mounted.current = false; };
  }, [site]);
  useEffect(() => {
    if (!draft) return;
    saveDraft(site, draft).catch(() => {
      if (mounted.current) setStorageError("草稿未能保存到此设备。请保留当前页面或导出已确认的画面。");
    });
  }, [draft, site]);
  const jobId = draft?.jobId;
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    async function poll(id: string) {
      setPolling(true);
      try {
        for (let attempt = 0; attempt < 900 && active; attempt++) {
          const next = await api.getAplus(id);
          if (!active) return;
          setJob(next);
          if (finished(next.status)) return;
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        if (active) setError("查询生成进度超时，可重新查询。");
      } catch (e) { if (active) setError(issue(e, "暂时无法获取任务进度。")); }
      finally { if (active) setPolling(false); }
    }
    void poll(jobId);
    return () => { active = false; };
  }, [jobId, retry]);

  const update = useCallback((change: (old: Draft) => Draft) => setDraft(old => old && change(old)), []);
  function changeSources(patch: Partial<Draft>) {
    setError("");
    update(d => applySharedProductChange(d,patch));
  }
  function modifyFrame(key: Category, id:string, changes: Partial<Frame>) {
    update(d => {
      const group = groupFrames(d,key).map(f => {
        if (f.id !== id) return f;
        const updated = {...invalidate(f, changes.title), ...changes};
        if (changes.brief !== undefined || changes.templateId !== undefined) {
          if (frameComposition(key, updated) !== frameComposition(key, f)) updated.edits = null;
        }
        if (changes.products !== undefined) {
          const before = frameProducts(f, shared)[0]?.id;
          const after = frameProducts(updated, shared)[0]?.id;
          if (before !== after) updated.edits = null;
        }
        return updated;
      });
      return { ...d, frames: { ...d.frames, [key]: group } };
    });
  }
  function enterCategory(key: Category) {
    if (!draft) return;
    const frames = groupFrames(draft, key);
    if (!draft.order.includes(key)) {
      if (flattenFrames(draft).length + frames.length > 24) {
        setError("整套最多选择 24 张。可先移出一组画面。");
        return;
      }
      update(d => ({...d, order: [...d.order, key], frames: {...d.frames, [key]: frames}}));
    }
    openEditor(key, frames.find(frame => frame.id === frameIds[key]) || frames[0]);
  }
  function addSlide(key:Category) {
    if(!draft)return;
    const group=groupFrames(draft,key);
    if(group.length>=8 || flattenFrames(draft).length>=24)return;
    const frame=freshFrame(key,crypto.randomUUID(),categories[key]+" · 轮播帧 "+(group.length+1));
    update(d=>({...d,frames:{...d.frames,[key]:[...groupFrames(d,key),frame]}}));
    setFrameIds(ids=>({...ids,[key]:frame.id}));
  }
  function moveSlide(key:Category,id:string,step:number) {
    update(d=>{
      const group=[...groupFrames(d,key)], index=group.findIndex(f=>f.id===id);
      if(index<0 || index+step<0 || index+step>=group.length)return d;
      [group[index],group[index+step]]=[group[index+step],group[index]];
      return {...d,frames:{...d.frames,[key]:group}};
    });
  }
  function removeSlide(key:Category,f:Frame) {
    if (!draft || groupFrames(draft,key).length<2) return;
    if ((f.edits || f.references.length || f.products?.length || f.brief || f.templateId) && !window.confirm("移除这张轮播帧和它已保存的设置？"))return;
    update(d=>({...d,frames:{...d.frames,[key]:groupFrames(d,key).filter(fr=>fr.id!==f.id)}}));
  }
  async function submit(plan: ReturnType<typeof flattenFrames>) {
    if (!draft || submission.current || sending || polling || skuPending || framePending || !plan.length) return;
    const stale = plan.find(item => item.frame.edits && !item.frame.edits.render);
    if (stale) {
      setError("「" + (stale.frame.title || categories[stale.type]) + "」的设置已调整。请进入预览重新保存构图后再生成。"); return;
    }
    const missingTypography = plan.find(({frame}) => isLayoutGuide(frame) && frame.fontDesign && (!frame.edits?.modelGuide || !frame.edits?.textOverlay));
    if (missingTypography) {
      setError("「" + (missingTypography.frame.title || categories[missingTypography.type]) + "」的文字尚未保存完整，请重新预览并保存构图。"); return;
    }
    const missing = plan.find(({frame}) => !frame.edits?.render && !hasMaterials(frame, shared));
    if (missing) {
      setError("请为「" + missing.frame.title + "」添加参考图、风格模板或产品图。"); return;
    }
    submission.current = true; setSending(true); setError("");
    try {
      const files = new Map<string, Promise<File>>();
      function load(asset: {id: string; name: string; url: string; file?:File}) {
        let result = files.get(asset.id);
        if (!result) { result = materialFile({name:asset.name,url:asset.url,file:asset.file}); files.set(asset.id, result); }
        return result;
      }
      const modulePlan = await Promise.all(plan.map(async ({type, frame, index}) => ({
        type, groupId: type, frameIndex: index,
        title: isLayoutGuide(frame) && typeof frame.edits?.state.title === "string" ? frame.edits.state.title : frame.title.trim(),
        styleTemplateId: frame.templateId,
        layoutGuide: isLayoutGuide(frame) && frame.edits?.render
          ? new File([frame.edits.modelGuide || frame.edits.render], frame.id+"-layout.png", {type:"image/png"}) : undefined,
        fontOverlay: isLayoutGuide(frame) && frame.edits?.textOverlay
          ? new File([frame.edits.textOverlay], frame.id+"-text.png", {type:"image/png"}) : undefined,
        brief: frame.brief.trim(), composition:frameComposition(type, frame), ratio:frame.ratio || draft.ratio,
        products: await Promise.all(frameProducts(frame, shared).map(product=>generationProduct(product,load))),
        references: await Promise.all(frame.references.map(async ref=>({
          file: await load(ref),
        }))),
      })));
      const previews = plan.map(({frame}) => !isLayoutGuide(frame) && frame.edits?.render
        ? new File([frame.edits.render], frame.id+".png", {type:"image/png"}) : null);
      const created = await api.createAplus(null, {
        platform:site, ratio:draft.ratio, count:plan.length,
        brand:draft.brand.trim()||undefined, title:draft.title.trim()||undefined,
        sellingPoints:draft.sellingPoints.trim()||undefined, modulePlan, previewFiles:previews,
      });
      if (mounted.current) { setJob(created); update(d => ({ ...d, jobId: created.id })); }
      else {
        const latest = await loadDraft(site).catch(() => draft);
        await saveDraft(site, { ...latest, jobId: created.id });
      }
    } catch (e) { if (mounted.current) setError(issue(e, "提交失败，请稍后重试。")); }
    finally { submission.current = false; if (mounted.current) setSending(false); }
  }

  if (!draft) return <div className="yx-aplus-page" role="status">正在读取站点草稿…</div>;
  const busy = sending || polling;
  const current = editing && draft.order.includes(editing) ? editing : draft.order[0];
  const orderedPlan = flattenFrames(draft);
  const indexUrl = isOverview ? siteUrl+"&overview=1" : siteUrl;
  function frameUrl(key:Category, frame:Frame, kind:"preview"|"edit") {
    const query = new URLSearchParams({site, [kind]:key, frame:frame.id});
    if (isOverview) query.set("overview","1");
    if (kind === "preview" && editType) query.set("edit",editType);
    return "/aplus?" + query.toString();
  }
  function openEditor(key:Category, frame:Frame) {
    setEditing(key); setFrameIds(ids=>({...ids,[key]:frame.id})); setError("");
    navigateView(frameUrl(key,frame,"edit"));
  }
  function openPreview(key:Category, frame:Frame) {
    if (!hasMaterials(frame, shared) && !frame.edits?.render) {
      if (!editType) openEditor(key,frame);
      setError("请先添加一张参考图、风格模板或产品图。");
      return;
    }
    setError(""); navigateView(frameUrl(key,frame,"preview"));
  }
  const activeType = previewType || editType;
  if (activeType) {
    if (!draft.order.includes(activeType) && !draft.frames[activeType]?.length) {
      return <section className="yx-aplus-panel"><h2>当前站点草稿中没有这张图</h2><ViewLink returning href={indexUrl}>返回 A+ 详情页</ViewLink></section>;
    }
    const group = groupFrames(draft,activeType), frameId = params.get("frame");
    const f = frameId ? group.find(frame => frame.id === frameId) : group[0];
    if (!f) return <section className="yx-aplus-panel"><h2>这张轮播帧已移除</h2><ViewLink returning href={indexUrl}>返回整套</ViewLink></section>;
    const productViews = frameProducts(f,shared).map(previewProduct);
    const main = productViews[0];
    const composition = frameComposition(activeType, f);
    const closePreview = () => {
      const destination = editType ? frameUrl(activeType,f,"edit") : indexUrl;
      navigateView(destination, true);
    };
    if (previewType) return <MaterialCanvas main={main} key={site + f.id} frameId={site + "-" + f.id} categoryLabel={categories[activeType]} title={f.title === categories[activeType] ? "" : f.title}
      productImage={main?.url || null} skuNumber={main?.skuNumber || null}
      ratio={f.ratio || draft.ratio} templateId={f.templateId} referenceUrl={f.references[0]?.url || null}
      products={productViews} references={f.references} brief={f.brief} composition={composition}
      initial={f.edits}
      fontDesign={f.fontDesign}
      onFontDesignChange={value => modifyFrame(activeType,f.id,{fontDesign:value})}
      onSave={edits => {
        modifyFrame(activeType,f.id,{edits:{...edits,state:{...edits.state,layoutGuide:true}},composition});
        setEditing(activeType); setFrameIds(ids=>({...ids,[activeType]:f.id})); closePreview();
      }} onClose={closePreview}/>;
    const change = (patch: Partial<Frame>) => { modifyFrame(activeType,f.id,patch); setError(""); };
    return <div className="yx-aplus-page yx-aplus-editor">
      <header className="yx-aplus-header"><ViewLink returning className="yx-aplus-back" href={indexUrl}>← {isOverview ? "返回整套预览" : "返回 A+ 详情页"}</ViewLink>
        <div className="yx-aplus-heading-row"><div><h1>{categories[activeType]}</h1>
          <p>{platforms[site][0]} · 单张编辑{group.length>1 ? " · 轮播第 "+(group.indexOf(f)+1)+" 帧，共 "+group.length+" 帧" : ""}</p></div>
        </div>
      </header>
      <FrameMaterials key={site+f.id} frame={f} sharedProducts={shared} disabled={busy} onChange={change} onPendingChange={setFramePending}
        templateSlot={<FrameTemplatePicker category={activeType} value={f.templateId} references={f.references}
          onTemplate={templateId=>{ if(templateId!==f.templateId) change({templateId}); }} disabled={busy}/>}/>
      <section className="yx-aplus-panel yx-aplus-edit-fields">
        <h2><label htmlFor="aplus-frame-brief">这张图的生成要求</label></h2>
        <textarea id="aplus-frame-brief" disabled={busy} rows={4} maxLength={Math.max(8000,f.brief.length)} className="yx-aplus-brief" value={f.brief}
          placeholder="例如：参考图1的人物动作和水面，借用模板右侧的大标题排版。使用产品图1的桨板，在右下角放大产品图2的防滑纹理。"
          onChange={e=>change({brief:e.target.value})}/>
        <FontLibrary value={f.fontDesign} onChange={fontDesign=>change({fontDesign})} disabled={busy}/>
      </section>
      {f.edits?.thumbnail && <section className="yx-aplus-panel"><h2>已保存的构图</h2><Image unoptimized src={f.edits.thumbnail} width={720} height={450} className="yx-aplus-saved-image" alt={f.title+"构图预览"}/></section>}
      {error && <p className="yx-aplus-warning" role="alert">{error}</p>}
      {storageError && <p className="yx-aplus-warning" role="status">{storageError}</p>}
      <div className="yx-aplus-editor-footer"><ViewLink returning href={indexUrl} className="yx-aplus-secondary">返回整套</ViewLink>
        {f.edits?.render && <button className="yx-aplus-secondary" disabled={busy || framePending} onClick={()=>void submit([{type:activeType,frame:f,index:group.indexOf(f)}])}>生成这张图</button>}
        <button className="yx-aplus-primary" disabled={busy || framePending} onClick={()=>openPreview(activeType,f)}>下一步 · 预览构图</button></div>
      {job && <Results job={job}/>}
    </div>;
  }
  return <div className="yx-aplus-page">
    <header className="yx-aplus-header">
      <ViewLink returning href={isOverview ? siteUrl : "/aplus"} className="yx-aplus-back">← {isOverview ? "返回编辑" : "选择站点"}</ViewLink>
      <div className="yx-aplus-heading-row">
        <div><h1>{platforms[site][0]} · {isOverview ? "整套预览" : "A+ 详情页"}</h1>
          <p>{isOverview ? "从上到下查看各张构图，点击画面可继续编辑。" : "按展示顺序添加类目，点进每张图上传素材、写下需求。"}</p></div>
        {!isOverview && <button className="yx-aplus-secondary" disabled={!draft.order.length} onClick={() => navigateView(siteUrl + "&overview=1")}>预览整套</button>}
      </div>
    </header>
    {isOverview ? <section className="yx-aplus-overview" aria-label="整套构图预览">
      {draft.order.map(key => { const group=groupFrames(draft,key);return <article className="yx-aplus-panel" key={key}>
        <div className="yx-aplus-heading-row"><h2>{categories[key]}</h2>{group.length>1&&<small>横向轮播 · {group.length} 帧</small>}</div>
        <div className={group.length>1?"yx-aplus-carousel-preview":"yx-aplus-single-preview"} aria-label={categories[key]+"预览"}>
          {group.map((f,i)=><button className="yx-aplus-review-card" key={f.id} onClick={()=>openPreview(key,f)} aria-label={"编辑构图 · "+f.title}>
            {f.edits?.thumbnail ? <Image unoptimized width={720} height={450} className="yx-aplus-overview-image" src={f.edits.thumbnail} alt={f.title+"已保存构图"}/> :
              <span className="yx-aplus-pending">{f.edits ? "构图设置有更新，请重新预览并保存。" : "尚未保存本张构图"}</span>}
            <span className="yx-aplus-review-caption">{f.title||categories[key]}<small>{group.length>1 ? (i+1)+" / "+group.length+" · ":""}编辑构图</small></span>
          </button>)}
        </div>
      </article>; })}
      {!draft.order.length && <ViewLink returning href={siteUrl}>返回选择内容</ViewLink>}
    </section> : <>
      <section className="yx-aplus-panel"><h2>内容提纲</h2>
        <div className="yx-aplus-choices" aria-label="A+ 内容分类">{typeKeys.map(key => <button key={key} type="button" className="yx-aplus-chip" aria-pressed={draft.order.includes(key)}
            disabled={busy} onClick={() => enterCategory(key)}>{draft.order.includes(key) && <span aria-hidden="true">✓ </span>}{categories[key]}</button>)}</div>
      </section>
      <section className="yx-aplus-panel" aria-label="已选画面">
        <div className="yx-aplus-heading-row"><h2>已选画面</h2><span>{draft.order.length} 个分类 · {orderedPlan.length} 张</span></div>
        {!draft.order.length && <p className="yx-aplus-empty">选择上方分类后，画面会按你的选择顺序排列在这里。</p>}
        {draft.order.length > 0 && <div className="yx-aplus-frames">{draft.order.map(key => {
          const group=groupFrames(draft,key), f=group.find(fr=>fr.id===frameIds[key])||group[0], index=group.indexOf(f), expanded = current === key;
          return <article key={key} className="yx-aplus-frame" data-expanded={expanded}>
            <div className="yx-aplus-frame-headline">
              <button type="button" className="yx-aplus-frame-switch" aria-expanded={expanded} onClick={() => setEditing(key)}>
                {f.edits?.thumbnail && <Image unoptimized width={62} height={38} alt="" src={f.edits.thumbnail}/>}
                <span><strong>{categories[key]}</strong><small>{group.length>1?"横向轮播 · "+group.length+" 帧 · ":""}{f.edits?.render ? "已保存构图" : f.edits ? "待重新保存" : "待预览"}</small></span>
              </button>
              <button className="yx-aplus-secondary" disabled={busy || skuPending} onClick={() => openEditor(key,f)} aria-label={categories[key] + " · 编辑这张图"}>编辑这张图</button>
            </div>
            {expanded && <div className="yx-aplus-frame-settings">
              {group.length>1&&<div className="yx-aplus-frame-tabs" role="group" aria-label={categories[key]+"的轮播帧"}>
                {group.map((fr,i)=><button key={fr.id} aria-pressed={f.id===fr.id} onClick={()=>setFrameIds(ids=>({...ids,[key]:fr.id}))}>
                  <small>{i+1} / {group.length}</small>{fr.title||categories[key]}</button>)}
              </div>}
              <p className="yx-aplus-frame-summary">{f.title} · {frameProducts(f,shared).length} 张产品图 · {f.references.length + Number(Boolean(f.templateId))} 张参考图</p>
              <details className="yx-aplus-output-options">
                <summary>输出设置 · {f.ratio || draft.ratio}</summary>
                <div className="yx-aplus-field-row">
                  <label>本张标题<input disabled={busy} maxLength={80} value={f.title} onChange={e=>modifyFrame(key,f.id,{title:e.target.value})}/></label>
                  <label>本张画幅<select disabled={busy} value={f.ratio || ""} onChange={e=>modifyFrame(key,f.id,{ratio:e.target.value || null})}>
                    <option value="">沿用整套 · {draft.ratio}</option>{ratios.map(r=><option key={r}>{r}</option>)}
                  </select></label>
                </div>
              </details>
              {f.edits?.thumbnail && <Image unoptimized width={540} height={338} className="yx-aplus-saved-image" src={f.edits.thumbnail} alt={f.title + "已保存构图"}/>}
              <div className="yx-aplus-frame-actions">
                <button className="yx-aplus-text-button" disabled={busy || skuPending} onClick={()=>openPreview(key,f)}>预览构图</button>
                <button className="yx-aplus-text-button" disabled={busy || skuPending} onClick={() => void submit([{type:key,frame:f,index}])}>仅生成这张</button>
                <button className="yx-aplus-text-button" disabled={busy} onClick={()=>update(d=>({...d,order:d.order.filter(k=>k!==key)}))}>移出提纲</button>
                <button className="yx-aplus-secondary" disabled={busy||group.length>=8||orderedPlan.length>=24} onClick={()=>addSlide(key)}>添加轮播帧</button>
                {group.length>1&&<><button className="yx-aplus-secondary" disabled={busy||!index} onClick={()=>moveSlide(key,f.id,-1)}>本帧左移</button>
                  <button className="yx-aplus-secondary" disabled={busy||index===group.length-1} onClick={()=>moveSlide(key,f.id,1)}>本帧右移</button>
                  <button className="yx-aplus-text-button" disabled={busy} onClick={()=>removeSlide(key,f)}>移除本帧</button></>}
              </div>
              {(group.length>=8||orderedPlan.length>=24)&&<small className="yx-aplus-limit">{group.length>=8?"这个轮播已达到 8 帧。":"整套已达到 24 张。"}</small>}
            </div>}
          </article>;
        })}</div>}
        {draft.order.length>0 && <div className="yx-aplus-generate-row"><button className="yx-aplus-primary" disabled={busy || skuPending} onClick={() => void submit(orderedPlan)}>{sending ? "正在提交…" : polling ? "任务处理中…" : "生成所选 " + orderedPlan.length + " 张"}</button></div>}
      </section>
      <section className="yx-aplus-panel" aria-label="产品素材与基础信息">
        <h2>整套共用商品素材</h2>
        <SharedProducts draft={draft} disabled={busy} onPending={setSkuPending} onChange={changeSources}/>
        <details className="yx-aplus-options"><summary>尺寸与商品信息<span>{draft.ratio}</span></summary>
          <div className="yx-aplus-field-row">
            <label>尺寸比例<select disabled={busy} value={draft.ratio} onChange={e => { const ratio=e.target.value; update(d => {
              const frames={...d.frames};
              for (const key of typeKeys) if (frames[key]) frames[key]=frames[key]!.map(f=>!f.ratio?invalidate(f):f);
              return {...d,ratio,frames};
            }); }}>{ratios.map(r => <option key={r}>{r}</option>)}</select></label>
            <label>品牌<input disabled={busy} value={draft.brand} maxLength={120} onChange={e => update(d => ({...d, brand:e.target.value}))}/></label>
            <label>产品标题<input disabled={busy} value={draft.title} maxLength={180} onChange={e => update(d => ({...d, title:e.target.value}))}/></label>
            <label>卖点<input disabled={busy} placeholder="多个卖点以逗号分隔" value={draft.sellingPoints} maxLength={600} onChange={e => update(d => ({...d, sellingPoints:e.target.value}))}/></label>
          </div>
        </details>
      </section>
    </>}
    {storageError && <p className="yx-aplus-warning" role="status">{storageError}</p>}
    {error && <p className="yx-aplus-warning" role="alert">{error} {jobId && <button className="yx-aplus-text-button" onClick={() => {setError("");setRetry(x=>x+1);}}>重新查询进度</button>}</p>}
    {!isOverview && job && <Results job={job}/>}
  </div>;
}

function Flow() {
  const q=useSearchParams();
  const site = siteKeys.find(k=>k===q.get("site"));
  return site ? <Workspace key={site} site={site}/> : <PlatformSelector/>;
}
export default function AplusPage() {
  return <Suspense fallback={<div className="yx-aplus-page">正在打开 A+ 详情页…</div>}><Flow/></Suspense>;
}
