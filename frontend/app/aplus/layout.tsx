"use client";

import { useEffect, type ReactNode } from "react";

export default function AplusLayout({children}:{children:ReactNode}) {
  useEffect(()=>{
    if(process.env.NODE_ENV !== "production" || !window.isSecureContext || !("serviceWorker" in navigator))return;
    if(!["localhost","127.0.0.1","[::1]"].includes(window.location.hostname))return;
    let present=true;
    const url="/aplus-preview-sw.js";
    navigator.serviceWorker.register(url,{scope:"/aplus",updateViaCache:"none"})
      .then(async()=>{
        const registration=await navigator.serviceWorker.ready;
        if(present && registration.active?.scriptURL===new URL(url,location.origin).href)
          registration.active.postMessage({type:"youxiang:aplus:warm"});
      })
      .catch(()=>{/* Browsers with disabled offline storage can still use the online editor. */});
    return ()=>{present=false;};
  },[]);
  return children;
}
