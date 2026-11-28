import { PDFDocument, PDFName, PDFNull, PDFNumber, PDFRef, PDFString, PDFHexString, PDFDict, PDFArray } from 'pdf-lib';
import type { DisplayList, Gradient, Matrix, PaintOp, PathCommand, RGBA, TextOp } from '../paint/types';
import type { PageSlice } from '../paginate';
import { allInstances, type FontInstance } from '../fonts/loader';
import { embedInstance } from './fonts';
import { multiply } from '../paint/geometry';

export type PageGeometry = {
  /** Page size in points. */
  width: number;
  height: number;
  margins: { top: number; right: number; bottom: number; left: number };
  /** Points per CSS pixel. */
  scale: number;
};

export type PageFurniture = {
  /** Draw "n / N" page numbers in the bottom margin. */
  pageNumbers: boolean;
  /** Footer/header text drawn via the font pipeline (already resolved to glyph runs per page). */
  footer?: (pageIndex: number, pageCount: number) => TextOp[] | undefined;
};

export type WriteOptions = {
  title?: string;
  author?: string;
  subject?: string;
  outline: boolean;
  geometry: PageGeometry;
  furniture?: PageFurniture;
  instances: Map<string, FontInstance>;
};

const fmt = (n: number) => {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

const colorOps = (c: RGBA, stroke: boolean) => `${fmt(c.r)} ${fmt(c.g)} ${fmt(c.b)} ${stroke ? 'RG' : 'rg'}`;

function pathOps(path: PathCommand[]) {
  let s = '';
  for (const c of path) {
    switch (c.op) {
      case 'M': s += `${fmt(c.x)} ${fmt(c.y)} m\n`; break;
      case 'L': s += `${fmt(c.x)} ${fmt(c.y)} l\n`; break;
      case 'C': s += `${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x2)} ${fmt(c.y2)} ${fmt(c.x)} ${fmt(c.y)} c\n`; break;
      case 'Z': s += 'h\n'; break;
    }
  }
  return s;
}

// Scale/rotation entries need more precision than coordinates: KaTeX draws stretchy glyphs in a
// 400000-unit viewBox, where a 0.1% scale error moves them by hundreds of pixels.
const fmtPrecise = (n: number) => {
  if (!Number.isFinite(n) || Math.abs(n) < 1e-9) return '0';
  // 10 significant digits, never in exponent notation (invalid in PDF content streams).
  const digits = Math.min(15, Math.max(0, 9 - Math.floor(Math.log10(Math.abs(n)))));
  const text = n.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return text === '-0' ? '0' : text;
};
const matrixOps = (m: Matrix) => `${fmtPrecise(m[0])} ${fmtPrecise(m[1])} ${fmtPrecise(m[2])} ${fmtPrecise(m[3])} ${fmtPrecise(m[4])} ${fmtPrecise(m[5])} cm\n`;

export async function writePdf(list: DisplayList, slices: PageSlice[], options: WriteOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: true });
  const ctx = doc.context;
  const { geometry } = options;
  const s = geometry.scale;
  const { width: pageW, height: pageH, margins } = geometry;

  if (options.title) doc.setTitle(options.title, { showInWindowTitleBar: true });
  if (options.author) doc.setAuthor(options.author);
  if (options.subject) doc.setSubject(options.subject);
  doc.setCreator('MarkEdit Vector PDF Export');
  doc.setProducer('MarkEdit Vector PDF Export (pdf-lib)');
  doc.setCreationDate(new Date());
  doc.setModificationDate(new Date());

  // Resources shared by all pages.
  const fontRefs = new Map<string, { name: string; ref: PDFRef }>();
  const fontRef = (key: string) => {
    let entry = fontRefs.get(key);
    if (!entry) {
      entry = { name: `F${fontRefs.size + 1}`, ref: ctx.nextRef() };
      fontRefs.set(key, entry);
    }
    return entry;
  };

  const gsRefs = new Map<string, { name: string; ref: PDFRef }>();
  const gs = (fillAlpha: number, strokeAlpha: number, blend?: string) => {
    const key = `${fmt(fillAlpha)}|${fmt(strokeAlpha)}|${blend ?? ''}`;
    let entry = gsRefs.get(key);
    if (!entry) {
      const dict: Record<string, unknown> = { Type: 'ExtGState', ca: fillAlpha, CA: strokeAlpha };
      if (blend) dict.BM = PDFName.of(blend);
      entry = { name: `GS${gsRefs.size + 1}`, ref: ctx.register(ctx.obj(dict as never)) };
      gsRefs.set(key, entry);
    }
    return entry.name;
  };

  // Gradients become shading patterns. A pattern's matrix is relative to the page's default space,
  // so each use gets its own pattern with the current transformation baked in.
  const shadingRefs = new Map<Gradient, PDFRef>();
  const patternRefs = new Map<string, PDFRef>();
  const pattern = (gradient: Gradient, ctm: Matrix) => {
    let shading = shadingRefs.get(gradient);
    if (!shading) {
      shading = ctx.register(ctx.obj(shadingDict(gradient) as never));
      shadingRefs.set(gradient, shading);
    }
    const name = `P${patternRefs.size + 1}`;
    patternRefs.set(name, ctx.register(ctx.obj({ Type: 'Pattern', PatternType: 2, Shading: shading, Matrix: ctm.map(v => PDFNumber.of(v)) } as never)));
    return name;
  };

  const imageRefs = new Map<string, { name: string; ref: PDFRef }>();
  const imageRef = async (key: string) => {
    let entry = imageRefs.get(key);
    if (!entry) {
      const resource = list.images.get(key);
      if (!resource) return undefined;
      try {
        const image = resource.format === 'png' ? await doc.embedPng(resource.bytes) : await doc.embedJpg(resource.bytes);
        entry = { name: `Im${imageRefs.size + 1}`, ref: image.ref };
        imageRefs.set(key, entry);
      } catch (error) {
        console.warn('[vector-pdf] failed to embed image', error);
        return undefined;
      }
    }
    return entry;
  };

  const pages = slices.map(() => doc.addPage([pageW, pageH]));
  const pageRefs = pages.map(p => p.ref);

  // Locate a document y coordinate on a page.
  const locate = (y: number) => {
    // The first page whose slice ends below y; y in a gap between slices belongs to the next page.
    let index = slices.findIndex(sl => y < sl.end - 0.01);
    if (index < 0) index = slices.length - 1;
    const sl = slices[index];
    const py = pageH - margins.top - (Math.max(y, sl.start) - sl.start) * s;
    return { index, y: py };
  };

  const pageBackground = list.background && !(list.background.r > 0.995 && list.background.g > 0.995 && list.background.b > 0.995) ? list.background : undefined;

  for (let p = 0; p < slices.length; p++) {
    const slice = slices[p];
    const page = pages[p];
    let content = '';

    if (pageBackground) {
      content += `q ${colorOps(pageBackground, false)} 0 0 ${fmt(pageW)} ${fmt(pageH)} re f Q\n`;
    }

    // Map document px to page points (flipping y).
    const pageCtm: Matrix = [s, 0, 0, -s, margins.left, pageH - margins.top + slice.start * s];
    content += 'q\n';
    content += matrixOps(pageCtm);
    const left = -margins.left / s;
    const right = (pageW - margins.left) / s;
    content += `${fmt(left)} ${fmt(slice.start)} ${fmt(right - left)} ${fmt(slice.end - slice.start)} re W n\n`;

    const annots: PDFRef[] = [];
    for (const op of list.ops) {
      if (op.bottom <= slice.start || op.top >= slice.end) {
        continue;
      }

      if (op.kind === 'link') {
        const annot = linkAnnotation(op, slice);
        if (annot) annots.push(annot);
        continue;
      }

      content += await opContent(op, pageCtm);
    }

    content += 'Q\n';

    if (options.furniture?.footer) {
      const runs = options.furniture.footer(p, slices.length);
      for (const run of runs ?? []) {
        content += textContent(run, false);
      }
    }

    const stream = ctx.register(ctx.flateStream(content));
    page.node.set(PDFName.of('Contents'), stream);
    if (annots.length > 0) {
      page.node.set(PDFName.of('Annots'), ctx.obj(annots));
    }
  }

  // Embed fonts now that glyph usage is known.
  for (const instance of await allInstances()) {
    const entry = fontRefs.get(instance.key);
    if (entry) {
      embedInstance(doc, instance, entry.ref);
    }
  }

  // Shared resource dictionary for every page.
  const fontDict = ctx.obj(Object.fromEntries([...fontRefs.values()].map(e => [e.name, e.ref])));
  const xobjDict = ctx.obj(Object.fromEntries([...imageRefs.values()].map(e => [e.name, e.ref])));
  const gsDict = ctx.obj(Object.fromEntries([...gsRefs.values()].map(e => [e.name, e.ref])));
  const patternDict = ctx.obj(Object.fromEntries([...patternRefs.entries()]));
  const resources = ctx.register(ctx.obj({ Font: fontDict, XObject: xobjDict, ExtGState: gsDict, Pattern: patternDict, ProcSet: ['PDF', 'Text', 'ImageB', 'ImageC', 'ImageI'] }));
  for (const page of pages) {
    page.node.set(PDFName.of('Resources'), resources);
  }

  if (options.outline && list.headings.length > 0) {
    buildOutline(doc, list, locate, pageRefs);
  }

  return await doc.save({ useObjectStreams: true });

  // MARK: - Helpers

  function linkAnnotation(op: Extract<PaintOp, { kind: 'link' }>, slice: PageSlice): PDFRef | undefined {
    const y1 = Math.max(op.rect.y, slice.start), y2 = Math.min(op.rect.y + op.rect.h, slice.end);
    if (y2 <= y1) return undefined;
    const rect = [
      margins.left + op.rect.x * s,
      pageH - margins.top - (y2 - slice.start) * s,
      margins.left + (op.rect.x + op.rect.w) * s,
      pageH - margins.top - (y1 - slice.start) * s,
    ];

    if (op.url) {
      return ctx.register(ctx.obj({
        Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], F: 4,
        A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(decodeURISafe(op.url))) },
      }));
    }

    if (op.targetId !== undefined) {
      const y = list.anchors.get(op.targetId);
      if (y === undefined) return undefined;
      const target = locate(y);
      return ctx.register(ctx.obj({
        Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], F: 4,
        Dest: [pageRefs[target.index], 'XYZ', PDFNull, Math.min(pageH, target.y + 8), PDFNull],
      }));
    }

    return undefined;
  }

  async function opContent(op: PaintOp, pageCtm: Matrix): Promise<string> {
    let out = '';
    const clips = op.clips ?? [];
    const needsQ = clips.length > 0 || op.kind !== 'text';
    if (needsQ) out += 'q\n';
    for (const c of clips) {
      out += `${fmt(c.x)} ${fmt(c.y)} ${fmt(c.w)} ${fmt(c.h)} re W n\n`;
    }

    switch (op.kind) {
      case 'path': {
        if (op.transform) out += matrixOps(op.transform);
        const ctm = op.transform ? multiply(pageCtm, op.transform) : pageCtm;
        const fill: RGBA | Gradient | undefined = op.gradient ?? op.fill;
        const stroke = op.stroke;
        const fa = op.gradient ? (op.gradient.opacity ?? 1) : (op.fill?.a ?? 1);
        const sa = op.strokeGradient ? (op.strokeGradient.opacity ?? 1) : (stroke?.color.a ?? 1);
        if (fa < 0.999 || sa < 0.999 || op.blend) out += `/${gs(fa, sa, op.blend)} gs\n`;
        if (op.gradient) out += `/Pattern cs /${pattern(op.gradient, ctm)} scn\n`;
        else if (op.fill) out += `${colorOps(op.fill, false)}\n`;
        if (stroke) {
          out += op.strokeGradient ? `/Pattern CS /${pattern(op.strokeGradient, ctm)} SCN\n` : `${colorOps(stroke.color, true)}\n`;
          out += `${fmt(stroke.width)} w\n`;
          out += `${stroke.cap === 'round' ? 1 : stroke.cap === 'square' ? 2 : 0} J\n`;
          out += `${stroke.join === 'round' ? 1 : stroke.join === 'bevel' ? 2 : 0} j\n`;
          out += `${fmt(stroke.miterLimit ?? 4)} M\n`;
          out += stroke.dash && stroke.dash.length > 0 ? `[${stroke.dash.map(fmt).join(' ')}] ${fmt(stroke.dashOffset ?? 0)} d\n` : '[] 0 d\n';
        }
        out += pathOps(op.path);
        const evenOdd = op.fillRule === 'evenodd';
        out += fill && stroke ? (evenOdd ? 'B*\n' : 'B\n') : fill ? (evenOdd ? 'f*\n' : 'f\n') : stroke ? 'S\n' : 'n\n';
        break;
      }
      case 'image': {
        const entry = await imageRef(op.imageKey);
        if (!entry) break;
        if ((op.opacity !== undefined && op.opacity < 0.999) || op.blend) out += `/${gs(op.opacity ?? 1, op.opacity ?? 1, op.blend)} gs\n`;
        const base: Matrix = [op.w, 0, 0, -op.h, op.x, op.y + op.h];
        out += matrixOps(op.transform ? multiply(op.transform, base) : base);
        out += `/${entry.name} Do\n`;
        break;
      }
      case 'text': {
        out += textContent(op, true);
        break;
      }
      default:
        break;
    }

    if (needsQ) out += 'Q\n';
    return out;
  }

  /**
   * Emit a text run. `flipped` is true inside the y-down document space.
   */
  function textContent(op: TextOp, flipped: boolean): string {
    const instance = options.instances.get(op.fontKey);
    if (!instance || op.glyphs.length === 0) return '';
    const { name } = fontRef(op.fontKey);
    const size = op.size;
    const skew = op.skew ?? 0;
    const sign = flipped ? -1 : 1;
    const widthOf = (cid: number) => {
      if (instance.invisible) return Math.round(instance.invisibleWidths?.get(cid) ?? 1000);
      const gid = cidToGid(instance).get(cid);
      return gid === undefined ? 0 : Math.round((instance.font.getGlyph(gid).advanceWidth * 1000) / instance.unitsPerEm);
    };

    let out = 'q\n';
    if (op.transform) out += matrixOps(op.transform);
    if (op.color.a < 0.999 || op.blend) out += `/${gs(op.color.a, op.color.a, op.blend)} gs\n`;
    out += `${colorOps(op.color, false)}\n`;
    out += 'BT\n';
    out += `/${name} ${fmt(size)} Tf\n`;
    if (instance.invisible) {
      out += '3 Tr\n';
    } else if (op.emboldenWidth) {
      out += `${colorOps(op.color, true)} ${fmt(op.emboldenWidth)} w 2 Tr\n`;
    }

    // Group glyphs sharing a baseline into TJ arrays.
    let i = 0;
    while (i < op.glyphs.length) {
      const first = op.glyphs[i];
      out += `1 0 ${fmt(skew)} ${fmt(sign)} ${fmt(first.x)} ${fmt(first.y)} Tm\n`;
      let tj = '[';
      let pen = first.x;
      let j = i;
      while (j < op.glyphs.length && Math.abs(op.glyphs[j].y - first.y) < 0.01) {
        const g = op.glyphs[j];
        const adjust = ((pen - g.x) * 1000) / size;
        if (j > i && Math.abs(adjust) > 0.01) tj += ` ${fmt(adjust)} `;
        tj += `<${g.gid.toString(16).padStart(4, '0')}>`;
        pen = g.x + (widthCache(instance, g.gid, widthOf) * size) / 1000;
        j++;
      }
      tj += '] TJ\n';
      out += tj;
      i = j;
    }

    out += 'ET\nQ\n';
    return out;
  }
}

const reverseMaps = new WeakMap<FontInstance, Map<number, number>>();
function cidToGid(instance: FontInstance) {
  let map = reverseMaps.get(instance);
  if (!map || map.size !== instance.used.size) {
    map = new Map([...instance.used.entries()].map(([gid, info]) => [info.cid, gid]));
    reverseMaps.set(instance, map);
  }
  return map;
}

const widthCaches = new WeakMap<FontInstance, Map<number, number>>();
function widthCache(instance: FontInstance, cid: number, compute: (cid: number) => number) {
  let cache = widthCaches.get(instance);
  if (!cache) {
    cache = new Map();
    widthCaches.set(instance, cache);
  }
  let w = cache.get(cid);
  if (w === undefined) {
    w = compute(cid);
    cache.set(cid, w);
  }
  return w;
}

function decodeURISafe(s: string) {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
}

function buildOutline(
  doc: PDFDocument,
  list: DisplayList,
  locate: (y: number) => { index: number; y: number },
  pageRefs: PDFRef[],
) {
  const ctx = doc.context;
  type Node = { title: string; level: number; dest: unknown[]; ref: PDFRef; children: Node[]; parent?: Node };
  const root: Node = { title: '', level: 0, dest: [], ref: ctx.nextRef(), children: [] };
  const stack: Node[] = [root];

  for (const heading of list.headings) {
    if (!heading.title) continue;
    const target = locate(heading.top);
    const node: Node = {
      title: heading.title,
      level: heading.level,
      dest: [pageRefs[target.index], PDFName.of('XYZ'), PDFNull, PDFNumber.of(Math.round(target.y + 6)), PDFNull],
      ref: ctx.nextRef(),
      children: [],
    };
    while (stack.length > 1 && stack[stack.length - 1].level >= heading.level) stack.pop();
    node.parent = stack[stack.length - 1];
    node.parent.children.push(node);
    stack.push(node);
  }

  const count = (n: Node): number => n.children.reduce((sum, c) => sum + 1 + count(c), 0);

  const assign = (node: Node) => {
    node.children.forEach((child, i) => {
      const dict: Record<string, unknown> = {
        Title: PDFHexString.fromText(child.title),
        Parent: node.ref,
        Dest: ctx.obj(child.dest as never),
      };
      if (i > 0) dict.Prev = node.children[i - 1].ref;
      if (i < node.children.length - 1) dict.Next = node.children[i + 1].ref;
      if (child.children.length > 0) {
        dict.First = child.children[0].ref;
        dict.Last = child.children[child.children.length - 1].ref;
        // Open top-level entries, collapse deeper ones.
        dict.Count = child.level <= 1 ? count(child) : -count(child);
      }
      ctx.assign(child.ref, ctx.obj(dict as never));
      assign(child);
    });
  };

  if (root.children.length === 0) return;
  assign(root);
  ctx.assign(root.ref, ctx.obj({
    Type: 'Outlines',
    First: root.children[0].ref,
    Last: root.children[root.children.length - 1].ref,
    Count: count(root),
  }));
  doc.catalog.set(PDFName.of('Outlines'), root.ref);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export { PDFDict, PDFArray };

function shadingDict(g: Gradient) {
  const stops = [...g.stops].sort((a, b) => a.offset - b.offset);
  if (stops.length === 0) stops.push({ offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } });
  if (stops[0].offset > 0) stops.unshift({ offset: 0, color: stops[0].color });
  if (stops[stops.length - 1].offset < 1) stops.push({ offset: 1, color: stops[stops.length - 1].color });
  if (stops.length === 1) stops.push({ offset: 1, color: stops[0].color });

  const rgb = (c: RGBA) => [c.r, c.g, c.b];
  const pieces = stops.slice(0, -1).map((stop, i) => ({
    FunctionType: 2, Domain: [0, 1], C0: rgb(stop.color), C1: rgb(stops[i + 1].color), N: 1,
  }));
  const fn = pieces.length === 1 ? pieces[0] : {
    FunctionType: 3,
    Domain: [0, 1],
    Functions: pieces,
    // Bounds must increase; nudge coincident stops (hard color changes).
    Bounds: stops.slice(1, -1).map((stop, i) => Math.min(1, Math.max(stop.offset, (stops[i].offset || 0) + 1e-5 * (i + 1)))),
    Encode: pieces.flatMap(() => [0, 1]),
  };

  return g.type === 'linear'
    ? { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [g.x1, g.y1, g.x2, g.y2], Function: fn, Extend: [true, true] }
    : { ShadingType: 3, ColorSpace: 'DeviceRGB', Coords: [g.fx, g.fy, 0, g.cx, g.cy, g.r], Function: fn, Extend: [true, true] };
}
