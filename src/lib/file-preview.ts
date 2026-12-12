import { deflateSync } from "node:zlib";

export const MAX_PDF_BYTES = 12 * 1024 * 1024;
const TEXT_TYPES = new Set(["text/plain", "text/markdown"]);

export function truncateName(name: string, max: number) {
  return name.length > max ? `${name.slice(0, Math.max(1, max - 3))}...` : name;
}

export function isTextPreviewable(contentType: string) {
  return TEXT_TYPES.has(contentType);
}

export function textPreviewLines(bytes: Uint8Array, maxLines = 14, maxWidth = 38) {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 4096));
  const lines: string[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/\t/g, "  ").replace(/^#{1,6}\s+/, "").trimEnd();
    lines.push(truncateName(line, maxWidth));
    if (lines.length >= maxLines) break;
  }
  return lines;
}

let crcTable: Uint32Array | null = null;
function crc32(buffer: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Encodes raw RGBA pixels as a PNG. */
export function encodePng(rgba: Uint8Array, width: number, height: number) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; header[9] = 6;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { png.set(part, offset); offset += part.length; }
  return png;
}

export type PreviewImage = { src: string; width: number; height: number };

function toDataUri(bytes: Uint8Array, type = "image/png") {
  return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Reads pixel size from PNG, GIF or JPEG bytes without decoding them. */
export function imageDimensions(bytes: Uint8Array, contentType: string): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (contentType === "image/png" && bytes.length >= 24) return { width: view.getUint32(16), height: view.getUint32(20) };
  if (contentType === "image/gif" && bytes.length >= 10) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (contentType === "image/jpeg") {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
      }
      offset += 2 + view.getUint16(offset + 2);
    }
  }
  return null;
}

export function imagePreview(bytes: Uint8Array, contentType: string): PreviewImage | null {
  const size = imageDimensions(bytes, contentType);
  return size && size.width > 0 && size.height > 0 ? { src: toDataUri(bytes, contentType), ...size } : null;
}

export function fitWithin(width: number, height: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function loadPdfium() {
  const { PDFiumLibrary } = await import("@hyzyla/pdfium");
  let wasm: unknown = null;
  try {
    // Workers cannot compile wasm from bytes; wrangler bundles this as a precompiled module.
    wasm = (await import("@hyzyla/pdfium/pdfium.wasm?module" as string)).default;
  } catch {
    wasm = null;
  }
  if (wasm instanceof WebAssembly.Module) {
    const compiled = wasm;
    return await PDFiumLibrary.init({
      instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => {
        WebAssembly.instantiate(compiled, imports).then((instance) => done(instance, compiled));
        return {};
      },
    });
  }
  return await PDFiumLibrary.init();
}

/** Renders page 1 of a PDF to a PNG data URI, or null if it cannot be rendered. */
export async function renderPdfFirstPage(bytes: Uint8Array, targetHeight = 550): Promise<PreviewImage | null> {
  try {
    const library = await loadPdfium();
    const document = await library.loadDocument(bytes);
    try {
      const page = document.getPage(0);
      const { originalHeight: height } = page.getOriginalSize();
      const image = await page.render({ scale: Math.min(3, Math.max(0.5, targetHeight / height)), render: "bitmap" });
      return { src: toDataUri(encodePng(image.data, image.width, image.height)), width: image.width, height: image.height };
    } finally {
      document.destroy();
      library.destroy();
    }
  } catch {
    return null;
  }
}
