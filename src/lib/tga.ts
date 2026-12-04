// Minimal TGA decoder — JKA ships many textures as .tga, which browsers can't display.
// Supports type 2 (uncompressed true-color) and type 10 (RLE true-color), 24/32-bit, no colormap.

export interface DecodedImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export function decodeTga(data: Uint8Array): DecodedImage {
  if (data.length < 18) throw new Error("tga too small");
  const idLen = data[0];
  const cmapType = data[1];
  const imgType = data[2];
  if (cmapType !== 0) throw new Error("colormapped tga unsupported");
  if (imgType !== 2 && imgType !== 10) throw new Error(`tga type ${imgType} unsupported (need 2 or 10)`);
  const width = data[12] | (data[13] << 8);
  const height = data[14] | (data[15] << 8);
  const bpp = data[16];
  const descriptor = data[17];
  if ((bpp !== 24 && bpp !== 32) || width <= 0 || height <= 0 || width > 4096 || height > 4096) {
    throw new Error(`bad tga header (${width}x${height}x${bpp})`);
  }
  const px = bpp >> 3;
  const count = width * height;
  const raw = new Uint8Array(count * px);
  let src = 18 + idLen;
  if (imgType === 2) {
    if (src + raw.length > data.length) throw new Error("tga truncated");
    raw.set(data.subarray(src, src + raw.length));
  } else {
    let dst = 0;
    while (dst < count) {
      if (src >= data.length) throw new Error("tga RLE truncated");
      const head = data[src++];
      const run = (head & 0x7f) + 1;
      if (head & 0x80) {
        if (src + px > data.length) throw new Error("tga RLE packet truncated");
        for (let k = 0; k < run && dst < count; k++, dst++) {
          for (let b = 0; b < px; b++) raw[dst * px + b] = data[src + b];
        }
        src += px;
      } else {
        for (let k = 0; k < run && dst < count; k++, dst++) {
          if (src + px > data.length) throw new Error("tga RLE packet truncated");
          for (let b = 0; b < px; b++) raw[dst * px + b] = data[src++];
        }
      }
    }
  }
  // TGA is BGR(A), bottom-up unless bit 5 of descriptor is set.
  const topDown = (descriptor & 0x20) !== 0;
  const rgba = new Uint8ClampedArray(count * 4);
  for (let y = 0; y < height; y++) {
    const sy = topDown ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const s = (sy * width + x) * px;
      const d = (y * width + x) * 4;
      rgba[d] = raw[s + 2];
      rgba[d + 1] = raw[s + 1];
      rgba[d + 2] = raw[s];
      rgba[d + 3] = px === 4 ? raw[s + 3] : 255;
    }
  }
  return { width, height, rgba };
}

export function decodedToDataUrl(img: DecodedImage): string {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d")!;
  const out = new ImageData(img.width, img.height);
  out.data.set(img.rgba);
  ctx.putImageData(out, 0, 0);
  return canvas.toDataURL("image/png");
}
