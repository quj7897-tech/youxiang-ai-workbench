import { expect, it } from "vitest";
import { brushBounds, captureMask, emptyMaskChanges, isLosslessWebp, paintMask, undoMask } from "../app/aplus/maskRaster";

// An alpha-only surface covers the pixel brush and tile history without a
// dependency on the native canvas bindings in a particular browser or OS.
function alphaSurface(width: number, height: number) {
  const alpha = new Uint8ClampedArray(width * height).fill(255);
  const canvas = { width, height, getContext: () => ctx };
  const ctx = {
    canvas,
    save() {},
    restore() {},
    fillRect(x: number, y: number) { alpha[y * width + x] = 255; },
    clearRect(x: number, y: number) { alpha[y * width + x] = 0; },
    createImageData(w: number, h: number) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    getImageData(x: number, y: number, w: number, h: number) {
      const image = this.createImageData(w, h);
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) image.data[(row * w + col) * 4 + 3] = alpha[(y + row) * width + x + col];
      }
      return image;
    },
    putImageData(image: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number) {
      for (let row = 0; row < image.height; row++) {
        for (let col = 0; col < image.width; col++) alpha[(y + row) * width + x + col] = image.data[(row * image.width + col) * 4 + 3];
      }
    },
  };
  const point = (x: number, y: number) => ({ x: (x + .5) / width, y: (y + .5) / height });
  return { mask: canvas as unknown as HTMLCanvasElement, alpha, point };
}

it("edits a one-pixel line at the original resolution without eroding its neighbours", () => {
  const width = 5001;
  const { mask, alpha, point } = alphaSurface(width, 20);
  const at = (x: number, y: number) => y * width + x;
  alpha[at(4312, 2)] = 127;
  paintMask(mask, point(4312, 3), point(4312, 8), 1, false);
  for (let y = 3; y <= 8; y++) {
    expect(alpha[at(4312, y)]).toBe(0);
    expect(alpha[at(4311, y)]).toBe(255);
  }
  expect(alpha[at(4312, 2)]).toBe(127);
  paintMask(mask, point(4312, 5), point(4312, 5), 1, true);
  expect(alpha[at(4312, 5)]).toBe(255);
  expect(alpha[at(4312, 6)]).toBe(0);
});

it("captures overlapping strokes once per tile and restores the exact pre-stroke alpha", () => {
  const { mask, alpha, point } = alphaSurface(1200, 400);
  alpha[40 * mask.width + 255] = 96;
  const changes = emptyMaskChanges();
  const start = point(254, 40), end = point(257, 40);
  const area = brushBounds(mask, start, end, 1);
  captureMask(mask, changes, area);
  paintMask(mask, start, end, 1, false);
  captureMask(mask, changes, area);
  expect(changes.tiles.size).toBe(2);
  expect(changes.bytes).toBe(2 * 256 * 256);
  undoMask(mask, changes);
  expect(alpha[40 * mask.width + 255]).toBe(96);
  expect(alpha[40 * mask.width + 256]).toBe(255);
});

it("accepts only lossless WebP even when metadata precedes the image payload", async () => {
  function chunk(kind: string, size: number) {
    const bytes = new Uint8Array(8 + size + (size % 2));
    bytes.set(new TextEncoder().encode(kind));
    new DataView(bytes.buffer).setUint32(4, size, true);
    return bytes;
  }
  const prefix = new TextEncoder().encode("RIFF____WEBP");
  const metadata = chunk("ICCP", 3);
  const asset = (kind: string) => new Blob([prefix, metadata, chunk(kind, 5)], { type: "image/webp" });
  expect(await isLosslessWebp(asset("VP8L"))).toBe(true);
  expect(await isLosslessWebp(asset("VP8 "))).toBe(false);
  expect(await isLosslessWebp(asset("VP8L").slice(0, -3))).toBe(false);
});
