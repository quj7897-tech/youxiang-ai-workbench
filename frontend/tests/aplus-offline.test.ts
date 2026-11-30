import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";

const worker=readFileSync(new URL("../public/aplus-preview-sw.js",import.meta.url),"utf8");
const origin="http://localhost:3003";
type Key=string|Request;
const absolute=(key:Key)=>typeof key==="string"?key:key.url;
function runtime(){
  const storage=new Map<string,Map<string,Response>>();
  const caches={
    open:async(name:string)=>{
      if(!storage.has(name))storage.set(name,new Map());
      const entries=storage.get(name)!;
      return {match:async(k:Key)=>entries.get(absolute(k))?.clone(),put:async(k:Key,v:Response)=>{entries.set(absolute(k),v.clone());}};
    },
    keys:async()=>Array.from(storage.keys()),delete:async(k:string)=>storage.delete(k),
  };
  let build="a",offline=false,missingCss=false;
  async function fetch(key:Key) {
    if(offline)throw Error("offline");
    const {pathname}=new URL(absolute(key));
    if(pathname==="/aplus")return new Response('<script src="/_next/static/chunks/'+build+'.js"></script><link href="/_next/static/chunks/'+build+'.css">',{headers:{"Content-Type":"text/html"}});
    if(pathname.endsWith(".js"))return new Response(build,{headers:{"Content-Type":"text/javascript"}});
    if(pathname.endsWith(".css")&&!missingCss)return new Response("body{}",{headers:{"Content-Type":"text/css"}});
    if(pathname.endsWith(".html"))return new Response("scene",{headers:{"Content-Type":"text/html"}});
    if(pathname.endsWith(".webp"))return new Response("product",{headers:{"Content-Type":"image/webp"}});
    if(pathname==="/bestsellers/01_banner.jpg")return new Response("template",{headers:{"Content-Type":"image/jpeg"}});
    return new Response("missing",{status:404});
  }
  const handlers:Record<string,(e:unknown)=>void>={};
  const scope={location:new URL(origin),addEventListener:(k:string,cb:(x:unknown)=>void)=>handlers[k]=cb,clients:{claim:async()=>{}},skipWaiting:async()=>{}};
  const box={self:scope,caches,fetch,crypto:webcrypto,URL,Response,TextEncoder,Date,Set};
  runInNewContext(worker,box);
  async function install(){
    let result:Promise<void>|undefined;
    handlers.install({waitUntil:(p:Promise<void>)=>{result=p;}});
    return result;
  }
  async function request(path:string,mode="navigate",method="GET",rsc=false){
    let response:Promise<Response>|undefined;
    handlers.fetch({request:{url:origin+path,mode,method,headers:new Headers(rsc?{"RSC":"1"}:{})},
      waitUntil:()=>{},respondWith:(p:Promise<Response>)=>{response=p;}});
    return response;
  }
  return {install,request,storage,setOffline:(v:boolean)=>{offline=v;},setBuild:(v:string,missing=false)=>{build=v;missingCss=missing;}};
}
describe("A+ 静态离线预览",()=>{
  it("失去本地连接后仍能按带参数的地址加载页面、场景及已缓存的构建资源",async()=>{
    const app=runtime();await app.install();app.setOffline(true);
    expect(await (await app.request("/aplus?site=amazon&preview=detail"))?.text()).toContain("a.js");
    expect(await (await app.request("/aplus-editor/paddle-scene.html?frameId=x&sceneSession=y"))?.text()).toBe("scene");
    expect(await (await app.request("/_next/static/chunks/a.js","cors"))?.text()).toBe("a");
    expect(await (await app.request("/aplus?_rsc=abc","cors","GET",true))?.text()).toContain("a.js");
    for(const path of ["/api/aplus","/api/assets/photo","/sets","/bestsellers/some-user.jpg"])
      expect(await app.request(path)).toBeUndefined();
    expect(await app.request("/api/aplus","cors","POST")).toBeUndefined();
    const keys=[...app.storage.values()].flatMap(m=>[...m.keys()]);
    expect(keys.every(url=>!url.includes("?")&&!url.includes("/api/"))).toBe(true);
  });
  it("keeps a previously viewed public A+ template usable offline without storing uploads",async()=>{
    const app=runtime();await app.install();
    await app.request("/bestsellers/01_banner.jpg","cors");
    app.setOffline(true);
    expect(await (await app.request("/bestsellers/01_banner.jpg","cors"))?.text()).toBe("template");
    expect(await app.request("/api/asset-groups/group/images/0","cors")).toBeUndefined();
  });
  it("新部署资源未就绪时保留旧壳，更新成功后保留上一版文件",async()=>{
    const app=runtime();await app.install();app.setBuild("b",true);
    await expect(app.install()).rejects.toThrow();
    app.setOffline(true);
    expect(await (await app.request("/aplus"))?.text()).toContain("a.js");
    app.setOffline(false);app.setBuild("b");await app.install();app.setOffline(true);
    expect(await (await app.request("/aplus"))?.text()).toContain("b.js");
    expect(await (await app.request("/_next/static/chunks/a.js","cors"))?.text()).toBe("a");
  });
});
