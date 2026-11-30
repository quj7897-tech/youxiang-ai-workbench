import { loadLocalImage } from "./posterDrawing";

type DeckBounds = { angle: number; left: number; top: number; right: number; bottom: number };

function canvas(width: number, height: number) {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  return surface;
}

// A white studio background can also occur inside an actual white deck.
// Remove only the light background connected to the image edge.
function removeStudioBackground(pixels: Uint8ClampedArray, width: number, height: number) {
  const count = width * height;
  let transparent = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 40) transparent++;
  if (transparent > count * .06) return true;

  const border: number[] = [];
  for (let x = 0; x < width; x += 3) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y += 3) border.push(y * width, y * width + width - 1);
  const colors = [0, 1, 2].map(c => {
    const values = border.map(i => pixels[i * 4 + c]).sort((a,b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  if (Math.min(...colors) < 210 || Math.max(...colors) - Math.min(...colors) > 24) return false;
  const neutral = (i: number) => colors.every((c, k) => Math.abs(pixels[4 * i + k] - c) <= 25);
  if (border.filter(neutral).length < .88 * border.length) return false;
  const queue = new Int32Array(count);
  let end = 0;
  function visit(i: number) {
    if (pixels[i * 4 + 3] === 0 || !neutral(i)) return;
    pixels[i * 4 + 3] = 0;
    queue[end++] = i;
  }
  for (let x = 0; x < width; x++) { visit(x); visit(count - width + x); }
  for (let y = 1; y < height - 1; y++) { visit(y * width); visit(y * width + width - 1); }
  for (let j = 0; j < end; j++) {
    const i = queue[j];
    if (i % width) visit(i - 1);
    if (i % width !== width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < count - width) visit(i + width);
  }
  return end > count * .08;
}

// Measure the opaque silhouette in its principal-axis coordinate system.
// Reject ambiguous or cluttered product photos instead of pasting their room.
export function measureDeck(pixels: Uint8ClampedArray, width: number, height: number, calibrated: boolean, confirmedAlpha=false): DeckBounds | null {
  const samples: number[] = [];
  const stride = Math.max(1, Math.floor(Math.max(width, height) / 320));
  let sumX = 0, sumY = 0, sumXX = 0, sumYY = 0, sumXY = 0;
  for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
    if (pixels[(y * width + x) * 4 + 3] < 115) continue;
    samples.push(y * width + x);
    sumX += x; sumY += y; sumXX += x*x; sumYY += y*y; sumXY += x*y;
  }
  const n = samples.length;
  if (n < 32 || n * stride * stride < .025 * width * height) return null;
  if (!calibrated) {
    const cols = Math.ceil(width / stride), rows = Math.ceil(height / stride);
    const mask = new Uint8Array(cols * rows);
    for (const i of samples) mask[Math.floor(i / width / stride) * cols + (i % width) / stride] = 1;
    const queue = new Int32Array(n);
    let largest = 0;
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start]) continue;
      mask[start] = 0;
      queue[0] = start;
      let total = 1;
      const add = (next: number) => {
        if (mask[next]) { mask[next] = 0; queue[total++] = next; }
      };
      for (let j=0; j<total; j++) {
        const cell=queue[j];
        if (cell % cols) add(cell-1);
        if (cell % cols < cols-1) add(cell+1);
        if (cell >= cols) add(cell-cols);
        if (cell+cols < mask.length) add(cell+cols);
      }
      largest = Math.max(largest,total);
    }
    if (largest < n*.97) return null;
  }
  // Verified source axis comes from the SUP-1001 front photograph calibration.
  let angle = calibrated ? Math.atan2(-.939 * height, -.8 * width) :
    .5 * Math.atan2(2 * (sumXY - sumX * sumY/n), sumXX - sumX * sumX/n - sumYY + sumY * sumY/n);
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const i of samples) {
    const x = i % width, y = Math.floor(i / width);
    const along = x*dx + y*dy, across = -x*dy + y*dx;
    left = Math.min(left, along); right = Math.max(right, along);
    top = Math.min(top, across); bottom = Math.max(bottom, across);
  }
  const length = right-left, breadth = bottom-top;
  if (breadth < 3 || length/breadth < 2 || length/breadth > 10) return null;
  const fullness = n * stride * stride / (length * breadth);
  if (!calibrated && !confirmedAlpha && (fullness < .55 || fullness > .975)) return null;
  const bands = new Uint32Array(16);
  for (const i of samples) {
    const along = i % width * dx + Math.floor(i / width) * dy;
    const bin = Math.min(15,Math.max(0, Math.floor(16 * (along-left)/length)));
    bands[bin]++;
  }
  if (!calibrated) {
    const center = (bands[6]+bands[7]+bands[8]+bands[9])/4;
    if (!center || bands.slice(2,14).some(v => v < center*.32)) return null;
    const first = bands[0]+bands[1], last = bands[14]+bands[15];
    // Orient the narrower nose to the right; for symmetric decks default
    // to the upper end of a portrait upload. Never mirror printed lettering.
    if (first < last*.88 || (first <= last*1.14 && dy > 0)) {
      angle += Math.PI;
      [left,right] = [-right,-left]; [top,bottom] = [-bottom,-top];
    }
  }
  if (confirmedAlpha) {
    // Fit the rotation to the opaque body, but include fractional edge pixels
    // in the crop so a feathered or hand-cleaned rail survives the export.
    const c=Math.cos(angle), s=Math.sin(angle);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      if(pixels[4*(y*width+x)+3]===0)continue;
      const u=x*c+y*s,v=-x*s+y*c;
      left=Math.min(left,u);right=Math.max(right,u);top=Math.min(top,v);bottom=Math.max(bottom,v);
    }
  }
  return {angle,left:left-stride,top:top-stride,right:right+stride+1,bottom:bottom+stride+1};
}

export function prepareDeck(pixels:Uint8ClampedArray,width:number,height:number,calibrated:boolean,confirmedAlpha:boolean) {
  // previewProduct explicitly supplies the saved cutout. Re-keying its colours
  // could erase an approved white rail even when only a few pixels are clear.
  if (!confirmedAlpha && !removeStudioBackground(pixels,width,height)) return null;
  return measureDeck(pixels,width,height,calibrated&&!confirmedAlpha,confirmedAlpha);
}

export async function replacementTexture(image: HTMLImageElement, calibrated: boolean, confirmedAlpha=false): Promise<HTMLCanvasElement | null> {
  // The verified studio photograph and the packaged cutout depict the same SKU.
  // Arbitrary SKU images never use that packaged artwork.
  const usePreset=calibrated && !confirmedAlpha;
  const source = usePreset && !image.src.endsWith("/aplus-editor/product.webp")
    ? await loadLocalImage("/aplus-editor/product.webp") : image;
  const scale = Math.min(1, 1400 / Math.max(source.naturalWidth,source.naturalHeight));
  const w = Math.max(1, Math.round(source.naturalWidth * scale)), h = Math.max(1, Math.round(source.naturalHeight * scale));
  const original = canvas(w,h), context = original.getContext("2d",{willReadFrequently:true});
  if (!context) return null;
  context.drawImage(source, 0, 0, w, h);
  const rgba = context.getImageData(0,0,w,h);
  const bounds = prepareDeck(rgba.data,w,h,usePreset,confirmedAlpha);
  if (!bounds) return null;
  context.putImageData(rgba,0,0);
  const result = canvas(Math.ceil(bounds.right-bounds.left),Math.ceil(bounds.bottom-bounds.top));
  const out = result.getContext("2d");
  if (!out) return null;
  const c = Math.cos(bounds.angle), s = Math.sin(bounds.angle);
  out.setTransform(c,-s,s,c,-bounds.left,-bounds.top);
  out.drawImage(original,0,0);
  return result;
}
