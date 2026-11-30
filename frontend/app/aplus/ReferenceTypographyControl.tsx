"use client";
import { useEffect, useMemo, useState } from "react";
import type { PreviewReference } from "./previewReferences";
import { readTextPage, refreshTextPage, textPageVersion, rasterTypography, restoreTypeSettings, typographySource, type TextPage, type TextSettings } from "./referenceTypography";

// Requests are shared across canvas views, including React's development remount.
const reads=new Map<string,{url:string;result:Promise<TextPage>}>();
function read(source:PreviewReference) {
  const entry=reads.get(source.id);
  if(entry?.url===source.url)return entry.result;
  const result=readTextPage(source);
  reads.set(source.id,{url:source.url,result});
  result.catch(()=>{if(reads.get(source.id)?.result===result)reads.delete(source.id);});
  if(reads.size>4)reads.delete(reads.keys().next().value!);
  return result;
}
export function useReferenceTypography(brief:string,sources:PreviewReference[],initial:unknown,aspect:number) {
  const requestedId=typographySource(brief,sources)?.id||"";
  const [settings,setSettings]=useState(()=>restoreTypeSettings(initial,requestedId,sources));
  const source=sources.find(r=>r.id===settings.sourceId);
  const [last,setLast]=useState<{url:string;page?:TextPage;error?:string}>();
  const [attempt,setAttempt]=useState(0);
  const currentPage=settings.page?.version===textPageVersion ? settings.page : undefined;
  const page=currentPage || (source&&last?.url===source.url?last.page:undefined);
  const error=source&&last?.url===source.url?last.error:undefined;
  useEffect(()=>{
    if(!source||currentPage)return;
    let active=true;
    read(source).then(value=>{
      if(!active)return;
      setSettings(s=>s.sourceId===source.id&&s.page&&s.page.version!==textPageVersion?refreshTextPage(s,value):s);
      setLast({url:source.url,page:value});
    })
      .catch(e=>{if(active)setLast({url:source.url,error:e instanceof Error?e.message:"文字识别暂不可用。"});});
    return ()=>{active=false;};
  },[source,currentPage,attempt]);
  const [raster,setRaster]=useState<{settings:TextSettings;page:TextPage;aspect:number;image:HTMLCanvasElement|null;error?:string}>();
  useEffect(()=>{
    if(!page?.lines.length)return;
    let active=true;
    rasterTypography(page,settings,aspect)
      .then(image=>{if(active)setRaster({settings,page,aspect,image});})
      .catch(()=>{if(active)setRaster({settings,page,aspect,image:null,error:"参考文案图层绘制失败，请重试。"});});
    return ()=>{active=false;};
  },[aspect,page,settings,attempt]);
  const current=raster?.settings===settings&&raster?.aspect===aspect&&raster?.page===page?raster:undefined;
  const image=current?.image || null;
  const sceneImage=useMemo(()=>image?.toDataURL("image/png")||"",[image]);
  function select(id:string){setSettings(s=>({...s,sourceId:id,page:undefined,edits:{},scale:1,offsetX:0,offsetY:0}));}
  function retry(){if(source)reads.delete(source.id);setLast(undefined);setAttempt(n=>n+1);}
  return {source,sources,page,error:error||current?.error,pending:!!source&&!error&&(!page||(!!page.lines.length&&!current)),
    settings,setSettings,select,retry,image,sceneImage,snapshot:{...settings,page:page||settings.page}};
}
export type ReferenceTypography = ReturnType<typeof useReferenceTypography>;
export function ReferenceTypographyControl({type}:{type:ReferenceTypography}) {
  const [active,setActive]=useState(0);
  if(!type.sources.length)return null;
  const {page,settings,source}=type;
  const ix=Math.min(active,Math.max(0,(page?.lines.length||0)-1)),row=page?.lines[ix];
  const caption=!source?"参考文案":type.error?"文案识别失败":type.pending?"正在提取参考文案…":page?.lines.length?source.label+" · "+page.lines.length+" 行文案":source.label+" · 未识别到文案";
  return <details className="ap-reference-type"><summary>{caption}</summary><div className="ap-type-panel">
    <label>文案参考来源<select value={settings.sourceId} onChange={e=>{type.select(e.target.value);setActive(0);}}>
      <option value="">不使用参考文案</option>{type.sources.map(s=><option key={s.id} value={s.id}>{s.label} · {s.name}</option>)}
    </select></label>
    {type.error&&<p role="alert">{type.error} <button type="button" onClick={type.retry}>重新识别</button></p>}
    {source&&!type.error&&<p role="status">{type.pending?"正在识别并排版…":page?.lines.length?"图层保留原文和各行位置，修改过的文字采用近似字体。":"这张图没有识别到可用文案，可切换到带标题和卖点的参考图。"}</p>}
    {row&&page&&<>
      <label>编辑哪一行<select value={ix} onChange={e=>setActive(Number(e.target.value))}>
        {page.lines.map((r,i)=><option key={i} value={i}>{i+1}. {settings.edits[i]??r.text}</option>)}</select></label>
      <label>本行文字<input value={settings.edits[ix]??row.text} maxLength={200} onChange={e=>{const value=e.target.value;type.setSettings(s=>({...s,edits:{...s.edits,[ix]:value}}));}}/></label>
      <div className="ap-type-adjust">{([["字号比例","scale",.6,1.4],["水平移动","offsetX",-.6,.6],["垂直移动","offsetY",-.6,.6]] as const).map(([name,key,min,max])=>
        <label key={key}>{name}<input type="range" min={min} max={max} step={.01} value={settings[key]} onChange={e=>{const value=Number(e.target.value);type.setSettings(s=>({...s,[key]:value}));}}/></label>)}</div>
      <button type="button" onClick={()=>type.setSettings(s=>({...s,edits:{},scale:1,offsetX:0,offsetY:0}))}>恢复参考图排版</button>
    </>}
  </div></details>;
}
