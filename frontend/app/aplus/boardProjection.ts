import type { BoardPoint, BoardQuad } from "./replacementTarget";

export type BoardPlacement = { referenceId:string; productId:string; quad:BoardQuad; reversed:boolean };
export type BoardPlate = { composite:HTMLCanvasElement|null; quad:BoardQuad|null };

// Coordinates are relative to the reference photograph, including when its aspect
// ratio differs from the final poster. The saved corners survive export at any size.
export function photoBounds(width:number,height:number,aspect:number) {
  const w=Math.min(1,width/height/aspect), h=Math.min(1,aspect*height/width);
  return {x:(1-w)/2,y:(1-h)/2,w,h};
}
export function validBoardQuad(points:unknown):points is BoardQuad {
  if(!Array.isArray(points)||points.length!==4)return false;
  if(!points.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))return false;
  let area=0;
  for(let i=0;i<4;i++){
    const a=points[i],b=points[(i+1)%4],c=points[(i+2)%4];
    if((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x)<=.00001)return false;
    area+=a.x*b.y-a.y*b.x;
  }
  return area>.0008;
}
export function savedBoardPlacement(stored:unknown,referenceId:string,productId:string):BoardPlacement|undefined {
  if(!stored||typeof stored!=="object")return;
  const s=stored as Partial<BoardPlacement>;
  if(s.referenceId===referenceId&&s.productId===productId&&validBoardQuad(s.quad))
    return {referenceId,productId,quad:s.quad,reversed:s.reversed===true};
}

// Inverse homography: map a point on the photographed quadrilateral into the
// original deck texture. This keeps lettering continuous across its full length.
export function quadToTexture(q:BoardQuad){
  const [a,b,c,d]=q, dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x;
  const dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1e-8)return null;
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  const A=b.x-a.x+g*b.x,B=d.x-a.x+h*d.x,C=a.x;
  const D=b.y-a.y+g*b.y,E=d.y-a.y+h*d.y,F=a.y;
  return [E-F*h,C*h-B,B*F-C*E,F*g-D,A-C*g,C*D-A*F,D*h-E*g,B*g-A*h,A*E-B*D];
}
export function translatedQuad(q:BoardQuad,dx:number,dy:number):BoardQuad{
  const tx=Math.max(-Math.min(...q.map(p=>p.x)),Math.min(1-Math.max(...q.map(p=>p.x)),dx));
  const ty=Math.max(-Math.min(...q.map(p=>p.y)),Math.min(1-Math.max(...q.map(p=>p.y)),dy));
  return q.map(p=>({x:p.x+tx,y:p.y+ty})) as BoardQuad;
}
export function projectBoard(photo:HTMLImageElement,texture:HTMLCanvasElement,quad:BoardQuad,reversed:boolean,
  clean:HTMLCanvasElement|null,foreground:HTMLCanvasElement|null):HTMLCanvasElement|null {
  const m=quadToTexture(quad);
  const source=texture.getContext("2d",{willReadFrequently:true});
  if(!m||!source)return null;
  const scale=Math.min(1,2200/Math.max(photo.naturalWidth,photo.naturalHeight));
  const output=document.createElement("canvas");
  const w=output.width=Math.max(1,Math.round(photo.naturalWidth*scale));
  const h=output.height=Math.max(1,Math.round(photo.naturalHeight*scale));
  const ctx=output.getContext("2d",{willReadFrequently:true});
  if(!ctx)return null;
  ctx.drawImage(photo,0,0,w,h);
  if(clean)ctx.drawImage(clean,0,0,w,h);
  const x0=Math.max(0,Math.floor(Math.min(...quad.map(p=>p.x))*w)),y0=Math.max(0,Math.floor(Math.min(...quad.map(p=>p.y))*h));
  const bw=Math.min(w-x0,Math.ceil(Math.max(...quad.map(p=>p.x))*w)-x0);
  const topEdge=Math.hypot((quad[1].x-quad[0].x)*w,(quad[1].y-quad[0].y)*h);
  const sideDepth=clean&&foreground ? Math.round(.032*topEdge) : 0;
  const bh=Math.min(h-y0,Math.ceil(Math.max(...quad.map(p=>p.y))*h)-y0+sideDepth);
  const bottom=new Int32Array(bw).fill(-1),edgeColor=new Uint8ClampedArray(3*bw);
  if(!bw||!bh)return null;
  const target=ctx.getImageData(x0,y0,bw,bh),rgba=target.data,sw=texture.width,sh=texture.height;
  const tex=source.getImageData(0,0,sw,sh).data;
  for(let j=0;j<bh;j++){
    const y=(y0+j+.5)/h;
    for(let i=0;i<bw;i++){
      const x=(x0+i+.5)/w,den=m[6]*x+m[7]*y+m[8];
      if(Math.abs(den)<1e-12)continue;
      let u=(m[0]*x+m[1]*y+m[2])/den,v=(m[3]*x+m[4]*y+m[5])/den;
      if(u<0||u>1||v<0||v>1)continue;
      if(reversed){u=1-u;v=1-v;}
      const sx=u*(sw-1),sy=v*(sh-1),ix=Math.floor(sx),iy=Math.floor(sy);
      const p=(iy*sw+ix)*4,r=p+(ix+1<sw?4:0),b=p+(iy+1<sh?sw*4:0),br=b+(r-p);
      const fx=sx-ix,fy=sy-iy;
      const a0=(1-fx)*(1-fy)*tex[p+3]/255,a1=fx*(1-fy)*tex[r+3]/255;
      const a2=(1-fx)*fy*tex[b+3]/255,a3=fx*fy*tex[br+3]/255;
      const alpha=a0+a1+a2+a3;
      if(alpha<.001)continue;
      const out=(j*bw+i)*4;
      if(sideDepth && alpha>.65){
        bottom[i]=j;
        for(let c=0;c<3;c++)edgeColor[3*i+c]=(tex[p+c]*a0+tex[r+c]*a1+tex[b+c]*a2+tex[br+c]*a3)/alpha;
      }
      for(let channel=0;channel<3;channel++)rgba[out+channel]=rgba[out+channel]*(1-alpha)+tex[p+channel]*a0+
        tex[r+channel]*a1+tex[b+channel]*a2+tex[br+channel]*a3;
    }
  }
  // The image supplies the printed deck. At the calibrated waterline only,
  // continue its photographed edge colour down the exposed inflatable side.
  // Leave the water below the rail and all protected foreground pixels intact.
  if(sideDepth){
    const first=bottom.findIndex(v=>v>=0),last=bottom.findLastIndex(v=>v>=0);
    for(let x=first;first>=0 && x<=last;x++){
      const edge=bottom[x];if(edge<0)continue;
      const progress=(x-first)/Math.max(1,last-first);
      const tip=Math.min(1,Math.sqrt(Math.min(progress,1-progress)/.075));
      const depth=Math.min(bh-1-edge,Math.round(sideDepth*(.74+.26*progress)*tip));
      if(depth<1)continue;
      let r=0,g=0,b=0,n=0;
      const radius=Math.max(1,Math.round(w/350));
      for(let col=Math.max(first,x-radius);col<=Math.min(last,x+radius);col++)if(bottom[col]>=0){
        r+=edgeColor[col*3];g+=edgeColor[col*3+1];b+=edgeColor[col*3+2];n++;
      }
      const pigment=[r/n,g/n,b/n].map(c=>Math.max(19,Math.min(65,c)));
      for(let step=1;step<=depth;step++){
        const fraction=step/depth,idx=((edge+step)*bw+x)*4;
        const light=.94+.24*Math.sin(Math.PI*fraction)-.26*fraction;
        const glint=Math.max(0,1-5*fraction)*8,wetBlend=.04+.05*fraction;
        const opacity=step===depth?.65:1;
        for(let c=0;c<3;c++){
          const color=pigment[c]*light+glint+((c===2)?4:(c===1)?2:0);
          rgba[idx+c]=rgba[idx+c]*(1-opacity)+opacity*((1-wetBlend)*color+wetBlend*rgba[idx+c]);
        }
      }
    }
  }
  ctx.putImageData(target,x0,y0);
  if(foreground)ctx.drawImage(foreground,0,0,w,h);
  return output;
}
export function pointOnPhoto(point:BoardPoint,bounds:ReturnType<typeof photoBounds>) {
  return {x:(point.x-bounds.x)/bounds.w,y:(point.y-bounds.y)/bounds.h};
}
