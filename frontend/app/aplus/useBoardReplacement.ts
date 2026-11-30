"use client";
import { useEffect, useMemo, useState } from "react";
import { boardCleanPlate, boardForeground, detectBoardTarget, type BoardQuad } from "./replacementTarget";
import { projectBoard, savedBoardPlacement, type BoardPlacement } from "./boardProjection";
import { replacementTexture } from "./replacementTexture";

export function useBoardReplacement(enabled:boolean, photo:HTMLImageElement|undefined, main:HTMLImageElement|undefined,
  calibrated:boolean, confirmedAlpha:boolean, referenceId:string, productId:string, saved:unknown) {
  const [prepared,setPrepared]=useState<{source:HTMLImageElement;calibrated:boolean;confirmedAlpha:boolean;texture:HTMLCanvasElement|null}>();
  useEffect(()=>{
    if(!enabled||!main)return;
    let active=true;
    void replacementTexture(main,calibrated,confirmedAlpha).catch(()=>null).then(texture=>{
      if(active)setPrepared({source:main,calibrated,confirmedAlpha,texture});
    });
    return ()=>{active=false;};
  },[enabled,main,calibrated,confirmedAlpha]);
  const texture=prepared?.source===main && prepared?.calibrated===calibrated && prepared.confirmedAlpha===confirmedAlpha ? prepared?.texture : undefined;
  const detected=useMemo(()=>enabled&&photo?detectBoardTarget(photo):null,[enabled,photo]);
  const existing=savedBoardPlacement(saved,referenceId,productId);
  const quad:BoardQuad|null=existing?.quad || detected;
  const reversed=existing?.reversed??false;
  // Keep the foreground and original-board cleanup anchored to the photograph
  // while the operator moves or resizes the replacement under the person's feet.
  const anchor=detected||quad;
  const layers=useMemo(()=>enabled&&photo&&anchor ? {
    clean:boardCleanPlate(photo,anchor),foreground:boardForeground(photo,anchor),
  }:null,[enabled,photo,anchor]);
  const composite=useMemo(()=>enabled&&photo&&texture&&quad&&layers?
    projectBoard(photo,texture,quad,reversed,layers.clean,layers.foreground):null,
    [enabled,photo,texture,quad,reversed,layers]);
  const placement:BoardPlacement|undefined=quad?{referenceId,productId,quad,reversed}:undefined;
  return {quad,texture,composite,placement,restoredOcclusion:!!layers?.clean && !!layers.foreground};
}
