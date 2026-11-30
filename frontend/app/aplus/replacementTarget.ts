// Points are in reference-image coordinates so cropping the canvas never moves the
// target relative to the photograph. Clockwise from the far edge at the left end.
export type BoardPoint = { x: number; y: number };
export type BoardQuad = [BoardPoint, BoardPoint, BoardPoint, BoardPoint];

type Pixels = { width: number; height: number; data: Uint8ClampedArray };
const signature = [
  "89bed1","91c6d8","686e6f","89b3c2","92a9b1","779fb3","357a87","328492","919495","2c8492","277d8c","20778a",
  "648081","798e8d","816754","6c8a88","668485","627d7d","5b6651","51604e","42493b","697368","889181","79847b",
].map(hex => [0,2,4].map(i => parseInt(hex.slice(i,i+2),16)));
const referenceHeight = 666.5;
const calibratedQuad: BoardQuad = [[178,430],[944,531],[902,608],[140,484]]
  .map(([x,y]) => ({x:x/1000,y:y/referenceHeight})) as BoardQuad;

function surface(width:number,height:number) {
  const canvas=document.createElement("canvas");
  canvas.width=width; canvas.height=height;
  return canvas;
}
function sample(img:HTMLImageElement,width:number,height:number) {
  const canvas=surface(width,height);
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx) return null;
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(img,0,0,width,height);
  return ctx.getImageData(0,0,width,height);
}

export function matchesHarborBoard(image:Pixels,aspect:number):boolean {
  if(Math.abs(aspect-2000/1333)>.006) return false;
  const {data,width,height}=image;
  if(width<60 || height<40) return false;
  let squared=0, excessive=0, darkerThanWater=0;
  for(let i=0;i<24;i++){
    const x=(i%6+.5)*width/6, y=(Math.floor(i/6)+.5)*height/4;
    const dx=Math.max(1,Math.round(width/30)),dy=Math.max(1,Math.round(height/20));
    const sums=[0,0,0];let n=0;
    for(let iy=Math.round(y)-dy;iy<=Math.round(y)+dy;iy++) for(let ix=Math.round(x)-dx;ix<=Math.round(x)+dx;ix++){
      const p=4*(iy*width+ix);
      for(let c=0;c<3;c++) sums[c]+=data[p+c];
      n++;
    }
    let distance=0;
    for(let c=0;c<3;c++) distance+=(sums[c]/n-signature[i][c])**2;
    squared+=distance;
    if(distance>32*32*3) excessive++;
    if(i>=18 && sums[0]/n < 145) darkerThanWater++;
  }
  return squared/(72)<12*12 && excessive<=1 && darkerThanWater>=5;
}

function matchesHarborDeck(image:Pixels){
  const marks=[[185,178,238,158,103],[205,182,234,156,109],[265,200,249,249,247],
    [323,203,226,223,222],[297,204,236,233,231],[70,169,237,236,234]];
  return marks.every(([x,y,...color])=>{
    const rgb=[0,0,0];
    for(let iy=y-1;iy<=y+1;iy++)for(let ix=x-1;ix<=x+1;ix++){
      const at=4*(iy*image.width+ix);
      for(let c=0;c<3;c++)rgb[c]+=image.data[at+c]/9;
    }
    return rgb.every((value,c)=>Math.abs(value-color[c])<22);
  });
}

const profiles=new WeakMap<HTMLImageElement,{calibrated:boolean;quad:BoardQuad|null}>();
function profile(img:HTMLImageElement) {
  const cached=profiles.get(img);
  if(cached)return cached;
  let calibrated=false,quad:BoardQuad|null=null;
  try {
    const aspect=img.naturalWidth/img.naturalHeight;
    const fingerprint=sample(img,60,40);
    if(fingerprint && matchesHarborBoard(fingerprint,aspect)){
      // Check the actual board as well as the city/water composition. A photo
      // edited with another colored deck must never inherit the sample mask.
      const rail=sample(img,360,240);
      calibrated=!!rail && matchesHarborDeck(rail);
    }
    if(calibrated)quad=calibratedQuad;
    else if(aspect>.6 && aspect<3.5){
      const small=sample(img,240,Math.round(240/aspect));
      if(small)quad=findLightBoardOnWater(small);
    }
  }catch { /* A remote preview without readable pixels needs manual placement. */ }
  const result={calibrated,quad}; profiles.set(img,result);return result;
}
export function detectBoardTarget(img:HTMLImageElement):BoardQuad|null {
  const quad=profile(img).quad;
  return quad ? quad.map(p=>({...p})) as BoardQuad : null;
}

// Only accepts a long, contiguous, pale board rail surrounded by colored water.
// A blank document, a shoreline or a dark deck with no identifiable rail is
// intentionally left for manual placement.
export function findLightBoardOnWater(pixels:Pixels):BoardQuad|null {
  const {width:w,height:h,data}=pixels, n=w*h;
  const bright=new Uint8Array(n),visited=new Uint8Array(n);
  for(let y=Math.floor(h*.39);y<h-2;y++)for(let x=1;x<w-1;x++){
    const k=y*w+x,i=4*k,r=data[i],g=data[i+1],b=data[i+2];
    if(Math.min(r,g,b)>149 && Math.max(r,g,b)-Math.min(r,g,b)<52)bright[k]=1;
  }
  let found:BoardQuad|null=null, best=0;
  for(let start=0;start<n;start++){
    if(!bright[start]||visited[start])continue;
    const component=[start];visited[start]=1;
    let left=w,right=0,sx=0,sy=0,sxx=0,sxy=0;
    for(let j=0;j<component.length;j++){
      const k=component[j],x=k%w,y=Math.floor(k/w);
      left=Math.min(left,x);right=Math.max(right,x);sx+=x;sy+=y;sxx+=x*x;sxy+=x*y;
      for(const offset of [-w-1,-w,-w+1,-1,1,w-1,w,w+1]){
        const next=k+offset;
        if(!visited[next]&&bright[next]){visited[next]=1;component.push(next);}
      }
    }
    const count=component.length,span=right-left;
    if(span<w*.40 || span>w*.96 || count<span*1.9 || count>n*.20)continue;
    const slope=(sxy-sx*sy/count)/(sxx-sx*sx/count);
    if(!Number.isFinite(slope)||Math.abs(slope)>.55)continue;
    const residual=component.map(k=>Math.floor(k/w)-(k%w)*slope).sort((a,b)=>a-b);
    const low=residual[Math.floor(count*.03)], high=residual[Math.floor(count*.97)], thick=high-low;
    if(thick<2||thick>span*.20||count/(span*thick)<.46)continue;
    const water=(x:number,y:number)=>{
      if(y<0||y>=h)return false;
      const i=4*(Math.round(y)*w+Math.round(x)),r=data[i],g=data[i+1],b=data[i+2];
      return g>r+4 && b>r-9 && g<219;
    };
    let upper=0,lower=0;
    for(let i=0;i<15;i++){
      const x=left+span*(i+.5)/15;
      if(water(x,x*slope+low-thick-3))upper++;
      if(water(x,x*slope+high+thick*.55+3))lower++;
    }
    if(upper<8 || lower<9)continue;
    const score=span*(upper+lower);
    if(score<=best)continue;
    const top=low-thick*.32, bottom=high+thick*.12;
    found=[{x:left/w,y:(left*slope+top)/h},{x:right/w,y:(right*slope+top)/h},
           {x:right/w,y:(right*slope+bottom)/h},{x:left/w,y:(left*slope+bottom)/h}];
    best=score;
  }
  return found;
}

function harborOutline() {
  return new Path2D("M158 461 Q156 451 171 445 Q184 441 199 440 Q205 436 214 438 Q270 442 340 451 Q426 459 521 475 Q622 490 708 507 Q821 527 863 532 Q878 530 888 537 Q910 538 920 546 Q925 556 925 568 Q919 578 896 582 Q848 595 777 598 Q705 602 649 590 Q563 578 495 568 Q432 553 373 544 Q299 531 243 514 Q186 499 163 483 Q157 478 158 461 Z");
}
function harborForeground() {
  const legs=new Path2D("M378 419 L404 419 Q394 453 394 467 Q395 479 404 486 Q412 490 416 493 Q419 497 413 499 Q414 502 402 500 Q393 501 385 497 Q373 493 370 490 Q369 487 372 481 Q378 470 377 459 Z M422 419 L447 419 Q437 453 440 462 Q441 469 451 473 L465 476 Q473 478 469 481 Q462 482 451 481 Q438 478 426 478 Q414 477 415 473 Q420 454 420 443 Z");
  const paddle=new Path2D("M449 410 L459 410 L457 449 Q454 460 457 469 Q464 502 467 523 Q467 541 464 554 Q460 569 452 578 Q446 580 439 569 Q434 562 435 551 Q437 531 442 512 L447 478 Q450 466 447 455 Z");
  legs.addPath(paddle); return legs;
}
const calibratedLayers=new WeakMap<HTMLImageElement,{foreground:HTMLCanvasElement;plate:HTMLCanvasElement}>();
function harborLayers(img:HTMLImageElement) {
  const cached=calibratedLayers.get(img); if(cached)return cached;
  const w=Math.min(img.naturalWidth,2000),h=Math.round(w*img.naturalHeight/img.naturalWidth);
  const plate=surface(w,h), foreground=surface(w,h),source=sample(img,w,h);
  const pc=plate.getContext("2d",{willReadFrequently:true}),fc=foreground.getContext("2d");
  if(!source||!pc||!fc)return null;
  pc.scale(w/1000,h/referenceHeight);pc.fillStyle="#fff";pc.strokeStyle="#fff";pc.lineJoin="round";
  // Fully cover the old white rail and the thin reflected edge. Fade out in the
  // surrounding water rather than cutting a hard silhouette around the repair.
  const outline=harborOutline();
  for(const [width,opacity] of [[30,.12],[26,.2],[22,.36],[18,.6],[14,1]]){
    pc.globalAlpha=opacity;pc.lineWidth=width;pc.stroke(outline);
  }
  pc.globalAlpha=1;pc.fill(outline);pc.resetTransform();
  const bounds=pc.getImageData(0,0,w,h), mask=bounds.data, rgb=source.data;
  const tops=new Int32Array(w).fill(h), bottoms=new Int32Array(w).fill(-1);
  const first=Math.floor(w*.137),last=Math.ceil(w*.944);
  for(let x=first;x<last;x++)for(let y=Math.floor(h*.62);y<Math.ceil(h*.95);y++){
    if(mask[4*(y*w+x)+3]){tops[x]=Math.min(tops[x],y);bottoms[x]=y;}
  }
  const scaled=(n:number)=>Math.round(n*w/1000);
  const mirror=(v:number,span:number)=>{const k=((v%(2*span))+2*span)%(2*span);return k>span?2*span-k:k;};
  for(let x=first;x<last;x++){
    const top=tops[x],bottom=bottoms[x];if(top>bottom)continue;
    const upper=[0,0,0],lower=[0,0,0];
    let count=0;
    for(let dx=-12;dx<=12;dx+=3){
      const xx=x+scaled(dx);if(xx<first||xx>=last||bottoms[xx]<tops[xx])continue;
      // Where the rider crosses the far edge, read water beside the rider.
      const cleanX=xx>w*.357 && xx<w*.478 ? xx-scaled(132) : xx;
      const above=4*(Math.max(0,tops[xx]-scaled(3))*w+cleanX);
      const below=4*(Math.min(h-1,bottoms[xx]+scaled(5))*w+xx);
      for(let c=0;c<3;c++){upper[c]+=rgb[above+c];lower[c]+=rgb[below+c];}
      count++;
    }
    if(!count)continue;
    const donorX=scaled(24)+mirror(x,scaled(257));
    for(let y=top;y<=bottom;y++){
      const p=4*(y*w+x);if(!mask[p+3])continue;
      const t=(y-top)/Math.max(1,bottom-top);
      // Carry real wave detail across the patch. This donor region contains
      // only water and lies clear of both the board shadow and the paddle.
      const donorY=scaled(567)+mirror(y+Math.round(Math.sin(x/w*15)*scaled(6)),scaled(77));
      const donor=4*(donorY*w+donorX);
      const mean=[0,0,0];
      for(const dy of [-8,0,8])for(const dx of [-8,0,8]){
        const i=4*((donorY+scaled(dy))*w+donorX+scaled(dx));
        for(let c=0;c<3;c++)mean[c]+=rgb[i+c];
      }
      for(let c=0;c<3;c++){
        const edgeColor=(upper[c]*(1-t)+lower[c]*t)/count;
        mask[p+c]=edgeColor+(rgb[donor+c]-mean[c]/9)*.86;
      }
    }
  }
  pc.putImageData(bounds,0,0);
  fc.scale(w/1000,h/referenceHeight);fc.clip(harborForeground());
  fc.drawImage(img,0,0,1000,referenceHeight);
  const layers={foreground,plate};calibratedLayers.set(img,layers);return layers;
}
export function boardCleanPlate(img:HTMLImageElement,originalTarget?:BoardQuad):HTMLCanvasElement|null {
  void originalTarget; // Masks stay with the original photograph when the new product moves.
  return profile(img).calibrated?harborLayers(img)?.plate||null:null;
}
export function boardForeground(img:HTMLImageElement,originalTarget?:BoardQuad):HTMLCanvasElement|null {
  void originalTarget;
  return profile(img).calibrated?harborLayers(img)?.foreground||null:null;
}
