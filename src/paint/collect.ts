import type { Atom, DisplayList, GlyphPlacement, Heading, ImageResource, Matrix, PaintOp, Rect, RGBA, TextOp } from './types';
import { parseLinearGradient, gradientForBox } from './gradient';
import { parseColor, sameColor, withAlpha } from './color';
import { rectPath, roundedRectPath, ellipsePath } from './geometry';
import { complexScript, resolveGrapheme, resolveRun, rtlScript, textStyleFrom, type FontResolution, type TextStyle } from '../fonts/resolve';
import { invisibleInstance, useGlyph } from '../fonts/loader';
import { paintSvg } from './svg';
import { bytesToImageResource, rasterizeElement } from './images';

export type CollectContext = {
  clips: Rect[];
  opacity: number;
  /** Visual scale of the content relative to its CSS size (SVG foreignObject, CSS transforms). */
  scale?: number;
  /** Blend mode inherited from SVG groups (PDF name, e.g. "Multiply"). */
  blend?: string;
};

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Walks the laid-out export document and records everything that needs to be painted.
 */
export class Collector {
  readonly ops: PaintOp[] = [];
  readonly atoms: Atom[] = [];
  readonly forcedBreaks: number[] = [];
  readonly headings: Heading[] = [];
  readonly anchors = new Map<string, number>();
  readonly images = new Map<string, ImageResource>();

  private readonly win: Window;
  private readonly ctx2d: CanvasRenderingContext2D;
  private readonly rasterCache = new Map<string, Promise<string | undefined>>();
  private imageCounter = 0;
  private readonly imageKeys = new Map<ImageResource, string>();
  private readonly metricsCache = new Map<string, { ascent: number; height: number }>();

  constructor(readonly doc: Document, readonly imageSources: Map<Element, ImageResource>) {
    this.win = doc.defaultView!;
    const canvas = doc.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    this.ctx2d = canvas.getContext('2d')!;
  }

  async collect(root: HTMLElement): Promise<DisplayList> {
    const body = this.doc.body;
    const background = parseColor(this.style(body).backgroundColor) ?? parseColor(this.style(this.doc.documentElement).backgroundColor);
    await this.walkElement(root, { clips: [], opacity: 1 });
    const height = Math.max(root.scrollHeight, root.getBoundingClientRect().bottom);
    return {
      ops: this.ops,
      atoms: this.atoms,
      forcedBreaks: this.forcedBreaks,
      headings: this.headings,
      anchors: this.anchors,
      images: this.images,
      width: root.getBoundingClientRect().width,
      height,
      background,
    };
  }

  style(el: Element) {
    return this.win.getComputedStyle(el);
  }

  // MARK: - Elements

  async walkElement(el: Element, ctx: CollectContext): Promise<void> {
    const cs = this.style(el);
    if (cs.display === 'none') {
      return;
    }

    if (el.classList.contains('katex-mathml') || el.classList.contains('code-copy-button')) {
      return;
    }

    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'HEAD' || tag === 'TITLE' || tag === 'META' || tag === 'LINK' || tag === 'NOSCRIPT') {
      return;
    }

    const visible = cs.visibility !== 'hidden' && cs.visibility !== 'collapse';
    const opacity = ctx.opacity * (parseFloat(cs.opacity) || (cs.opacity === '0' ? 0 : 1));
    if (opacity <= 0.001) {
      return;
    }

    // Content that is not rendered (e.g. the body of a closed <details>) has no layout boxes.
    if (cs.display !== 'contents' && el.getClientRects().length === 0) {
      return;
    }

    let scale = ctx.scale ?? 1;
    if (cs.transform && cs.transform !== 'none') {
      try {
        const m = new DOMMatrix(cs.transform);
        scale *= Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
      } catch {
        // ignore unparsable transforms
      }
    }

    const local: CollectContext = { ...ctx, opacity, scale };
    const bounds = el.getBoundingClientRect();

    this.recordStructure(el, cs, bounds);

    if (visible) {
      this.paintBox(el, cs, local);
    }

    if (el.namespaceURI === "http://www.w3.org/2000/svg" && el.localName === "svg") {
      if (visible) {
        this.atoms.push({ top: bounds.top, bottom: bounds.bottom });
        await paintSvg(this, el as SVGSVGElement, local);
      }
      return;
    }

    if (tag === 'IMG') {
      if (visible) {
        await this.paintImage(el as HTMLImageElement, cs, local);
      }
      return;
    }

    if (tag === 'INPUT') {
      if (visible) {
        this.paintInput(el as HTMLInputElement, cs, local);
      }
      return;
    }

    if (tag === 'CANVAS' || tag === 'VIDEO') {
      if (visible) {
        await this.paintRasterElement(el as HTMLElement, local);
      }
      return;
    }

    if (tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'AUDIO') {
      return;
    }

    if (visible && cs.display === 'list-item' && cs.listStyleType !== 'none') {
      await this.paintListMarker(el as HTMLElement, cs, local);
    }

    // A closed <details> only renders its summary (other content still reports layout boxes).
    const closedDetails = tag === 'DETAILS' && !(el as HTMLDetailsElement).open;

    // Overflow clipping for descendants.
    let childCtx = local;
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const clip = this.paddingBox(el, cs, bounds);
      childCtx = { ...local, clips: [...local.clips, clip] };
    }

    for (const child of Array.from(el.childNodes)) {
      if (closedDetails && !(child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName.toUpperCase() === 'SUMMARY')) {
        continue;
      }
      if (child.nodeType === Node.TEXT_NODE) {
        if (visible) {
          await this.paintText(child as Text, cs, childCtx);
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        await this.walkElement(child as Element, childCtx);
      }
    }
  }

  private recordStructure(el: Element, cs: CSSStyleDeclaration, bounds: DOMRect) {
    const tag = el.tagName.toUpperCase();
    if (el.id) {
      this.anchors.set(el.id, bounds.top);
    }
    if (tag === 'A' && el.getAttribute('name')) {
      this.anchors.set(el.getAttribute('name')!, bounds.top);
    }

    const heading = /^H([1-6])$/.exec(tag);
    if (heading && bounds.height > 0) {
      this.headings.push({
        level: Number(heading[1]),
        title: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
        id: el.id || undefined,
        top: bounds.top,
      });
      this.atoms.push({ top: bounds.top, bottom: bounds.bottom, keepWithNext: true });
    }

    if (tag === 'TR' || tag === 'IMG' || el.classList.contains('katex-display') || tag === 'HR') {
      if (bounds.height > 0) {
        // Keep table header rows with the first body row.
        const headerRow = tag === 'TR' && (el.parentElement?.tagName.toUpperCase() === 'THEAD' || Array.from(el.children).every(c => c.tagName.toUpperCase() === 'TH'));
        this.atoms.push({ top: bounds.top, bottom: bounds.bottom, keepWithNext: headerRow });
      }
    }

    const breakBefore = cs.getPropertyValue('break-before') || cs.getPropertyValue('page-break-before');
    const breakAfter = cs.getPropertyValue('break-after') || cs.getPropertyValue('page-break-after');
    if (/^(page|always|left|right|recto|verso)$/.test(breakBefore)) {
      this.forcedBreaks.push(bounds.top);
    }
    if (/^(page|always|left|right|recto|verso)$/.test(breakAfter)) {
      this.forcedBreaks.push(bounds.bottom);
    }

    if (tag === 'A') {
      const href = el.getAttribute('href');
      if (href) {
        const targetId = href.startsWith('#') ? decodeURIComponent(href.slice(1)) : undefined;
        const url = targetId === undefined && /^(https?:|mailto:|tel:|ftp:)/i.test(href) ? href : undefined;
        if (targetId !== undefined || url) {
          // Inline links only report their line boxes; include images and SVGs inside them.
          const replaced = Array.from(el.querySelectorAll('img, svg')).map(e => e.getBoundingClientRect());
          for (const r of [...Array.from(el.getClientRects()), ...replaced]) {
            if (r.width > 0 && r.height > 0) {
              this.ops.push({ kind: 'link', rect: { x: r.left, y: r.top, w: r.width, h: r.height }, url, targetId, top: r.top, bottom: r.bottom });
            }
          }
        }
      }
    }
  }

  // MARK: - Boxes

  private paddingBox(el: Element, cs: CSSStyleDeclaration, bounds: DOMRect): Rect {
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    void el;
    return { x: bounds.left + bl, y: bounds.top + bt, w: Math.max(0, bounds.width - bl - br), h: Math.max(0, bounds.height - bt - bb) };
  }

  private paintBox(el: Element, cs: CSSStyleDeclaration, ctx: CollectContext) {
    const bg = parseColor(cs.backgroundColor);
    const gradient = parseLinearGradient(cs.backgroundImage);
    const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map(side => {
      const style = cs.getPropertyValue(`border-${side.toLowerCase()}-style`);
      const width = parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) || 0;
      const color = parseColor(cs.getPropertyValue(`border-${side.toLowerCase()}-color`));
      return { style, width: style === 'none' || style === 'hidden' ? 0 : width * (ctx.scale ?? 1), color };
    });
    const hasBorder = sides.some(s => s.width > 0 && s.color);
    if (!bg && !hasBorder && !gradient) {
      return;
    }

    const isInline = cs.display === 'inline';
    // WebKit paints nothing for an inline box that only wraps block-level children.
    if (isInline && Array.from(el.children).some(c => !this.style(c).display.startsWith('inline') && this.style(c).display !== 'none')) {
      return;
    }
    const rects = isInline ? Array.from(el.getClientRects()) : [el.getBoundingClientRect()];
    for (let index = 0; index < rects.length; index++) {
      const r = rects[index];
      if (r.width <= 0 || r.height <= 0) {
        continue;
      }

      const radii = this.radii(cs, r.width / (ctx.scale ?? 1), r.height / (ctx.scale ?? 1)).map(([x, y]) => [x * (ctx.scale ?? 1), y * (ctx.scale ?? 1)] as [number, number]);
      // Inline fragments only round the outer ends (box-decoration-break: slice).
      if (isInline && rects.length > 1) {
        if (index > 0) { radii[0] = [0, 0]; radii[3] = [0, 0]; }
        if (index < rects.length - 1) { radii[1] = [0, 0]; radii[2] = [0, 0]; }
      }

      if (bg) {
        const fill = withAlpha(bg, ctx.opacity);
        if (fill) {
          this.ops.push({ kind: 'path', path: roundedRectPath(r.left, r.top, r.width, r.height, radii), fill, clips: ctx.clips, top: r.top, bottom: r.bottom });
        }
      }

      if (gradient) {
        const path = roundedRectPath(r.left, r.top, r.width, r.height, radii);
        this.ops.push({ kind: 'path', path, gradient: gradientForBox(gradient, r, ctx.opacity), clips: ctx.clips, top: r.top, bottom: r.bottom });
      }

      if (hasBorder) {
        this.paintBorders(r, sides, radii, ctx, isInline && rects.length > 1 ? { first: index === 0, last: index === rects.length - 1 } : undefined);
      }
    }
  }

  private radii(cs: CSSStyleDeclaration, w: number, h: number): [number, number][] {
    return (['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const).map(corner => {
      const raw = cs.getPropertyValue(`border-${corner}-radius`).trim();
      const parts = raw.split(/\s+/);
      const parse = (v: string | undefined, ref: number) => !v ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * ref : parseFloat(v) || 0;
      const rx = parse(parts[0], w);
      const ry = parts[1] !== undefined ? parse(parts[1], h) : parse(parts[0], h);
      return [rx, ry] as [number, number];
    });
  }

  private paintBorders(
    r: DOMRect,
    sides: { style: string; width: number; color?: RGBA }[],
    radii: [number, number][],
    ctx: CollectContext,
    fragment?: { first: boolean; last: boolean },
  ) {
    const [top, right, bottom, left] = sides;
    if (fragment) {
      if (!fragment.first) left.width = 0;
      if (!fragment.last) right.width = 0;
    }

    const uniform = sides.every(s => s.width === top.width && s.style === top.style && s.color && top.color && sameColor(s.color, top.color));
    const rounded = radii.some(([x, y]) => x > 0 || y > 0);
    const dashed = (style: string, width: number) => style === 'dashed' ? [width * 3, width * 3] : style === 'dotted' ? [width, width] : undefined;

    if (uniform && top.width > 0 && top.color && (rounded || top.style === 'solid' || top.style === 'dashed' || top.style === 'dotted')) {
      const w = top.width;
      const inset = w / 2;
      const color = withAlpha(top.color, ctx.opacity);
      if (!color) return;
      const innerRadii = radii.map(([x, y]) => [Math.max(0, x - inset), Math.max(0, y - inset)] as [number, number]);
      this.ops.push({
        kind: 'path',
        path: roundedRectPath(r.left + inset, r.top + inset, r.width - w, r.height - w, innerRadii),
        stroke: { color, width: w, dash: dashed(top.style, w) },
        clips: ctx.clips,
        top: r.top,
        bottom: r.bottom,
      });
      return;
    }

    // Per side: draw each border as a trapezoid-free rectangle (adequate for square corners).
    const push = (x: number, y: number, w: number, h: number, side: { style: string; color?: RGBA }) => {
      if (w <= 0 || h <= 0 || !side.color) return;
      const color = withAlpha(side.color, ctx.opacity);
      if (!color) return;
      const dash = dashed(side.style, Math.min(w, h));
      if (dash) {
        const horizontal = w >= h;
        const t = horizontal ? h : w;
        const path = horizontal
          ? [{ op: 'M' as const, x, y: y + t / 2 }, { op: 'L' as const, x: x + w, y: y + t / 2 }]
          : [{ op: 'M' as const, x: x + t / 2, y }, { op: 'L' as const, x: x + t / 2, y: y + h }];
        this.ops.push({ kind: 'path', path, stroke: { color, width: t, dash }, clips: ctx.clips, top: y, bottom: y + h });
      } else {
        this.ops.push({ kind: 'path', path: rectPath(x, y, w, h), fill: color, clips: ctx.clips, top: y, bottom: y + h });
      }
    };

    if (top.width > 0) push(r.left, r.top, r.width, top.width, top);
    if (bottom.width > 0) push(r.left, r.bottom - bottom.width, r.width, bottom.width, bottom);
    if (left.width > 0) push(r.left, r.top + top.width, left.width, r.height - top.width - bottom.width, left);
    if (right.width > 0) push(r.right - right.width, r.top + top.width, right.width, r.height - top.width - bottom.width, right);
  }

  // MARK: - Replaced elements

  private contentBox(el: Element, cs: CSSStyleDeclaration): Rect {
    const r = el.getBoundingClientRect();
    const px = (v: string) => parseFloat(v) || 0;
    const l = px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const t = px(cs.borderTopWidth) + px(cs.paddingTop);
    const rr = px(cs.borderRightWidth) + px(cs.paddingRight);
    const b = px(cs.borderBottomWidth) + px(cs.paddingBottom);
    return { x: r.left + l, y: r.top + t, w: Math.max(0, r.width - l - rr), h: Math.max(0, r.height - t - b) };
  }

  private async paintImage(img: HTMLImageElement, cs: CSSStyleDeclaration, ctx: CollectContext) {
    const box = this.contentBox(img, cs);
    if (box.w <= 0 || box.h <= 0) {
      return;
    }

    let resource = this.imageSources.get(img);
    if (!resource) {
      // Not preloaded (e.g. remote image without CORS): try drawing the decoded element.
      resource = await rasterizeElement(img, box.w, box.h);
    }

    if (!resource) {
      return;
    }

    let key = this.imageKeys.get(resource);
    if (!key) {
      key = `img${this.imageCounter++}`;
      this.imageKeys.set(resource, key);
      this.images.set(key, resource);
    }

    // object-fit
    let { x, y, w, h } = box;
    const fit = cs.objectFit;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    let clips = ctx.clips;
    if (nw > 0 && nh > 0 && fit && fit !== 'fill') {
      const scaleX = box.w / nw, scaleY = box.h / nh;
      let s = fit === 'contain' ? Math.min(scaleX, scaleY) : fit === 'cover' ? Math.max(scaleX, scaleY) : fit === 'none' ? 1 : Math.min(1, Math.min(scaleX, scaleY));
      if (fit === 'scale-down') s = Math.min(1, Math.min(scaleX, scaleY));
      w = nw * s; h = nh * s;
      x = box.x + (box.w - w) / 2; y = box.y + (box.h - h) / 2;
      clips = [...clips, box];
    }

    this.ops.push({ kind: 'image', imageKey: key, x, y, w, h, opacity: ctx.opacity < 1 ? ctx.opacity : undefined, clips, top: y, bottom: y + h });
  }

  private async paintRasterElement(el: HTMLElement, ctx: CollectContext) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const resource = await rasterizeElement(el, r.width, r.height);
    if (!resource) return;
    const key = `img${this.imageCounter++}`;
    this.images.set(key, resource);
    this.atoms.push({ top: r.top, bottom: r.bottom });
    this.ops.push({ kind: 'image', imageKey: key, x: r.left, y: r.top, w: r.width, h: r.height, clips: ctx.clips, top: r.top, bottom: r.bottom });
  }

  private paintInput(input: HTMLInputElement, cs: CSSStyleDeclaration, ctx: CollectContext) {
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    if (type !== 'checkbox' && type !== 'radio') {
      return;
    }

    const r = input.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    this.atoms.push({ top: r.top, bottom: r.bottom });

    // Approximate the macOS (light) control appearance.
    const size = Math.min(r.width, r.height);
    const x = r.left + (r.width - size) / 2;
    const y = r.top + (r.height - size) / 2;
    const accent = parseColor(cs.accentColor !== 'auto' ? cs.accentColor : '') ?? { r: 0, g: 0.478, b: 1, a: 1 };
    const checked = input.checked || input.hasAttribute('checked');
    const dim = input.disabled ? 0.5 : 1;
    const o = ctx.opacity * dim;

    if (type === 'radio') {
      const path = ellipsePath(x + size / 2, y + size / 2, size / 2 - 0.5, size / 2 - 0.5);
      if (checked) {
        this.ops.push({ kind: 'path', path, fill: withAlpha(accent, o), clips: ctx.clips, top: y, bottom: y + size });
        this.ops.push({ kind: 'path', path: ellipsePath(x + size / 2, y + size / 2, size * 0.18, size * 0.18), fill: withAlpha({ r: 1, g: 1, b: 1, a: 1 }, o), clips: ctx.clips, top: y, bottom: y + size });
      } else {
        this.ops.push({ kind: 'path', path, fill: withAlpha({ r: 1, g: 1, b: 1, a: 1 }, o), stroke: { color: withAlpha({ r: 0, g: 0, b: 0, a: 0.25 }, o)!, width: 1 }, clips: ctx.clips, top: y, bottom: y + size });
      }
      return;
    }

    const radius = size * 0.22;
    const box = roundedRectPath(x + 0.5, y + 0.5, size - 1, size - 1, [[radius, radius], [radius, radius], [radius, radius], [radius, radius]]);
    if (checked) {
      this.ops.push({ kind: 'path', path: box, fill: withAlpha(accent, o), clips: ctx.clips, top: y, bottom: y + size });
      const s = size;
      this.ops.push({
        kind: 'path',
        path: [
          { op: 'M', x: x + s * 0.25, y: y + s * 0.53 },
          { op: 'L', x: x + s * 0.43, y: y + s * 0.7 },
          { op: 'L', x: x + s * 0.76, y: y + s * 0.3 },
        ],
        stroke: { color: withAlpha({ r: 1, g: 1, b: 1, a: 1 }, o)!, width: Math.max(1.2, s * 0.12), cap: 'round', join: 'round' },
        clips: ctx.clips,
        top: y,
        bottom: y + size,
      });
    } else {
      this.ops.push({ kind: 'path', path: box, fill: withAlpha({ r: 1, g: 1, b: 1, a: 1 }, o), stroke: { color: withAlpha({ r: 0, g: 0, b: 0, a: 0.28 }, o)!, width: 1 }, clips: ctx.clips, top: y, bottom: y + size });
    }
  }

  // MARK: - List markers

  private async paintListMarker(li: HTMLElement, cs: CSSStyleDeclaration, ctx: CollectContext) {
    const first = this.firstLine(li);
    if (!first) {
      return;
    }

    const markerStyle = this.win.getComputedStyle(li, '::marker');
    const color = parseColor(markerStyle.color) ?? parseColor(cs.color);
    if (!color) return;
    const fill = withAlpha(color, ctx.opacity);
    if (!fill) return;

    const liBox = li.getBoundingClientRect();
    const contentLeft = liBox.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0);
    const type = cs.listStyleType;
    const fontSize = parseFloat(cs.fontSize) || 16;
    const ascent = this.ascentFor(cs);

    if (type === 'disc' || type === 'circle' || type === 'square') {
      // WebKit draws shape markers sized from the font ascent.
      const size = Math.round(ascent * 2 / 3 + 1) / 2 * 1;
      const d = Math.max(2, size);
      const right = contentLeft - Math.round(fontSize * 0.72);
      const cx = right - d / 2;
      const cy = first.baseline - ascent + 3 * (ascent - ascent * 2 / 3) / 2 + d / 2;
      if (type === 'square') {
        this.ops.push({ kind: 'path', path: rectPath(cx - d / 2, cy - d / 2, d, d), fill, clips: ctx.clips, top: cy - d / 2, bottom: cy + d / 2 });
      } else if (type === 'circle') {
        this.ops.push({ kind: 'path', path: ellipsePath(cx, cy, d / 2 - 0.5, d / 2 - 0.5), stroke: { color: fill, width: 1 }, clips: ctx.clips, top: cy - d / 2, bottom: cy + d / 2 });
      } else {
        this.ops.push({ kind: 'path', path: ellipsePath(cx, cy, d / 2, d / 2), fill, clips: ctx.clips, top: cy - d / 2, bottom: cy + d / 2 });
      }
      return;
    }

    if (type === 'disclosure-open' || type === 'disclosure-closed') {
      const size = ascent * 0.8;
      const inside = cs.listStylePosition === 'inside';
      const right = inside ? contentLeft + size * 0.95 : contentLeft - fontSize * 0.35;
      const cy = first.baseline - ascent * 0.38;
      const path = type === 'disclosure-closed'
        ? [{ op: 'M' as const, x: right - size * 0.85, y: cy - size / 2 }, { op: 'L' as const, x: right, y: cy }, { op: 'L' as const, x: right - size * 0.85, y: cy + size / 2 }, { op: 'Z' as const }]
        : [{ op: 'M' as const, x: right - size, y: cy - size * 0.42 }, { op: 'L' as const, x: right, y: cy - size * 0.42 }, { op: 'L' as const, x: right - size / 2, y: cy + size * 0.43 }, { op: 'Z' as const }];
      this.ops.push({ kind: 'path', path, fill, clips: ctx.clips, top: cy - size, bottom: cy + size });
      return;
    }

    const label = this.markerText(li, type);
    if (!label) return;

    const markerCs = markerStyle.fontFamily ? markerStyle : cs;
    const style = textStyleFrom(markerCs);
    this.setCanvasFont(markerCs);
    const width = this.ctx2d.measureText(label).width;
    const gap = this.ctx2d.measureText(' ').width;
    const x = cs.listStylePosition === 'inside' ? contentLeft : contentLeft - gap - width - Math.round(fontSize * 0.3);
    await this.emitString(label, style, markerCs, x, first.baseline, fill, ctx);
  }

  private markerText(li: HTMLElement, type: string): string | undefined {
    const list = li.parentElement;
    let index = 1;
    if (list && list.tagName === 'OL') {
      const ol = list as HTMLOListElement;
      const items = Array.from(ol.children).filter(c => c.tagName === 'LI');
      const reversed = ol.reversed;
      const start = ol.hasAttribute('start') ? ol.start : (reversed ? items.length : 1);
      let value = start;
      for (const item of items) {
        const explicit = item.getAttribute('value');
        if (explicit !== null && !Number.isNaN(parseInt(explicit, 10))) {
          value = parseInt(explicit, 10);
        }
        if (item === li) {
          break;
        }
        value += reversed ? -1 : 1;
      }
      index = value;
    } else {
      const explicit = li.getAttribute('value');
      if (explicit !== null) index = parseInt(explicit, 10) || 1;
    }

    const roman = (n: number) => {
      const map: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
      let out = '';
      for (const [v, s] of map) { while (n >= v) { out += s; n -= v; } }
      return out;
    };
    const alpha = (n: number) => {
      let out = '';
      while (n > 0) { n -= 1; out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26); }
      return out;
    };

    switch (type) {
      case 'decimal': return `${index}.`;
      case 'decimal-leading-zero': return `${index < 10 ? '0' : ''}${index}.`;
      case 'lower-alpha': case 'lower-latin': return `${alpha(index)}.`;
      case 'upper-alpha': case 'upper-latin': return `${alpha(index).toUpperCase()}.`;
      case 'lower-roman': return `${roman(index)}.`;
      case 'upper-roman': return `${roman(index).toUpperCase()}.`;
      case 'cjk-decimal': return `${index}、`;
      default: return `${index}.`;
    }
  }

  /** Baseline of the first rendered line inside an element. */
  private firstLine(el: Element): { baseline: number } | undefined {
    const walker = this.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const e = node as Element;
          const tag = e.tagName.toUpperCase();
          if (tag === 'UL' || tag === 'OL') return NodeFilter.FILTER_REJECT;
          if (tag === 'IMG' || tag === 'SVG' || tag === 'INPUT') return NodeFilter.FILTER_ACCEPT;
          return NodeFilter.FILTER_SKIP;
        }
        return /\S/.test((node as Text).data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });

    const node = walker.nextNode();
    if (!node) return undefined;
    if (node.nodeType === Node.TEXT_NODE) {
      const range = this.doc.createRange();
      range.selectNodeContents(node);
      const rect = Array.from(range.getClientRects()).find(r => r.width > 0);
      if (!rect) return undefined;
      const parent = (node as Text).parentElement!;
      return { baseline: rect.top + this.ascentFor(this.style(parent)) };
    }

    const r = (node as Element).getBoundingClientRect();
    return { baseline: r.bottom };
  }

  // MARK: - Text

  setCanvasFont(cs: CSSStyleDeclaration) {
    const c = this.ctx2d;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontStretch && cs.fontStretch !== '100%' ? cs.fontStretch + ' ' : ''}${cs.fontSize} ${cs.fontFamily}`;
    if (c.font !== font) {
      c.font = font;
    }
    const anyCtx = c as unknown as Record<string, string>;
    const ls = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    if ('letterSpacing' in c && anyCtx.letterSpacing !== ls) anyCtx.letterSpacing = ls;
    const ws = cs.wordSpacing === 'normal' ? '0px' : cs.wordSpacing;
    if ('wordSpacing' in c && anyCtx.wordSpacing !== ws) anyCtx.wordSpacing = ws;
    if ('fontKerning' in c) anyCtx.fontKerning = cs.fontKerning === 'none' ? 'none' : 'normal';
  }

  ascentFor(cs: CSSStyleDeclaration): number {
    return this.metricsFor(cs).ascent;
  }

  /** Rounded font ascent and content height WebKit uses for text boxes (canvas reports the same values). */
  metricsFor(cs: CSSStyleDeclaration): { ascent: number; height: number } {
    const key = `${cs.fontStyle}|${cs.fontWeight}|${cs.fontSize}|${cs.fontFamily}`;
    const cached = this.metricsCache.get(key);
    if (cached) return cached;
    this.setCanvasFont(cs);
    const m = this.ctx2d.measureText('x');
    const size = parseFloat(cs.fontSize) || 16;
    const ascent = m.fontBoundingBoxAscent ?? size * 0.9;
    const descent = m.fontBoundingBoxDescent ?? size * 0.25;
    const value = { ascent, height: ascent + descent };
    this.metricsCache.set(key, value);
    return value;
  }

  private async paintText(node: Text, cs: CSSStyleDeclaration, ctx: CollectContext) {
    const text = node.data;
    if (!text) return;

    const color = parseColor(cs.getPropertyValue('-webkit-text-fill-color')) ?? parseColor(cs.color);
    if (!color) return;
    const fill = withAlpha(color, ctx.opacity);
    if (!fill) return;

    const range = this.doc.createRange();
    range.selectNodeContents(node);
    const fragments = Array.from(range.getClientRects()).filter(r => r.width > 0.01 && r.height > 0);
    if (fragments.length === 0) return;

    const scale = ctx.scale ?? 1;
    const style = textStyleFrom(cs, scale);
    const ascent = this.ascentFor(cs) * scale;
    const preserve = /^(pre|pre-wrap|break-spaces)$/.test(cs.whiteSpace) || cs.getPropertyValue('white-space-collapse') === 'preserve';
    const transform = cs.textTransform;
    const offsets = this.fragmentOffsets(node, fragments);
    const tabSize = parseFloat(cs.tabSize) || 8;
    const lineOrigin = this.lineOrigin(node);

    for (let i = 0; i < fragments.length; i++) {
      const frag = fragments[i];
      const [start, end] = offsets[i];
      let raw = text.slice(start, end);
      const baseline = frag.top + ascent;
      this.atoms.push({ top: frag.top, bottom: frag.bottom });

      if (complexScript.test(raw)) {
        await this.paintComplexFragment(node, start, end, frag, cs, style, baseline, fill, ctx);
        this.paintDecorations(cs, frag, baseline, style, fill, ctx);
        continue;
      }

      if (!preserve) {
        raw = raw.replace(/[\t\n\r\f ]+/g, ' ');
      } else {
        raw = raw.replace(/\n/g, '');
      }

      raw = applyTextTransform(raw, transform);
      if (raw.length === 0) continue;

      this.setCanvasFont(cs);
      const measure = (s: string) => this.ctx2d.measureText(s).width * scale;
      const spaceWidth = measure(' ');

      // Choose leading/trailing space trimming that best matches WebKit's fragment width.
      let rendered = raw;
      if (!preserve) {
        const options = [raw, raw.replace(/^ /, ''), raw.replace(/ $/, ''), raw.trim()];
        let best = raw, bestDiff = Infinity;
        for (const option of options) {
          if (!option) continue;
          const diff = Math.abs(this.widthWithTabs(option, measure, frag.left, lineOrigin, tabSize, spaceWidth) - frag.width);
          if (diff < bestDiff - 0.01) { best = option; bestDiff = diff; }
        }
        rendered = best;
      }

      if (rendered.length === 0) continue;

      const graphemes = Array.from(segmenter.segment(rendered), seg => ({ index: seg.index, text: seg.segment }));
      const positions = this.glyphPositions(rendered, graphemes, measure, frag.left, lineOrigin, tabSize, spaceWidth);
      const total = positions[positions.length - 1];
      let scaleFactor = 1;
      let justifyExtra = 0;
      const spaceCount = graphemes.filter(g => g.text === ' ').length;
      if (Math.abs(total - frag.width) > 0.75) {
        if ((cs.textAlign === 'justify' || cs.textAlignLast === 'justify') && spaceCount > 0 && frag.width > total) {
          justifyExtra = (frag.width - total) / spaceCount;
        } else if (total > 0) {
          scaleFactor = frag.width / total;
        }
      }

      let spacesSeen = 0;
      const placements: { x: number; text: string; width: number }[] = graphemes.map((g, gi) => {
        const x = frag.left + positions[gi] * scaleFactor + spacesSeen * justifyExtra;
        if (g.text === ' ') spacesSeen++;
        const nx = frag.left + positions[gi + 1] * scaleFactor + spacesSeen * justifyExtra;
        return { x, text: g.text, width: nx - x };
      });

      await this.emitGlyphs(placements, style, cs, baseline, fill, ctx);
      this.paintDecorations(cs, frag, baseline, style, fill, ctx);
    }
  }

  /**
   * Text in scripts that need shaping or bidi (Arabic, Hebrew, Thai, Indic…): shape each word as a whole
   * and fit it into the box WebKit laid it out in, which already reflects visual (bidi) order.
   */
  private async paintComplexFragment(
    node: Text, start: number, end: number, frag: DOMRect, cs: CSSStyleDeclaration,
    style: TextStyle, baseline: number, fill: RGBA, ctx: CollectContext,
  ) {
    const text = node.data;
    const range = this.doc.createRange();
    const wordPattern = /\S+/g;
    const slice = text.slice(start, end);
    let match: RegExpExecArray | null;
    while ((match = wordPattern.exec(slice)) !== null) {
      const ws = start + match.index;
      const we = ws + match[0].length;
      range.setStart(node, ws);
      range.setEnd(node, we);
      const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.top < frag.bottom - 0.5 && r.bottom > frag.top + 0.5);
      if (rects.length === 0) continue;
      const left = Math.min(...rects.map(r => r.left));
      const right = Math.max(...rects.map(r => r.right));
      const word = applyTextTransform(match[0], cs.textTransform);

      if (!complexScript.test(word)) {
        // A Latin word inside RTL text: measure it on its own.
        this.setCanvasFont(cs);
        const scale = ctx.scale ?? 1;
        const measure = (s: string) => this.ctx2d.measureText(s).width * scale;
        const graphemes = Array.from(segmenter.segment(word), seg => ({ index: seg.index, text: seg.segment }));
        const positions = this.glyphPositions(word, graphemes, measure, left, left, 8, measure(' '));
        const total = positions[positions.length - 1] || 1;
        // Word boxes next to RTL runs can include bidi spacing; anchor at the first character instead.
        range.setStart(node, ws);
        range.setEnd(node, ws + (graphemes[0]?.text.length ?? 1));
        const firstRect = Array.from(range.getClientRects()).find(r => r.width > 0 && r.top < frag.bottom - 0.5 && r.bottom > frag.top + 0.5);
        const origin = firstRect ? firstRect.left : left;
        const f = Math.min(1, (right - origin) / total);
        const placements = graphemes.map((g, gi) => ({ x: origin + positions[gi] * f, text: g.text, width: (positions[gi + 1] - positions[gi]) * f }));
        await this.emitGlyphs(placements, style, cs, baseline, fill, ctx);
        continue;
      }

      const resolution = await resolveRun(style, word);
      if (!resolution || resolution.glyphs.length === 0) {
        // Fall back to per-grapheme drawing across the word box.
        const graphemes = Array.from(segmenter.segment(word), seg => seg.segment);
        const w = (right - left) / Math.max(1, graphemes.length);
        const rtl = rtlScript.test(word);
        const placements = graphemes.map((g, gi) => ({ x: rtl ? right - (gi + 1) * w : left + gi * w, text: g, width: w }));
        await this.emitGlyphs(placements, style, cs, baseline, fill, ctx);
        continue;
      }

      const advance = resolution.glyphs.reduce((sum, g) => sum + g.advance, 0) || 1;
      const f = (right - left) / advance;
      let pen = left;
      const glyphs = resolution.glyphs.map(g => {
        const placed = { gid: g.gid, x: pen + g.xOffset * f, y: baseline - g.yOffset, text: g.text };
        pen += g.advance * f;
        return placed;
      });
      this.pushShaped(resolution, glyphs, style, baseline, fill, ctx);
    }
  }

  /** Content-left of the nearest block container, for tab stops. */
  private lineOrigin(node: Node): number {
    let el: Element | null = node.parentElement;
    while (el) {
      const cs = this.style(el);
      if (!cs.display.startsWith('inline')) {
        const r = el.getBoundingClientRect();
        return r.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0);
      }
      el = el.parentElement;
    }
    return 0;
  }

  private widthWithTabs(s: string, measure: (s: string) => number, left: number, origin: number, tabSize: number, spaceWidth: number) {
    if (!s.includes('\t')) return measure(s);
    const p = this.glyphPositions(s, [{ index: 0, text: s[0] }], measure, left, origin, tabSize, spaceWidth);
    return p[p.length - 1];
  }

  /**
   * Pen x (relative to the fragment start) of each grapheme, plus the total width as the last element.
   *
   * The position of grapheme i is measured as width(prefix including i) − width(i alone), which keeps the
   * kerning between i−1 and i (a plain prefix width would not). Tabs advance to the next tab stop
   * measured from the block's content-left.
   */
  private glyphPositions(
    s: string,
    graphemes: { index: number; text: string }[],
    measure: (s: string) => number,
    left: number,
    origin: number,
    tabSize: number,
    spaceWidth: number,
  ): number[] {
    const stop = tabSize * spaceWidth;
    const out: number[] = [];
    let segStart = 0;
    let segX = 0;
    for (const g of graphemes) {
      const end = g.index + g.text.length;
      if (g.text === '\t') {
        out.push(segX + (g.index > segStart ? measure(s.slice(segStart, g.index)) : 0));
        const before = out[out.length - 1];
        const absolute = left + before - origin;
        const next = (Math.floor(absolute / stop + 1e-6) + 1) * stop;
        segX = next - (left - origin);
        segStart = end;
        continue;
      }
      const withGlyph = measure(s.slice(segStart, end));
      out.push(segX + Math.max(0, withGlyph - measure(g.text)));
    }
    out.push(segX + (s.length > segStart ? measure(s.slice(segStart)) : 0));
    return out;
  }

  private fragmentOffsets(node: Text, fragments: DOMRect[]): [number, number][] {
    const len = node.data.length;
    if (fragments.length === 1) {
      return [[0, len]];
    }

    const range = this.doc.createRange();
    const fragmentOf = (offset: number): number | undefined => {
      for (let k = offset; k < Math.min(len, offset + 12); k++) {
        range.setStart(node, k);
        range.setEnd(node, k + 1);
        const rects = Array.from(range.getClientRects()).filter(r => r.height > 0);
        const rect = rects.find(r => r.width > 0) ?? rects[0];
        if (!rect) continue;
        const cy = rect.top + rect.height / 2;
        let best = -1, bestDist = Infinity;
        for (let f = 0; f < fragments.length; f++) {
          const fr = fragments[f];
          const inside = cy >= fr.top - 0.5 && cy <= fr.bottom + 0.5 && rect.left >= fr.left - 1 && rect.left <= fr.right + 1;
          const dist = inside ? 0 : Math.abs(cy - (fr.top + fr.height / 2)) + Math.abs(rect.left - fr.left) * 0.01;
          if (dist < bestDist) { bestDist = dist; best = f; }
        }
        return best;
      }
      return undefined;
    };

    const starts: number[] = [0];
    let lo = 0;
    for (let f = 1; f < fragments.length; f++) {
      // Find first offset whose fragment index >= f.
      let a = lo, b = len;
      while (a < b) {
        const mid = (a + b) >> 1;
        const idx = fragmentOf(mid);
        if (idx === undefined || idx >= f) {
          b = mid;
        } else {
          a = mid + 1;
        }
      }
      starts.push(a);
      lo = a;
    }

    return starts.map((s, i) => [s, i + 1 < starts.length ? starts[i + 1] : len] as [number, number]);
  }

  /** Emit glyphs for positioned graphemes, splitting into runs per font instance. */
  async emitGlyphs(
    placements: { x: number; text: string; width: number }[],
    style: TextStyle,
    cs: CSSStyleDeclaration,
    baseline: number,
    fill: RGBA,
    ctx: CollectContext,
    transform?: Matrix,
  ) {
    for (const p of placements) {
      const resolution = await resolveGrapheme(style, p.text);
      if (resolution.kind === 'raster') {
        await this.emitRaster(p, cs, style.size, baseline, fill, ctx, transform);
        continue;
      }

      let penX = p.x;
      const glyphs = resolution.glyphs.map((g, i) => {
        const placed = { gid: g.gid, x: penX + g.xOffset, y: baseline - g.yOffset, text: i === 0 ? p.text : '' };
        penX += g.advance;
        return placed;
      });
      this.pushShaped(resolution, glyphs, style, baseline, fill, ctx, transform);
    }
  }

  /** Append shaped glyphs (source glyph ids) to the display list, merging with the previous run when possible. */
  private pushShaped(
    resolution: FontResolution,
    glyphs: { gid: number; x: number; y: number; text: string }[],
    style: TextStyle,
    baseline: number,
    fill: RGBA,
    ctx: CollectContext,
    transform?: Matrix,
  ) {
    if (glyphs.length === 0) return;
    const { instance, syntheticBold, syntheticOblique } = resolution;
    const skew = syntheticOblique ? Math.tan((14 * Math.PI) / 180) : undefined;
    const embolden = syntheticBold ? style.size / 24 : undefined;
    const last = this.ops[this.ops.length - 1];
    let run: TextOp;
    if (last && last.kind === 'text' && last.fontKey === instance.key && last.size === style.size && last.skew === skew
      && last.emboldenWidth === embolden && last.transform === transform && last.clips === ctx.clips && last.blend === ctx.blend
      && sameColor(last.color, fill) && Math.abs(last.glyphs[last.glyphs.length - 1].y - glyphs[0].y) < 0.01) {
      run = last;
    } else {
      run = {
        kind: 'text', fontKey: instance.key, size: style.size, color: fill, glyphs: [], transform, skew, emboldenWidth: embolden,
        clips: ctx.clips, blend: ctx.blend, top: baseline - style.size, bottom: baseline + style.size * 0.3,
      };
      this.ops.push(run);
    }

    for (const g of glyphs) {
      const cid = useGlyph(instance, g.gid, g.text);
      run.glyphs.push({ gid: cid, x: g.x, y: g.y, text: g.text } satisfies GlyphPlacement);
    }
  }

  /** Emit a plain string at a position (markers). */
  async emitString(s: string, style: TextStyle, cs: CSSStyleDeclaration, x: number, baseline: number, fill: RGBA, ctx: CollectContext) {
    this.setCanvasFont(cs);
    const measure = (t: string) => this.ctx2d.measureText(t).width;
    const graphemes = Array.from(segmenter.segment(s), seg => ({ index: seg.index, text: seg.segment }));
    const positions = this.glyphPositions(s, graphemes, measure, x, x, 8, measure(' '));
    const placements = graphemes.map((g, gi) => ({ x: x + positions[gi], text: g.text, width: positions[gi + 1] - positions[gi] }));
    await this.emitGlyphs(placements, style, cs, baseline, fill, ctx);
  }

  private async emitRaster(
    p: { x: number; text: string; width: number },
    cs: CSSStyleDeclaration,
    size: number,
    baseline: number,
    fill: RGBA,
    ctx: CollectContext,
    transform?: Matrix,
  ) {
    if (/^\s+$/.test(p.text)) return;
    const cssSize = parseFloat(cs.fontSize) || 16;
    const k = size / cssSize;
    const ascent = this.ascentFor(cs) * k;
    const pad = size * 0.25;
    const w = Math.max(p.width, size * 0.6) + pad * 2;
    const h = size * 1.5 + pad * 2;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    const key = `${font}|${p.text}|${fill.r},${fill.g},${fill.b}`;
    let cached = this.rasterCache.get(key);
    if (!cached) {
      cached = (async () => {
        const density = 6;
        const canvas = this.doc.createElement('canvas');
        canvas.width = Math.ceil(w * density);
        canvas.height = Math.ceil(h * density);
        const c = canvas.getContext('2d');
        if (!c) return undefined;
        c.scale(density, density);
        c.font = font;
        c.fillStyle = `rgb(${fill.r * 255}, ${fill.g * 255}, ${fill.b * 255})`;
        c.textBaseline = 'alphabetic';
        c.fillText(p.text, pad, pad + ascent);
        const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) return undefined;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const imageKey = `raster${this.imageCounter++}`;
        this.images.set(imageKey, bytesToImageResource(bytes, 'png')!);
        return imageKey;
      })();
      this.rasterCache.set(key, cached);
    }

    const imageKey = await cached;
    if (!imageKey) return;
    const x = p.x - pad;
    const y = baseline - ascent - pad;
    this.ops.push({ kind: 'image', imageKey, x, y, w, h, transform, opacity: fill.a < 1 ? fill.a : undefined, clips: ctx.clips, top: y, bottom: y + h });

    // Invisible text so the character can still be selected and copied.
    const inv = invisibleInstance();
    const cid = useGlyph(inv, -(inv.nextCid), p.text);
    inv.invisibleWidths!.set(cid, (p.width / size) * 1000);
    this.ops.push({ kind: 'text', fontKey: inv.key, size, color: fill, glyphs: [{ gid: cid, x: p.x, y: baseline, text: p.text }], transform, clips: ctx.clips, top: baseline - size, bottom: baseline });
  }

  private paintDecorations(cs: CSSStyleDeclaration, frag: DOMRect, baseline: number, style: TextStyle, fill: RGBA, ctx: CollectContext) {
    const inEffect = cs.getPropertyValue('-webkit-text-decorations-in-effect') || cs.textDecorationLine || '';
    if (!inEffect || inEffect === 'none') return;
    const decoColor = parseColor(cs.textDecorationColor);
    const color = decoColor ? withAlpha(decoColor, ctx.opacity) ?? fill : fill;
    const size = style.size;
    const k = ctx.scale ?? 1;
    const thicknessValue = parseFloat(cs.getPropertyValue('text-decoration-thickness'));
    const thickness = (Number.isFinite(thicknessValue) && thicknessValue > 0 ? thicknessValue : Math.max(1, size / k / 16)) * k;
    const line = (y: number) => {
      this.ops.push({ kind: 'path', path: rectPath(frag.left, y - thickness / 2, frag.width, thickness), fill: color, clips: ctx.clips, top: y - thickness, bottom: y + thickness });
    };

    if (inEffect.includes('underline')) {
      const offsetValue = parseFloat(cs.getPropertyValue('text-underline-offset'));
      const offset = Number.isFinite(offsetValue) ? offsetValue * k : 0;
      line(baseline + Math.max(1, size * 0.11) + offset + thickness / 2);
    }
    if (inEffect.includes('line-through')) {
      line(baseline - size * 0.3);
    }
    if (inEffect.includes('overline')) {
      line(baseline - this.ascentFor(cs) * k + thickness / 2);
    }
  }
}

export function applyTextTransform(s: string, transform: string) {
  switch (transform) {
    case 'uppercase': return s.toUpperCase();
    case 'lowercase': return s.toLowerCase();
    case 'capitalize': return s.replace(/(^|[\s\p{P}])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    default: return s;
  }
}
