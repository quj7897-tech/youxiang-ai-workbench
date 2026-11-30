import type { ReferenceCrop } from "./draft";

/** Unit coordinates are relative to the decoded original, independent of display size. */
export function sourceRectangle(width: number, height: number, region?: ReferenceCrop | null) {
  if (!region) return { x: 0, y: 0, width, height };
  const limit = (value: number, max: number) => Math.max(0, Math.min(max, value));
  const x = limit(Math.floor(region.x * width), width - 1);
  const y = limit(Math.floor(region.y * height), height - 1);
  const right = limit(Math.ceil((region.x + region.width) * width), width);
  const bottom = limit(Math.ceil((region.y + region.height) * height), height);
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

export async function cropReferenceFile(file: File, region?: ReferenceCrop | null): Promise<File> {
  if (!region) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const box = sourceRectangle(img.naturalWidth, img.naturalHeight, region);
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2048 / Math.max(box.width, box.height));
    canvas.width = Math.max(1, Math.round(box.width * scale));
    canvas.height = Math.max(1, Math.round(box.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器无法裁取参考图。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
    const cropped = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("参考图局部导出失败。")), "image/jpeg", .92));
    return new File([cropped], file.name.replace(/\.[^.]+$/, "") + "-局部.jpg", { type: cropped.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}
