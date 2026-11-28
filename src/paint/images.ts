import type { ImageResource } from './types';

export function sniffFormat(bytes: Uint8Array): 'png' | 'jpeg' | 'gif' | 'webp' | 'svg' | 'other' {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpeg';
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'webp';
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 512))).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')) || head.startsWith('<!doctype svg')) return 'svg';
  return 'other';
}

export function bytesToImageResource(bytes: Uint8Array, format?: 'png' | 'jpeg'): ImageResource | undefined {
  const detected = format ?? sniffFormat(bytes);
  if (detected === 'png' || detected === 'jpeg') {
    return { bytes, format: detected };
  }
  return undefined;
}

/**
 * Draw a decoded image or canvas element into a PNG at a resolution suitable for print.
 */
export async function rasterizeElement(el: HTMLElement, cssWidth: number, cssHeight: number, density = 3, output: 'png' | 'jpeg' = 'png'): Promise<ImageResource | undefined> {
  const doc = el.ownerDocument;
  const canvas = doc.createElement('canvas');
  let sw = cssWidth * density;
  let sh = cssHeight * density;
  if (el instanceof (doc.defaultView as Window & typeof globalThis).HTMLImageElement) {
    const img = el as HTMLImageElement;
    if (!img.complete || img.naturalWidth === 0) {
      try { await img.decode(); } catch { return undefined; }
    }
    // Never upscale beyond the intrinsic resolution for raster sources; SVG scales freely.
    const isSvg = /\.svg(\?|#|$)/i.test(img.currentSrc) || img.currentSrc.startsWith('data:image/svg');
    if (!isSvg && img.naturalWidth > 0) {
      sw = Math.min(sw, img.naturalWidth);
      sh = Math.min(sh, img.naturalHeight);
    }
  }

  const limit = 6000;
  const f = Math.min(1, limit / Math.max(sw, sh));
  canvas.width = Math.max(1, Math.round(sw * f));
  canvas.height = Math.max(1, Math.round(sh * f));
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  try {
    ctx.drawImage(el as CanvasImageSource, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, output === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92));
    if (!blob) return undefined;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), format: output };
  } catch (error) {
    console.warn('[vector-pdf] could not rasterize element (tainted canvas?)', error);
    return undefined;
  }
}

/** Decode arbitrary image bytes (GIF, WebP, HEIC, BMP, TIFF, SVG…) to PNG through the browser. */
export async function convertToPng(doc: Document, bytes: Uint8Array, mime: string, cssWidth?: number, cssHeight?: number, output: 'png' | 'jpeg' = 'png'): Promise<ImageResource | undefined> {
  const isSvg = mime.includes('svg');
  // Use data: URLs for SVG; blob: SVGs with foreignObject taint the canvas in WebKit.
  const url = isSvg
    ? `data:image/svg+xml;base64,${btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))}`
    : URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime || 'application/octet-stream' }));
  try {
    const img = doc.createElement('img');
    img.src = url;
    await img.decode();
    const w = cssWidth ?? img.naturalWidth;
    const h = cssHeight ?? img.naturalHeight;
    return await rasterizeElement(img, w || 300, h || 150, isSvg ? 4 : 1, output);
  } catch {
    return undefined;
  } finally {
    if (!isSvg) URL.revokeObjectURL(url);
  }
}
