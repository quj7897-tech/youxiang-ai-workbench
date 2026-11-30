const TILE_SIZE = 256;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

export type MaskPosition = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };
type MaskTile = Rect & { alpha: Uint8ClampedArray };

export type MaskChanges = { tiles: Map<number, MaskTile>; bytes: number };

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function pixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw Error("浏览器无法读取蒙版画布。");
  return context;
}

function full(canvas: HTMLCanvasElement): Rect {
  return { x: 0, y: 0, width: canvas.width, height: canvas.height };
}

export function maskFromImage(mask: HTMLCanvasElement, image: HTMLImageElement) {
  if (image.naturalWidth !== mask.width || image.naturalHeight !== mask.height) {
    throw Error("蒙版和商品原图尺寸不一致，请用当前原图重新识别。");
  }
  const ctx = pixels(mask);
  ctx.clearRect(0, 0, mask.width, mask.height);
  ctx.drawImage(image, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, mask.width, mask.height);
  ctx.restore();
}

export function newMaskSurface(photo: HTMLImageElement, seed?: HTMLImageElement) {
  const mask = surface(photo.naturalWidth, photo.naturalHeight);
  maskFromImage(mask, seed ?? photo);
  return mask;
}

export function emptyMaskChanges(): MaskChanges {
  return { tiles: new Map(), bytes: 0 };
}

// Store each touched tile only once per gesture. A small correction on a large
// source should not allocate another full-resolution copy of its mask.
export function captureMask(mask: HTMLCanvasElement, changes: MaskChanges, rect = full(mask)) {
  const ctx = pixels(mask);
  for (let y = Math.floor(rect.y / TILE_SIZE) * TILE_SIZE; y < rect.y + rect.height; y += TILE_SIZE) {
    for (let x = Math.floor(rect.x / TILE_SIZE) * TILE_SIZE; x < rect.x + rect.width; x += TILE_SIZE) {
      const key = y * mask.width + x;
      if (changes.tiles.has(key)) continue;
      const width = Math.min(TILE_SIZE, mask.width - x);
      const height = Math.min(TILE_SIZE, mask.height - y);
      const data = ctx.getImageData(x, y, width, height).data;
      const alpha = new Uint8ClampedArray(width * height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
      changes.tiles.set(key, { x, y, width, height, alpha });
      changes.bytes += alpha.byteLength;
    }
  }
}

export function undoMask(mask: HTMLCanvasElement, changes: MaskChanges) {
  const ctx = pixels(mask);
  for (const { x, y, width, height, alpha } of changes.tiles.values()) {
    const image = ctx.createImageData(width, height);
    image.data.fill(255);
    for (let i = 0; i < alpha.length; i++) image.data[i * 4 + 3] = alpha[i];
    ctx.putImageData(image, x, y);
  }
}

export function brushBounds(mask: HTMLCanvasElement, from: MaskPosition, to: MaskPosition, diameter: number): Rect {
  const pad = Math.ceil(diameter / 2) + 1;
  const x = Math.max(0, Math.floor(Math.min(from.x, to.x) * mask.width) - pad);
  const y = Math.max(0, Math.floor(Math.min(from.y, to.y) * mask.height) - pad);
  const right = Math.min(mask.width, Math.ceil(Math.max(from.x, to.x) * mask.width) + pad);
  const bottom = Math.min(mask.height, Math.ceil(Math.max(from.y, to.y) * mask.height) + pad);
  return { x, y, width: right - x, height: bottom - y };
}

function pixelLine(ctx: CanvasRenderingContext2D, from: MaskPosition, to: MaskPosition, include: boolean) {
  const { width, height } = ctx.canvas;
  const toPixel = (value: number, length: number) => Math.min(length - 1, Math.max(0, Math.floor(value * length)));
  let x = toPixel(from.x, width);
  let y = toPixel(from.y, height);
  const endX = toPixel(to.x, width);
  const endY = toPixel(to.y, height);
  const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1, stepY = y < endY ? 1 : -1;
  let error = dx + dy;
  while (true) {
    if (include) ctx.fillRect(x, y, 1, 1);
    else ctx.clearRect(x, y, 1, 1);
    if (x === endX && y === endY) break;
    const twiceError = 2 * error;
    if (twiceError >= dy) { error += dy; x += stepX; }
    if (twiceError <= dx) { error += dx; y += stepY; }
  }
}

export function paintMask(mask: HTMLCanvasElement, from: MaskPosition, to: MaskPosition, diameter: number, include: boolean) {
  const ctx = pixels(mask);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = "#fff";
  if (diameter === 1) {
    pixelLine(ctx, from, to, include);
  } else {
    ctx.globalCompositeOperation = include ? "source-over" : "destination-out";
    ctx.beginPath();
    if (from.x === to.x && from.y === to.y) {
      ctx.arc(to.x * mask.width, to.y * mask.height, diameter / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.lineWidth = diameter;
      ctx.lineCap = "round";
      ctx.moveTo(from.x * mask.width, from.y * mask.height);
      ctx.lineTo(to.x * mask.width, to.y * mask.height);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// The mask stores absolute opacity. Multiplying it with the original alpha
// would progressively erase partially transparent edges on every save.
function applyAlpha(ctx: CanvasRenderingContext2D, mask: HTMLCanvasElement, rect: Rect) {
  const maskCtx = pixels(mask);
  let visible = false;
  for (let y = rect.y; y < rect.y + rect.height; y += 128) {
    const h = Math.min(128, rect.y + rect.height - y);
    const image = ctx.getImageData(rect.x, y, rect.width, h);
    const alpha = maskCtx.getImageData(rect.x, y, rect.width, h).data;
    for (let i = 3; i < alpha.length; i += 4) {
      image.data[i] = Math.min(image.data[i], alpha[i]);
      if (image.data[i]) visible = true;
    }
    ctx.putImageData(image, rect.x, y);
  }
  return visible;
}

export function renderMaskView(view: HTMLCanvasElement, photo: HTMLImageElement, mask: HTMLCanvasElement, cutout: boolean, rect = full(mask)) {
  if (view.width !== mask.width || view.height !== mask.height) {
    view.width = mask.width;
    view.height = mask.height;
  }
  const c = pixels(view);
  const { x, y, width, height } = rect;
  c.clearRect(x, y, width, height);
  if (cutout) {
    c.drawImage(photo, x, y, width, height, x, y, width, height);
    applyAlpha(c, mask, rect);
    return;
  }
  c.save();
  c.beginPath();
  c.rect(x, y, width, height);
  c.clip();
  c.drawImage(mask, x, y, width, height, x, y, width, height);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = "rgba(145,70,255,.36)";
  c.fillRect(x, y, width, height);
  c.globalCompositeOperation = "destination-over";
  c.drawImage(photo, x, y, width, height, x, y, width, height);
  c.restore();
}

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(Error("蒙版导出失败，请重试。"));
  }, type, 1));
}

// Browsers may interpret WebP quality differently. Only accept an actual
// lossless image chunk when substituting WebP for an oversized PNG.
export async function isLosslessWebp(blob: Blob) {
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const tag = (bytes: Uint8Array, offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(header, 0) !== "RIFF" || tag(header, 8) !== "WEBP") return false;
  for (let offset = 12; offset + 8 <= blob.size;) {
    const data = await blob.slice(offset, offset + 8).arrayBuffer();
    const fourCC = tag(new Uint8Array(data), 0);
    const size = new DataView(data).getUint32(4, true);
    if (offset + 8 + size > blob.size) return false;
    if (fourCC === "VP8L") return true;
    if (fourCC === "VP8 ") return false;
    offset += 8 + size + (size % 2);
  }
  return false;
}

function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("无法读取导出的商品图。"));
    reader.readAsDataURL(blob);
  });
}

export async function exportCutout(photo: HTMLImageElement, mask: HTMLCanvasElement) {
  const out = surface(photo.naturalWidth, photo.naturalHeight);
  const ctx = pixels(out);
  try {
    ctx.drawImage(photo, 0, 0);
    if (!applyAlpha(ctx, mask, full(mask))) {
      throw Error("蒙版未保留可见商品，请先补涂商品或用 SAM 2 识别。");
    }
    let result = await encode(out, "image/png");
    if (result.size > MAX_OUTPUT_BYTES) {
      result = await encode(out, "image/webp");
      if (result.size > MAX_OUTPUT_BYTES || !(await isLosslessWebp(result))) {
        throw Error("原尺寸无损透明图超过当前浏览器的 20 MB 导出限制。请裁去多余背景后重试。");
      }
    }
    return dataURL(result);
  } finally {
    out.width = out.height = 1;
  }
}
