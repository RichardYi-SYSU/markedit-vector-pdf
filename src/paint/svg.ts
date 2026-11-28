import type { Collector, CollectContext } from './collect';
import type { Matrix, PathCommand, RGBA, StrokeStyle } from './types';
import { parseColor, withAlpha } from './color';
import { apply, ellipsePath, fromDOMMatrix, multiply, parsePathData, pathBounds, pathVertices, rectPath, roundedRectPath, rotate, scale, translate } from './geometry';
import { textStyleFrom } from '../fonts/resolve';
import { svgGradient } from './gradient';
import { bytesToImageResource, convertToPng } from './images';
import { dataUrlToBytes } from '../utils/base64';

const SKIP = new Set(['defs', 'marker', 'clippath', 'mask', 'pattern', 'lineargradient', 'radialgradient', 'symbol', 'style', 'title', 'desc', 'metadata', 'script', 'filter', 'animate', 'animatetransform', 'set']);
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

type SvgContext = CollectContext & {
  /** <use> targets currently being expanded (cycle protection). */
  useStack?: Element[];
  /** When painting referenced content (use/marker), the explicit user→document matrix. */
  matrix?: Matrix;
};

export async function paintSvg(c: Collector, svg: SVGSVGElement, ctx: CollectContext) {
  const r = svg.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) {
    return;
  }

  const cs = c.style(svg);
  const clips = cs.overflow === 'visible' ? ctx.clips : [...ctx.clips, { x: r.left, y: r.top, w: r.width, h: r.height }];
  await paintChildren(c, svg, { ...ctx, clips });
}

async function paintChildren(c: Collector, parent: Element, ctx: SvgContext) {
  for (const child of Array.from(parent.children)) {
    await paintNode(c, child, ctx);
  }
}

function localMatrix(el: Element): Matrix | undefined {
  const graphics = el as SVGGraphicsElement;
  const list = graphics.transform?.baseVal;
  if (!list || list.numberOfItems === 0) {
    return undefined;
  }
  const m = list.consolidate()?.matrix;
  return m ? fromDOMMatrix(m) : undefined;
}

/** Matrix mapping this element's user space to document pixels. */
function elementMatrix(el: Element, ctx: SvgContext): Matrix | undefined {
  if (ctx.matrix) {
    const local = localMatrix(el);
    return local ? multiply(ctx.matrix, local) : ctx.matrix;
  }
  const ctm = (el as SVGGraphicsElement).getScreenCTM?.();
  return ctm ? fromDOMMatrix(ctm) : undefined;
}

async function paintNode(c: Collector, el: Element, ctx: SvgContext): Promise<void> {
  const name = el.localName.toLowerCase();
  if (SKIP.has(name)) {
    return;
  }

  const cs = c.style(el);
  if (cs.display === 'none') {
    return;
  }

  const opacity = ctx.opacity * (cs.opacity === '' ? 1 : parseFloat(cs.opacity));
  if (!(opacity > 0.001)) {
    return;
  }

  const visible = cs.visibility !== 'hidden' && cs.visibility !== 'collapse';
  const blendMode = cs.getPropertyValue('mix-blend-mode');
  const blend = blendMode && blendMode !== 'normal' ? pdfBlendMode(blendMode) ?? ctx.blend : ctx.blend;
  const local: SvgContext = { ...ctx, opacity, blend };

  switch (name) {
    case 'g':
    case 'a':
    case 'switch': {
      const next = ctx.matrix ? { ...local, matrix: elementMatrix(el, ctx) } : local;
      await paintChildren(c, el, next);
      return;
    }
    case 'svg': {
      const r = el.getBoundingClientRect();
      const clipped = cs.overflow === 'visible' ? local : { ...local, clips: [...local.clips, { x: r.left, y: r.top, w: r.width, h: r.height }] };
      await paintChildren(c, el, ctx.matrix ? { ...clipped, matrix: nestedSvgMatrix(el as SVGSVGElement, ctx.matrix) } : clipped);
      return;
    }
    case 'foreignobject': {
      if (ctx.matrix) return; // Not supported inside <use>/<marker>.
      const r = el.getBoundingClientRect();
      // HTML inside foreignObject is laid out at CSS size and then scaled by the SVG transform.
      const ctm = (el as SVGGraphicsElement).getScreenCTM?.();
      const scale = ctm ? Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1 : 1;
      const clipped = { clips: [...local.clips, { x: r.left, y: r.top, w: r.width, h: r.height }], opacity, scale, blend: local.blend };
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          await c.walkElement(child as Element, clipped);
        }
      }
      return;
    }
    case 'use': {
      await paintUse(c, el as SVGUseElement, local);
      return;
    }
    case 'text': {
      if (visible) await paintText(c, el as SVGTextElement, local);
      return;
    }
    case 'image': {
      if (visible) await paintImage(c, el as SVGImageElement, local);
      return;
    }
    default:
      break;
  }

  if (SHAPES.has(name) && visible) {
    await paintShape(c, el as SVGGeometryElement, cs, local);
  }
}

function nestedSvgMatrix(svg: SVGSVGElement, parent: Matrix): Matrix {
  const x = svg.x?.baseVal?.value ?? 0;
  const y = svg.y?.baseVal?.value ?? 0;
  const w = svg.width?.baseVal?.value ?? 0;
  const h = svg.height?.baseVal?.value ?? 0;
  const vb = svg.viewBox?.baseVal;
  let m = multiply(parent, translate(x, y));
  if (vb && vb.width > 0 && vb.height > 0 && w > 0 && h > 0) {
    m = multiply(m, viewBoxTransform(vb, w, h, svg.getAttribute('preserveAspectRatio')));
  }
  return m;
}

function viewBoxTransform(vb: { x: number; y: number; width: number; height: number }, w: number, h: number, par: string | null): Matrix {
  const [align = 'xMidYMid', meetOrSlice = 'meet'] = (par ?? 'xMidYMid meet').trim().split(/\s+/);
  let sx = w / vb.width, sy = h / vb.height;
  if (align !== 'none') {
    const s = meetOrSlice === 'slice' ? Math.max(sx, sy) : Math.min(sx, sy);
    sx = sy = s;
  }
  let tx = -vb.x * sx, ty = -vb.y * sy;
  if (align !== 'none') {
    const extraX = w - vb.width * sx, extraY = h - vb.height * sy;
    if (align.includes('xMid')) tx += extraX / 2;
    if (align.includes('xMax')) tx += extraX;
    if (align.includes('YMid')) ty += extraY / 2;
    if (align.includes('YMax')) ty += extraY;
  }
  return [sx, 0, 0, sy, tx, ty];
}

// MARK: - Shapes

function shapePath(el: SVGGeometryElement, cs?: CSSStyleDeclaration): PathCommand[] {
  const name = el.localName.toLowerCase();
  const len = (v: SVGAnimatedLength | undefined) => v?.baseVal?.value ?? 0;
  switch (name) {
    case 'path':
      return parsePathData(el.getAttribute('d') ?? '');
    case 'rect': {
      const rect = el as SVGRectElement;
      const x = len(rect.x), y = len(rect.y), w = len(rect.width), h = len(rect.height);
      if (w <= 0 || h <= 0) return [];
      // rx/ry may come from attributes or CSS geometry properties.
      const cssLength = (v: string | undefined) => v && v !== 'auto' ? parseFloat(v) : NaN;
      let rx = rect.hasAttribute('rx') ? len(rect.rx) : cssLength(cs?.getPropertyValue('rx'));
      let ry = rect.hasAttribute('ry') ? len(rect.ry) : cssLength(cs?.getPropertyValue('ry'));
      if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry;
      if (Number.isNaN(ry)) ry = rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      return rx > 0 || ry > 0 ? roundedRectPath(x, y, w, h, [[rx, ry], [rx, ry], [rx, ry], [rx, ry]]) : rectPath(x, y, w, h);
    }
    case 'circle': {
      const circle = el as SVGCircleElement;
      const r = len(circle.r);
      return r > 0 ? ellipsePath(len(circle.cx), len(circle.cy), r, r) : [];
    }
    case 'ellipse': {
      const e = el as SVGEllipseElement;
      const rx = len(e.rx), ry = len(e.ry);
      return rx > 0 && ry > 0 ? ellipsePath(len(e.cx), len(e.cy), rx, ry) : [];
    }
    case 'line': {
      const l = el as SVGLineElement;
      return [{ op: 'M', x: len(l.x1), y: len(l.y1) }, { op: 'L', x: len(l.x2), y: len(l.y2) }];
    }
    case 'polyline':
    case 'polygon': {
      const pts = Array.from((el as SVGPolylineElement).points ?? []);
      if (pts.length === 0) return [];
      const out: PathCommand[] = pts.map((p, i) => ({ op: i === 0 ? 'M' : 'L', x: p.x, y: p.y }) as PathCommand);
      if (name === 'polygon') out.push({ op: 'Z' });
      return out;
    }
    default:
      return [];
  }
}

function paintFor(c: Collector, value: string, opacityValue: string, el: Element): RGBA | undefined {
  if (!value || value === 'none') return undefined;
  const opacity = opacityValue === '' ? 1 : parseFloat(opacityValue);
  const url = /url\(["']?#([^"')]+)["']?\)\s*(.*)$/.exec(value);
  if (url) {
    const target = el.ownerDocument.getElementById(url[1]);
    const color = target ? gradientColor(c, target) : undefined;
    const fallback = color ?? parseColor(url[2]);
    return fallback ? withAlpha(fallback, opacity) : undefined;
  }
  const color = parseColor(value);
  return color ? withAlpha(color, opacity) : undefined;
}

/** Approximate gradients/patterns with the average of their stop colors. */
function gradientColor(c: Collector, el: Element): RGBA | undefined {
  const stops = Array.from(el.querySelectorAll('stop'));
  if (stops.length === 0) {
    const href = el.getAttribute('href') ?? el.getAttribute('xlink:href');
    const ref = href?.startsWith('#') ? el.ownerDocument.getElementById(href.slice(1)) : null;
    return ref && ref !== el ? gradientColor(c, ref) : undefined;
  }
  let r = 0, g = 0, b = 0, a = 0, n = 0;
  for (const stop of stops) {
    const cs = c.style(stop);
    const color = parseColor(cs.getPropertyValue('stop-color'));
    const op = parseFloat(cs.getPropertyValue('stop-opacity') || '1');
    if (!color) continue;
    r += color.r; g += color.g; b += color.b; a += color.a * op; n++;
  }
  return n ? { r: r / n, g: g / n, b: b / n, a: a / n } : undefined;
}

function strokeFor(c: Collector, cs: CSSStyleDeclaration, el: Element, opacity: number): StrokeStyle | undefined {
  const color = paintFor(c, cs.stroke, cs.strokeOpacity, el);
  if (!color) return undefined;
  const width = parseFloat(cs.strokeWidth);
  if (!(width > 0)) return undefined;
  const finalColor = withAlpha(color, opacity);
  if (!finalColor) return undefined;
  const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none'
    ? cs.strokeDasharray.split(/[\s,]+/).map(v => parseFloat(v)).filter(v => Number.isFinite(v) && v >= 0)
    : undefined;
  const validDash = dash && dash.length > 0 && dash.some(v => v > 0) ? (dash.length % 2 === 1 ? [...dash, ...dash] : dash) : undefined;
  return {
    color: finalColor,
    width,
    dash: validDash,
    dashOffset: parseFloat(cs.strokeDashoffset) || 0,
    cap: (cs.strokeLinecap as StrokeStyle['cap']) || 'butt',
    join: (cs.strokeLinejoin as StrokeStyle['join']) || 'miter',
    miterLimit: parseFloat(cs.strokeMiterlimit) || 4,
  };
}

async function paintShape(c: Collector, el: SVGGeometryElement, cs: CSSStyleDeclaration, ctx: SvgContext) {
  const path = shapePath(el, cs);
  if (path.length === 0) return;
  const matrix = elementMatrix(el, ctx);
  if (!matrix) return;

  const localBounds = pathBounds(path);
  const fillOpacity = (cs.fillOpacity === '' ? 1 : parseFloat(cs.fillOpacity)) * ctx.opacity;
  const strokeOpacity = (cs.strokeOpacity === '' ? 1 : parseFloat(cs.strokeOpacity)) * ctx.opacity;
  const gradient = gradientRef(el, cs.fill, c, localBounds, fillOpacity);
  const strokeGradient = gradientRef(el, cs.stroke, c, localBounds, strokeOpacity);
  const fill = gradient ? undefined : paintFor(c, cs.fill, cs.fillOpacity, el);
  const fillColor = fill ? withAlpha(fill, ctx.opacity) : undefined;
  let stroke = strokeFor(c, cs, el, ctx.opacity);
  if (!stroke && strokeGradient) {
    stroke = strokeFor(c, { ...strokeProps(cs), stroke: 'black' } as unknown as CSSStyleDeclaration, el, ctx.opacity);
  }
  const name = el.localName.toLowerCase();
  const fillable = name !== 'line' && name !== 'polyline' ? true : name === 'polyline';

  if (fillColor || gradient || stroke) {
    const b = pathBounds(path, matrix);
    const pad = stroke ? stroke.width * Math.hypot(matrix[0], matrix[1]) : 0;
    c.ops.push({
      kind: 'path',
      path,
      transform: matrix,
      fill: fillable ? fillColor : undefined,
      gradient: fillable ? gradient : undefined,
      strokeGradient: stroke ? strokeGradient : undefined,
      blend: ctx.blend,
      fillRule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
      stroke,
      clips: ctx.clips,
      top: b.minY - pad,
      bottom: b.maxY + pad,
    });
  }

  await paintMarkers(c, el, cs, path, matrix, ctx);
}

// MARK: - Markers

async function paintMarkers(c: Collector, el: Element, cs: CSSStyleDeclaration, path: PathCommand[], matrix: Matrix, ctx: SvgContext) {
  const pending: Promise<void>[] = [];
  const lookup = (value: string) => {
    const m = /url\(["']?#([^"')]+)["']?\)/.exec(value || '');
    const target = m ? el.ownerDocument.getElementById(m[1]) : null;
    return target && target.localName.toLowerCase() === 'marker' ? target as unknown as SVGMarkerElement : undefined;
  };

  const start = lookup(cs.getPropertyValue('marker-start'));
  const mid = lookup(cs.getPropertyValue('marker-mid'));
  const end = lookup(cs.getPropertyValue('marker-end'));
  if (!start && !mid && !end) return;

  const verts = pathVertices(path);
  if (verts.length === 0) return;
  const strokeWidth = parseFloat(cs.strokeWidth) || 1;

  const place = (marker: SVGMarkerElement, v: typeof verts[number], position: 'start' | 'mid' | 'end') => {
    const orient = (marker.getAttribute('orient') ?? '0').trim();
    let angle = 0;
    if (orient === 'auto' || orient === 'auto-start-reverse') {
      if (position === 'start') angle = v.outAngle ?? v.inAngle ?? 0;
      else if (position === 'end') angle = v.inAngle ?? v.outAngle ?? 0;
      else {
        const a = v.inAngle ?? 0, b = v.outAngle ?? a;
        angle = Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b));
      }
      if (orient === 'auto-start-reverse' && position === 'start') angle += Math.PI;
    } else {
      angle = (parseFloat(orient) || 0) * Math.PI / 180;
    }

    const units = marker.getAttribute('markerUnits') ?? 'strokeWidth';
    const mw = marker.markerWidth?.baseVal?.value ?? 3;
    const mh = marker.markerHeight?.baseVal?.value ?? 3;
    const refX = marker.refX?.baseVal?.value ?? 0;
    const refY = marker.refY?.baseVal?.value ?? 0;
    const vb = marker.viewBox?.baseVal;

    let m = multiply(matrix, translate(v.x, v.y));
    m = multiply(m, rotate(angle));
    if (units !== 'userSpaceOnUse') m = multiply(m, scale(strokeWidth));
    if (vb && vb.width > 0 && vb.height > 0) {
      const vbm = viewBoxTransform(vb, mw, mh, marker.getAttribute('preserveAspectRatio'));
      // refX/refY are in viewBox coordinates.
      const [rx, ry] = apply(vbm, refX, refY);
      m = multiply(m, translate(-rx, -ry));
      m = multiply(m, vbm);
    } else {
      m = multiply(m, translate(-refX, -refY));
    }

    pending.push(paintMarkerContent(c, marker, { ...ctx, matrix: m }));
  };

  verts.forEach((v, i) => {
    if (i === 0 && start) place(start, v, 'start');
    else if (i === verts.length - 1 && end) place(end, v, 'end');
    else if (i > 0 && i < verts.length - 1 && mid) place(mid, v, 'mid');
  });
  if (verts.length === 1 && end && end !== start) place(end, verts[0], 'end');
  // Paint markers in order, after the path (keeps paint order deterministic).
  for (const p of pending) await p;
}

async function paintMarkerContent(c: Collector, marker: Element, ctx: SvgContext) {
  for (const child of Array.from(marker.children)) {
    await paintNode(c, child, ctx);
  }
}

// MARK: - use

async function paintUse(c: Collector, use: SVGUseElement, ctx: SvgContext) {
  const href = use.href?.baseVal ?? use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
  if (!href.startsWith('#')) return;
  const target = use.ownerDocument.getElementById(href.slice(1));
  if (!target) return;
  // WebKit ignores self-referencing <use>; also cap nesting so "use bombs" cannot explode.
  const stack = ctx.useStack ?? [];
  if (stack.length >= 8 || stack.includes(target) || target.contains(use)) return;
  ctx = { ...ctx, useStack: [...stack, target] };

  const base = elementMatrix(use, ctx);
  if (!base) return;
  const x = use.x?.baseVal?.value ?? 0;
  const y = use.y?.baseVal?.value ?? 0;
  const matrix = multiply(base, translate(x, y));
  const name = target.localName.toLowerCase();
  if (name === 'symbol') {
    const svgLike = target as unknown as SVGSVGElement;
    const vb = svgLike.viewBox?.baseVal;
    const w = use.width?.baseVal?.value || 0;
    const h = use.height?.baseVal?.value || 0;
    const m = vb && vb.width > 0 && w > 0 && h > 0 ? multiply(matrix, viewBoxTransform(vb, w, h, target.getAttribute('preserveAspectRatio'))) : matrix;
    await paintChildren(c, target, { ...ctx, matrix: m });
  } else {
    // Paint the referenced element itself with its own transform applied on top of the use matrix.
    await paintNode(c, target, { ...ctx, matrix });
  }
}

// MARK: - Images

async function paintImage(c: Collector, image: SVGImageElement, ctx: SvgContext) {
  const href = image.href?.baseVal ?? image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? '';
  if (!href) return;
  const matrix = elementMatrix(image, ctx);
  if (!matrix) return;
  const x = image.x.baseVal.value, y = image.y.baseVal.value, w = image.width.baseVal.value, h = image.height.baseVal.value;
  if (w <= 0 || h <= 0) return;

  try {
    let bytes: Uint8Array;
    let mime = 'image/png';
    if (href.startsWith('data:')) {
      bytes = await dataUrlToBytes(href);
      mime = /^data:([^;,]+)/.exec(href)?.[1] ?? mime;
    } else {
      const response = await fetch(href);
      bytes = new Uint8Array(await response.arrayBuffer());
      mime = response.headers.get('content-type') ?? mime;
    }

    const resource = bytesToImageResource(bytes) ?? await convertToPng(image.ownerDocument, bytes, mime, w, h);
    if (!resource) return;
    const key = `svgimg${c.images.size}`;
    c.images.set(key, resource);
    const corners = [apply(matrix, x, y), apply(matrix, x + w, y + h)];
    c.ops.push({ kind: 'image', imageKey: key, x, y, w, h, transform: matrix, clips: ctx.clips, top: Math.min(corners[0][1], corners[1][1]), bottom: Math.max(corners[0][1], corners[1][1]) });
  } catch {
    // Ignore images that cannot be loaded.
  }
}

// MARK: - Text

type CharInfo = { index: number; ch: string; owner: Element };

function addressableChars(c: Collector, text: SVGTextElement): CharInfo[] | undefined {
  const total = text.getNumberOfChars();
  if (total <= 0) return [];

  // Collect text nodes in order and collapse whitespace the way WebKit does (white-space: normal).
  const nodes: { node: Text; owner: Element }[] = [];
  const walk = (el: Element) => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        nodes.push({ node: child as Text, owner: el });
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const name = (child as Element).localName.toLowerCase();
        if (name === 'tspan' || name === 'a' || name === 'textpath') {
          if (c.style(child as Element).display !== 'none') walk(child as Element);
        }
      }
    }
  };
  walk(text);

  const preserve = text.getAttribute('xml:space') === 'preserve' || /^pre/.test(c.style(text).whiteSpace);
  const chars: CharInfo[] = [];
  let lastWasSpace = true; // collapse leading whitespace
  for (const { node, owner } of nodes) {
    for (const ch of node.data) {
      let out = ch;
      if (!preserve) {
        if (/[\n\r\t ]/.test(ch)) {
          if (lastWasSpace) continue;
          out = ' ';
          lastWasSpace = true;
        } else {
          lastWasSpace = false;
        }
      } else if (ch === '\n') {
        out = ' ';
      }
      chars.push({ index: chars.length, ch: out, owner });
    }
  }

  // Trailing collapsed space is not addressable.
  if (!preserve && chars.length > 0 && chars[chars.length - 1].ch === ' ') {
    chars.pop();
  }

  // Code units must match getNumberOfChars().
  const units = chars.reduce((n, ch) => n + ch.ch.length, 0);
  if (units !== total) {
    return undefined;
  }

  // Convert to code-unit indices.
  let unit = 0;
  return chars.map(info => {
    const out = { ...info, index: unit };
    unit += info.ch.length;
    return out;
  });
}

function charsViaSelection(text: SVGTextElement): CharInfo[] | undefined {
  const selectSubString = (text as unknown as { selectSubString?: (i: number, n: number) => void }).selectSubString;
  const selection = text.ownerDocument.getSelection();
  if (typeof selectSubString !== 'function' || !selection) return undefined;
  const out: CharInfo[] = [];
  const total = text.getNumberOfChars();
  for (let i = 0; i < total; i++) {
    try {
      selectSubString.call(text, i, 1);
      const ch = selection.toString() || ' ';
      const owner = selection.anchorNode?.parentElement ?? text;
      out.push({ index: i, ch, owner });
    } catch {
      return undefined;
    }
  }
  selection.removeAllRanges();
  return out;
}

async function paintText(c: Collector, text: SVGTextElement, ctx: SvgContext) {
  const matrix = elementMatrix(text, ctx);
  if (!matrix) return;
  const chars = addressableChars(c, text) ?? charsViaSelection(text);
  if (!chars || chars.length === 0) return;

  type Group = { owner: Element; y: number; rotation: number; items: { x: number; text: string; width: number }[] };
  const groups: Group[] = [];
  let i = 0;
  while (i < chars.length) {
    const info = chars[i];
    // Merge surrogate pairs / combining sequences into one grapheme starting at this char.
    let grapheme = info.ch;
    let j = i + 1;
    while (j < chars.length && chars[j].owner === info.owner && /[\uDC00-\uDFFF\u0300-\u036F\u200D\uFE0F]/.test(chars[j].ch)) {
      grapheme += chars[j].ch;
      j++;
    }

    let pos: DOMPoint, extent: DOMRect, rotation = 0;
    try {
      pos = text.getStartPositionOfChar(info.index);
      extent = text.getExtentOfChar(info.index);
      rotation = text.getRotationOfChar(info.index) || 0;
    } catch {
      i = j;
      continue;
    }

    const last = groups[groups.length - 1];
    const item = { x: pos.x, text: grapheme, width: extent.width };
    if (last && last.owner === info.owner && Math.abs(last.y - pos.y) < 0.01 && rotation === 0 && last.rotation === 0) {
      last.items.push(item);
    } else {
      groups.push({ owner: info.owner, y: pos.y, rotation, items: [item] });
    }
    i = j;
  }

  for (const group of groups) {
    const cs = c.style(group.owner);
    if (cs.visibility === 'hidden') continue;
    const fill = paintFor(c, cs.fill, cs.fillOpacity, group.owner);
    const color = fill ? withAlpha(fill, ctx.opacity) : undefined;
    if (!color) continue;
    const style = textStyleFrom(cs);

    let m = matrix;
    if (group.rotation) {
      const first = group.items[0];
      m = multiply(multiply(multiply(matrix, translate(first.x, group.y)), rotate(group.rotation * Math.PI / 180)), translate(-first.x, -group.y));
    }

    const ys = [apply(m, group.items[0].x, group.y - style.size)[1], apply(m, group.items[0].x, group.y + style.size * 0.3)[1]];
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const before = c.ops.length;
    await c.emitGlyphs(group.items, style, cs, group.y, color, ctx, m);
    for (let k = before; k < c.ops.length; k++) {
      const op = c.ops[k];
      op.top = Math.min(op.top, top);
      op.bottom = Math.max(op.bottom, bottom);
      if (op.kind === 'text' || op.kind === 'image') {
        op.top = top;
        op.bottom = bottom;
      }
    }
  }
}

function strokeProps(cs: CSSStyleDeclaration) {
  return {
    strokeOpacity: cs.strokeOpacity,
    strokeWidth: cs.strokeWidth,
    strokeDasharray: cs.strokeDasharray,
    strokeDashoffset: cs.strokeDashoffset,
    strokeLinecap: cs.strokeLinecap,
    strokeLinejoin: cs.strokeLinejoin,
    strokeMiterlimit: cs.strokeMiterlimit,
  };
}

function gradientRef(el: Element, value: string, c: Collector, bounds: { minX: number; minY: number; maxX: number; maxY: number }, opacity: number) {
  const m = /url\(["']?#([^"')]+)["']?\)/.exec(value || '');
  if (!m) return undefined;
  const target = el.ownerDocument.getElementById(m[1]);
  const name = target?.localName.toLowerCase();
  if (!target || (name !== 'lineargradient' && name !== 'radialgradient')) return undefined;
  return svgGradient(target, e => c.style(e), bounds, opacity);
}

const blendModes: Record<string, string> = {
  'multiply': 'Multiply', 'screen': 'Screen', 'overlay': 'Overlay', 'darken': 'Darken', 'lighten': 'Lighten',
  'color-dodge': 'ColorDodge', 'color-burn': 'ColorBurn', 'hard-light': 'HardLight', 'soft-light': 'SoftLight',
  'difference': 'Difference', 'exclusion': 'Exclusion', 'hue': 'Hue', 'saturation': 'Saturation', 'color': 'Color', 'luminosity': 'Luminosity',
};

export function pdfBlendMode(css: string): string | undefined {
  return blendModes[css.trim()];
}
