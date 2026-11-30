/* Only the public A+ shell/renderer and its own production chunks are stored here.
   Uploaded pictures and operator drafts remain in the editor's existing IndexedDB. */
const ROOT_PATH = "/aplus";
const SCENE_PATH = "/aplus-editor/paddle-scene.html";
const PRODUCT_PATH = "/aplus-editor/product.webp";
const INDEX_CACHE = "youxiang-aplus-preview-index-v1";
const BUILD_PREFIX = "youxiang-aplus-preview-files-v1-";
const INDEX_KEY = new URL("/aplus-preview-cache-index",self.location.origin).href;
const CHUNK_PATH = /^\/_next\/static\/(?:[\w~@.-]+\/)*[\w~@.-]+\.(?:js|css)$/;
let updating;
let lastUpdate = 0;

function publicUrl(path) {return new URL(path,self.location.origin).href;}
function offlineResponse(response) {
  // Strip the cached response's canonical URL. In particular, the iframe keeps
  // its current frameId/session query and Next retains ?site=…&preview=….
  return new Response(response.body,{status:response.status,headers:response.headers});
}
async function currentBuilds() {
  const index=await caches.open(INDEX_CACHE);
  const record=await index.match(INDEX_KEY);
  return record?record.json():[];
}
async function fetchPublic(path,kind) {
  const response=await fetch(publicUrl(path),{cache:"no-store",credentials:"omit",redirect:"error"});
  const type=response.headers.get("Content-Type")||"";
  if(!response.ok || !type.match(kind))throw new Error("A+ resource unavailable");
  return response;
}
function chunkPaths(html) {
  // The prerendered shell lists scripts in tags and streamed manifest strings.
  const found=html.match(/\/_next\/static\/(?:[\w~@.-]+\/)*[\w~@.-]+\.(?:js|css)\b/g)||[];
  return [...new Set(found.filter(path=>CHUNK_PATH.test(path)))];
}
async function syncBuild() {
  const shell=await fetchPublic(ROOT_PATH,/text\/html/i);
  const markup=await shell.clone().text();
  const chunks=chunkPaths(markup);
  if(!chunks.some(path=>path.endsWith(".js")))throw new Error("Missing A+ client chunks");
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(markup)));
  const id=BUILD_PREFIX+Array.from(hash.slice(0,10),v=>v.toString(16).padStart(2,"0")).join("");
  const builds=await currentBuilds();
  if(builds[0]===id){lastUpdate=Date.now();return;}
  const cache=await caches.open(id);
  const files=[...chunks,SCENE_PATH,PRODUCT_PATH];
  // Promote the new shell only when every referenced chunk and the renderer are
  // available. An interrupted deployment keeps the previous complete build.
  try{
    await Promise.all(files.map(async path=>{
      let response;
      if(CHUNK_PATH.test(path)){
        for(const prior of builds){
          response=await (await caches.open(prior)).match(publicUrl(path));
          if(response)break;
        }
      }
      const type=path.endsWith(".js")?/javascript|ecmascript/i:path.endsWith(".css")?/text\/css/i:path===SCENE_PATH?/text\/html/i:/image\/webp/i;
      await cache.put(publicUrl(path),response||await fetchPublic(path,type));
    }));
    await cache.put(publicUrl(ROOT_PATH),shell);
  }catch(error){if(!builds.includes(id))await caches.delete(id);throw error;}
  const keep=[id,...builds.filter(key=>key!==id)].slice(0,2);
  await (await caches.open(INDEX_CACHE)).put(INDEX_KEY,new Response(JSON.stringify(keep),{headers:{"Content-Type":"application/json"}}));
  // Keep the preceding build for tabs still using its immutable JS/CSS.
  const victims=(await caches.keys()).filter(key=>key.startsWith(BUILD_PREFIX)&&!keep.includes(key));
  await Promise.all(victims.map(key=>caches.delete(key)));
  lastUpdate=Date.now();
}
function warm(force=false) {
  if(!force&&Date.now()-lastUpdate<30000)return Promise.resolve();
  if(!updating)updating=syncBuild().finally(()=>{updating=undefined;});
  return updating;
}
async function cached(path) {
  for(const key of await currentBuilds()){
    const hit=await (await caches.open(key)).match(publicUrl(path));
    if(hit)return offlineResponse(hit);
  }
  return null;
}
self.addEventListener("install",event=>{
  event.waitUntil(warm(true).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("message",event=>{
  if(event.data?.type!=="youxiang:aplus:warm"||!event.source?.url)return;
  const url=new URL(event.source.url);
  if(url.origin===self.location.origin&&[ROOT_PATH,ROOT_PATH+"/"].includes(url.pathname))
    event.waitUntil(warm().catch(()=>{}));
});
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==self.location.origin)return;
  const path=url.pathname;
  if (/^\/bestsellers\/\d{2}_banner\.jpg$/.test(path) && !url.search) {
    // Keep public templates already viewed in this editor available as preview layers.
    event.respondWith((async()=>{
      let online;
      try {
        online=await fetch(request);
        if(online.ok && /image\/jpeg/i.test(online.headers.get("Content-Type") || "")) {
          const copy=online.clone();
          await caches.open("youxiang-aplus-template-images-v1").then(c=>c.put(url.href,copy)).catch(()=>{});
        }
        if(online.status < 500)return online;
      }catch{/* use a previously viewed public template */}
      const store=await caches.open("youxiang-aplus-template-images-v1");
      return (await store.match(url.href)) || online || Response.error();
    })());
    return;
  }
  const app=path===ROOT_PATH||path===ROOT_PATH+"/";
  const html=app && request.mode==="navigate";
  // RSC requests are never cached. Let the Next router hard-navigate when the
  // origin is down so the locally stored HTML can mount the same draft URL.
  const flight=app && request.headers.get("RSC")==="1";
  const scene=path===SCENE_PATH,product=path===PRODUCT_PATH,chunk=CHUNK_PATH.test(path);
  if(!html&&!flight&&!scene&&!product&&!chunk)return;
  if(html)event.waitUntil(warm().catch(()=>{}));
  event.respondWith((async()=>{
    let online;
    try{online=await fetch(request);if(online.ok||online.status<500&&!(chunk&&online.status===404))return online;}catch{/* use the last complete deployment */}
    const backup=await cached(html||flight?ROOT_PATH:path);
    return backup||online||Response.error();
  })());
});
