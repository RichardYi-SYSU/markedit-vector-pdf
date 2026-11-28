import { MarkEdit } from 'markedit-api';
import { loadEffectiveSettings, mmToPt, pageSizePoints, validateSettings, type Settings } from './settings';
import { prepareHtml, MissingPreviewError } from './html';
import { layoutFrame, type LayoutFrame } from './frame';
import { Collector } from './paint/collect';
import { paginate } from './paginate';
import { writePdf, type PageGeometry } from './pdf/writer';
import { allInstances, releaseFontCaches, resetUsage, usageGeneration, useGlyph, type FontInstance } from './fonts/loader';
import { resolveGrapheme, clearResolutionCache } from './fonts/resolve';
import type { DisplayList, ImageResource, TextOp } from './paint/types';
import { bytesToBase64 } from './utils/base64';
import { localized } from './strings';

export type ExportOptions = {
  /** Keep the layout frame (harness snapshots). */
  keepLayout?: boolean;
  /** Show the save panel (default) or return the PDF. */
  interactive?: boolean;
  /** 'save' (default) or 'print'. */
  target?: 'save' | 'print';
  settings?: Partial<Settings>;
};

export type ExportResult = {
  pages: number;
  bytes: number;
  fonts: string[];
  timings: Record<string, number>;
  saved?: boolean;
  base64?: string;
};

export type RenderedPdf = {
  bytes: Uint8Array;
  pages: number;
  title: string;
  fileName: string;
  fonts: string[];
  timings: Record<string, number>;
};

/**
 * Reuses work between renders with different settings (the export dialog's live preview).
 * The measured display list only depends on the HTML and the content width; page height,
 * margins, page numbers and bookmarks are applied afterwards.
 */
export class RenderCache {
  key?: string;
  list?: DisplayList;
  dark = false;
  generation = -1;

  clear() {
    this.key = undefined;
    this.list = undefined;
  }
}

let busy = false;
let lastFrame: LayoutFrame | undefined;

export function lastLayoutFrame() {
  return lastFrame;
}

export function isExporting() {
  return busy;
}

/** Render the current document to PDF bytes. Throws on failure. */
export async function renderPdf(settings: Settings, cache?: RenderCache, keepLayout = false): Promise<RenderedPdf> {
  const timings: Record<string, number> = {};
  let t = performance.now();
  const mark = (name: string) => {
    const now = performance.now();
    timings[name] = Math.round(now - t);
    t = now;
    if ((window as unknown as { __vpdfDebug?: boolean }).__vpdfDebug) console.log(`[vector-pdf] ${name}: ${timings[name]}ms`);
  };

  cancelCacheRelease();
  const page = pageSizePoints(settings);
  let margins = {
    top: mmToPt(settings.margins.top),
    right: mmToPt(settings.margins.right),
    bottom: mmToPt(settings.margins.bottom),
    left: mmToPt(settings.margins.left),
  };
  // Margins that leave too little room for content fall back to proportional ones.
  if (page.width - margins.left - margins.right < page.width * 0.3 || page.height - margins.top - margins.bottom < page.height * 0.3) {
    const m = Math.min(page.width, page.height) * 0.08;
    margins = { top: m, right: m, bottom: m, left: m };
  }
  const scale = 0.75 * settings.scale;
  const contentWidthPx = (page.width - margins.left - margins.right) / scale;
  const contentHeightPx = (page.height - margins.top - margins.bottom) / scale;
  const dark = settings.colorScheme === 'dark' || (settings.colorScheme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const key = JSON.stringify([dark, settings.extraCss, Math.round(contentWidthPx * 100) / 100]);

  let list: DisplayList;
  let isDark: boolean;
  if (cache?.list && cache.key === key && cache.generation === usageGeneration() && !keepLayout) {
    list = cache.list;
    isDark = cache.dark;
    mark('cached');
  } else {
    cache?.clear();
    lastFrame?.dispose();
    lastFrame = undefined;
    let frame: LayoutFrame | undefined;
    let objectUrls: string[] = [];
    try {
      const prepared = await prepareHtml(settings, contentWidthPx);
      objectUrls = prepared.objectUrls;
      isDark = prepared.dark;
      mark('html');

      frame = await layoutFrame(prepared.html, contentWidthPx);
      mark('layout');

      await resetUsage();
      clearResolutionCache();
      const imageSources = new Map<Element, ImageResource>();
      frame.doc.querySelectorAll('[data-vpdf-img]').forEach(el => {
        const resource = prepared.images.get(el.getAttribute('data-vpdf-img')!);
        if (resource) imageSources.set(el, resource);
      });

      const collector = new Collector(frame.doc, imageSources);
      list = await collector.collect(frame.doc.body);
      mark('measure');
    } finally {
      objectUrls.forEach(url => URL.revokeObjectURL(url));
      if (frame) {
        if (keepLayout) lastFrame = frame; else frame.dispose();
      }
    }
    if (cache) {
      cache.key = key;
      cache.list = list;
      cache.dark = isDark;
      cache.generation = usageGeneration();
    }
  }

  const slices = paginate(list, contentHeightPx);
  mark('paginate');

  const geometry: PageGeometry = { width: page.width, height: page.height, margins, scale };
  const footers = settings.pageNumbers ? await buildPageNumbers(slices.length, geometry, isDark) : [];

  const instances = new Map<string, FontInstance>((await allInstances()).map(i => [i.key, i]));
  const baseName = await fileBaseName();
  const title = documentTitle(list.headings, baseName);
  const bytes = await writePdf(list, slices, {
    title,
    outline: settings.outline,
    geometry,
    instances,
    furniture: settings.pageNumbers ? { pageNumbers: true, footer: index => footers[index] } : undefined,
  });
  mark('write');
  scheduleCacheRelease();

  return {
    bytes,
    pages: slices.length,
    title,
    fileName: `${baseName ?? title ?? 'Untitled'}.pdf`,
    fonts: [...instances.values()].map(i => `${i.label} (${i.used.size})`),
    timings,
  };
}

/** Hand a rendered PDF to the save or print panel. Returns whether the user completed it. */
export async function deliverPdf(rendered: RenderedPdf, target: 'save' | 'print' = 'save'): Promise<boolean> {
  const base64 = bytesToBase64(rendered.bytes);
  if (target === 'print' && typeof MarkEdit.showPrintPanel === 'function') {
    return await MarkEdit.showPrintPanel({ type: 'pdf', data: base64, title: rendered.title });
  }
  return await MarkEdit.showSavePanel({ data: base64, fileName: rendered.fileName });
}

export async function showExportError(error: unknown) {
  console.error('[vector-pdf] export failed', error);
  if (error instanceof MissingPreviewError) {
    await MarkEdit.showAlert({ title: localized('missingPreviewTitle'), message: localized('missingPreviewMessage') });
  } else {
    await MarkEdit.showAlert({ title: localized('failedTitle'), message: String((error as Error)?.message ?? error) });
  }
}

/** Export without the dialog, using the remembered settings. */
export async function exportPdf(options: ExportOptions = {}): Promise<ExportResult | undefined> {
  if (busy) {
    return undefined;
  }

  busy = true;
  const indicator = showIndicator(localized('exporting'));
  try {
    const settings = validateSettings(options.settings ?? {}, await loadEffectiveSettings());
    const rendered = await renderPdf(settings, undefined, options.keepLayout);
    const result: ExportResult = {
      pages: rendered.pages,
      bytes: rendered.bytes.length,
      fonts: rendered.fonts,
      timings: rendered.timings,
    };

    indicator.remove();
    if (options.interactive === false) {
      result.base64 = bytesToBase64(rendered.bytes);
    } else {
      result.saved = await deliverPdf(rendered, options.target);
    }
    return result;
  } catch (error) {
    indicator.remove();
    await showExportError(error);
    return undefined;
  } finally {
    indicator.remove();
    busy = false;
  }
}

/** Serialize renders: the dialog and direct exports share font usage state. */
export async function withExportLock<T>(work: () => Promise<T>): Promise<T | undefined> {
  if (busy) return undefined;
  busy = true;
  try {
    return await work();
  } finally {
    busy = false;
  }
}

async function fileBaseName(): Promise<string | undefined> {
  try {
    const info = await MarkEdit.getFileInfo?.();
    const name = info?.filePath?.split('/').pop();
    return name ? name.replace(/\.[^.]+$/, '') : undefined;
  } catch {
    return undefined;
  }
}

function documentTitle(headings: { level: number; title: string }[], fallback?: string) {
  const h1 = headings.find(h => h.level === 1);
  return h1?.title || fallback || 'Untitled';
}

/** Page numbers ("n / N") centered in the bottom margin, drawn with the system font. */
async function buildPageNumbers(count: number, geometry: PageGeometry, dark: boolean): Promise<(TextOp[] | undefined)[]> {
  const size = 9;
  const style = { familyValue: '-apple-system', families: ['-apple-system'], weight: 400, italic: false, size };
  const color = dark ? { r: 0.6, g: 0.6, b: 0.6, a: 1 } : { r: 0.45, g: 0.45, b: 0.45, a: 1 };
  const out: (TextOp[] | undefined)[] = [];
  // Baseline inside the bottom margin, keeping the digits clear of the content area.
  const y = Math.max(2, Math.min(geometry.margins.bottom * 0.45, geometry.margins.bottom - size - 2));

  for (let p = 0; p < count; p++) {
    const label = `${p + 1} / ${count}`;
    const glyphs: { gid: number; advance: number; text: string; instance: FontInstance }[] = [];
    for (const ch of label) {
      const r = await resolveGrapheme(style, ch);
      if (r.kind !== 'font' || r.glyphs.length === 0) continue;
      for (const g of r.glyphs) {
        glyphs.push({ gid: g.gid, advance: g.advance, text: ch, instance: r.instance });
      }
    }
    if (glyphs.length === 0) {
      out.push(undefined);
      continue;
    }

    const width = glyphs.reduce((sum, g) => sum + g.advance, 0);
    let x = (geometry.width - width) / 2;
    const instance = glyphs[0].instance;
    const op: TextOp = { kind: 'text', fontKey: instance.key, size, color, glyphs: [], top: 0, bottom: 0 };
    for (const g of glyphs) {
      op.glyphs.push({ gid: useGlyph(g.instance, g.gid, g.text), x, y, text: g.text });
      x += g.advance;
    }
    out.push([op]);
  }

  return out;
}

/** A small, non-intrusive progress pill in the editor window. */
function showIndicator(text: string) {
  const el = document.createElement('div');
  el.textContent = text;
  el.setAttribute('role', 'status');
  el.style.cssText = [
    'position: fixed', 'right: 16px', 'bottom: 16px', 'z-index: 2147483647',
    'padding: 6px 12px', 'border-radius: 999px', 'font: 12px -apple-system, sans-serif',
    'background: rgba(0, 0, 0, 0.72)', 'color: #fff', 'pointer-events: none',
    'box-shadow: 0 2px 8px rgba(0,0,0,0.2)',
  ].join(';');
  document.body.appendChild(el);
  return { remove: () => el.remove() };
}

// Font files (PingFang alone is 78 MB) are cached for quick repeated exports, then released when idle.
let releaseTimer: ReturnType<typeof setTimeout> | undefined;

function cancelCacheRelease() {
  if (releaseTimer !== undefined) clearTimeout(releaseTimer);
  releaseTimer = undefined;
}

function scheduleCacheRelease() {
  cancelCacheRelease();
  releaseTimer = setTimeout(() => {
    releaseTimer = undefined;
    if (!busy) releaseFontCaches();
  }, 3 * 60 * 1000);
}
