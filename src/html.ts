import { MarkEdit } from 'markedit-api';
import { katexFontFaceCss } from './fonts/katex';
import { renderMermaidBlocks } from './mermaid';
import { previewMermaidThemes, type Settings } from './settings';
import type { ImageResource } from './paint/types';
import { sniffFormat, convertToPng } from './paint/images';
import { base64ToBytes, dataUrlToBytes } from './utils/base64';

export type PreparedHtml = {
  html: string;
  images: Map<string, ImageResource>;
  /** Object URLs to revoke after layout. */
  objectUrls: string[];
  dark: boolean;
};

export class MissingPreviewError extends Error {}

/** CSS that turns the preview styling into a print layout. */
function printCss(dark: boolean, extra: string) {
  return `
html, body { margin: 0 !important; padding: 0 !important; }
html { -webkit-text-size-adjust: 100%; ${dark ? '' : 'color-scheme: light;'} }
body { overflow: visible !important; }
.markdown-body { padding: 0 !important; margin: 0 !important; max-width: none !important; width: auto !important; overflow: visible !important; box-sizing: border-box; }
.markdown-body .code-copy-button, .markdown-body .anchor, .markdown-body .heading-anchor, .markdown-body .header-anchor { display: none !important; }
.markdown-body pre, .markdown-body pre code, .markdown-body pre > code {
  white-space: pre-wrap !important; overflow-wrap: anywhere !important; word-break: normal !important; overflow: visible !important;
}
.markdown-body table { display: table !important; width: max-content !important; max-width: none !important; overflow: visible !important; }
.markdown-body img { max-width: 100% !important; }
.markdown-body .mermaid { overflow: visible !important; }
.markdown-body .katex-display { overflow: visible !important; }
.vpdf-page-break { break-after: page; }
${extra}
`;
}

/** Make the preview CSS use one fixed color scheme regardless of the app appearance. */
function forceColorScheme(css: string, dark: boolean) {
  return css.replace(/@media\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, scheme: string) => {
    const matches = (scheme.toLowerCase() === 'dark') === dark;
    return matches ? '@media all' : '@media not all';
  });
}

const debugTime = (label: string, t0: number) => {
  if ((window as unknown as { __vpdfDebug?: boolean }).__vpdfDebug) console.log(`[vector-pdf] ${label}: ${Math.round(performance.now() - t0)}ms`);
};

export async function prepareHtml(settings: Settings, contentWidthPx: number): Promise<PreparedHtml> {
  let t0 = performance.now();
  const getHtml = window.MarkEditGetHtml;
  const renderHtml = window.MarkEditRenderHtml;
  let raw: string | undefined;
  if (typeof getHtml === 'function') {
    raw = await getHtml(true);
  } else if (typeof renderHtml === 'function') {
    raw = await renderHtml(MarkEdit.editorAPI.getText(), true);
  } else {
    throw new MissingPreviewError('MarkEdit-preview is required');
  }

  debugTime('preview html', t0); t0 = performance.now();
  const dark = settings.colorScheme === 'dark' || (settings.colorScheme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const doc = new DOMParser().parseFromString(raw, 'text/html');

  // Scripts never run in the export frame; drop them (e.g. the Mermaid CDN loader).
  doc.querySelectorAll('script, iframe, object, embed, link[rel="stylesheet"], base, meta[http-equiv]').forEach(el => el.remove());

  for (const style of Array.from(doc.querySelectorAll('style'))) {
    let css = style.textContent ?? '';
    css = forceColorScheme(css, dark);
    // Replace KaTeX CDN font sources with bundled fonts.
    css = css.replace(/@font-face\s*\{[^}]*KaTeX[^}]*\}/g, '');
    style.textContent = css;
    // Styles after </body> in the preview output: move into <head> to keep order.
    doc.head.appendChild(style);
  }

  const fontStyle = doc.createElement('style');
  fontStyle.textContent = katexFontFaceCss();
  doc.head.insertBefore(fontStyle, doc.head.firstChild);

  const print = doc.createElement('style');
  print.textContent = printCss(dark, settings.extraCss);
  doc.head.appendChild(print);

  // Common manual page-break markers.
  doc.querySelectorAll('p').forEach(p => {
    const t = (p.textContent ?? '').trim();
    if ((t === '\\pagebreak' || t === '\\newpage') && p.children.length === 0) {
      p.textContent = '';
      p.className = 'vpdf-page-break';
    }
  });
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const comments: Comment[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode as Comment);
  for (const comment of comments) {
    if (/^\s*(pagebreak|page-break|newpage)\s*$/i.test(comment.data)) {
      const marker = doc.createElement('div');
      marker.className = 'vpdf-page-break';
      comment.replaceWith(marker);
    }
  }

  debugTime('dom prep', t0); t0 = performance.now();
  const themes = previewMermaidThemes();
  await renderMermaidBlocks(doc, dark ? themes.dark : themes.light, contentWidthPx);

  debugTime('mermaid', t0); t0 = performance.now();
  const { images, objectUrls } = await resolveImages(doc);
  debugTime('images', t0);

  const html = `<!doctype html>\n${doc.documentElement.outerHTML}`;
  return { html, images, objectUrls, dark };
}

function mimeFromExtension(path: string) {
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(path)?.[1]?.toLowerCase();
  switch (ext) {
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    case 'heic': return 'image/heic';
    case 'bmp': return 'image/bmp';
    case 'tif': case 'tiff': return 'image/tiff';
    case 'avif': return 'image/avif';
    default: return 'application/octet-stream';
  }
}

async function loadImageBytes(src: string, parentPath: string | undefined): Promise<{ bytes: Uint8Array; mime: string } | undefined> {
  try {
    if (src.startsWith('data:')) {
      return { bytes: await dataUrlToBytes(src), mime: /^data:([^;,]+)/.exec(src)?.[1] ?? 'application/octet-stream' };
    }

    if (/^(https?:)?\/\//i.test(src) || src.startsWith('image-loader:') || src.startsWith('blob:')) {
      const url = src.startsWith('//') ? `https:${src}` : src;
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return undefined;
      return { bytes: new Uint8Array(await response.arrayBuffer()), mime: response.headers.get('content-type') ?? mimeFromExtension(url) };
    }

    let path = src.replace(/^file:\/\//i, '');
    path = path.replace(/[?#].*$/, '');
    try { path = decodeURIComponent(path); } catch { /* keep raw */ }
    if (path.startsWith('~/')) {
      const home = /^(\/Users\/[^/]+)/.exec(parentPath ?? '')?.[1];
      if (home) path = home + path.slice(1);
    }
    if (!path.startsWith('/')) {
      if (!parentPath) return undefined;
      path = `${parentPath.replace(/\/$/, '')}/${path.replace(/^\.\//, '')}`;
    }

    const object = await MarkEdit.getFileObject(path);
    if (!object?.data) return undefined;
    return { bytes: await base64ToBytes(object.data), mime: object.mimeType ?? mimeFromExtension(path) };
  } catch (error) {
    console.warn('[vector-pdf] image load failed', src, error);
    return undefined;
  }
}

async function resolveImages(doc: Document) {
  const images = new Map<string, ImageResource>();
  const objectUrls: string[] = [];
  const imgs = Array.from(doc.querySelectorAll('img'));
  if (imgs.length === 0) {
    return { images, objectUrls };
  }

  let parentPath: string | undefined;
  try {
    parentPath = (await MarkEdit.getFileInfo?.())?.parentPath;
  } catch {
    parentPath = undefined;
  }

  let counter = 0;
  // The same image referenced several times is loaded and embedded once.
  const direct = new Map<Uint8Array, ImageResource>();
  const bySource = new Map<string, Promise<{ bytes: Uint8Array; mime: string } | undefined>>();
  const converted = new Map<Uint8Array, Promise<ImageResource | undefined>>();
  await Promise.all(imgs.map(async img => {
    const src = img.getAttribute('src');
    if (!src) return;
    let pending = bySource.get(src);
    if (!pending) {
      pending = loadImageBytes(src, parentPath);
      bySource.set(src, pending);
    }
    const loaded = await pending;
    if (!loaded) {
      // Don't let the layout frame request it again (an unresponsive host would stall layout).
      img.removeAttribute('src');
      img.removeAttribute('srcset');
      return;
    }

    const key = `i${counter++}`;
    img.setAttribute('data-vpdf-img', key);
    img.removeAttribute('srcset');
    img.removeAttribute('loading');
    const format = sniffFormat(loaded.bytes);
    if (format === 'svg') {
      // data: URLs keep SVG rasterization untainted; drawn later at the laid-out size.
      img.setAttribute('src', `data:image/svg+xml;base64,${bytesToBase64Small(loaded.bytes)}`);
      return;
    }

    const url = URL.createObjectURL(new Blob([loaded.bytes as BlobPart], { type: format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : loaded.mime }));
    objectUrls.push(url);
    img.setAttribute('src', url);

    // JPEGs with an EXIF rotation must be re-encoded upright (PDF viewers ignore EXIF).
    const needsConversion = (format !== 'png' && format !== 'jpeg') || (format === 'jpeg' && jpegOrientation(loaded.bytes) > 1);
    if (!needsConversion) {
      let resource = direct.get(loaded.bytes);
      if (!resource) {
        resource = { bytes: loaded.bytes, format: format as 'png' | 'jpeg' };
        direct.set(loaded.bytes, resource);
      }
      images.set(key, resource);
    } else {
      let job = converted.get(loaded.bytes);
      if (!job) {
        job = convertToPng(document, loaded.bytes, loaded.mime, undefined, undefined, format === 'jpeg' ? 'jpeg' : 'png');
        converted.set(loaded.bytes, job);
      }
      const resource = await job;
      if (resource) images.set(key, resource);
    }
  }));

  return { images, objectUrls };
}

function bytesToBase64Small(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(binary);
}

/** EXIF orientation (1–8) of a JPEG, or 1 when absent. */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xFF) return 1;
    const marker = bytes[offset + 1];
    const length = view.getUint16(offset + 2);
    if (marker === 0xE1 && bytes[offset + 4] === 0x45 && bytes[offset + 5] === 0x78 && bytes[offset + 6] === 0x69 && bytes[offset + 7] === 0x66) {
      const tiff = offset + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > bytes.length) break;
        if (view.getUint16(entry, little) === 0x0112) {
          return view.getUint16(entry + 8, little) || 1;
        }
      }
      return 1;
    }
    if (marker === 0xDA) return 1; // start of scan: no EXIF before image data
    offset += 2 + length;
  }
  return 1;
}
