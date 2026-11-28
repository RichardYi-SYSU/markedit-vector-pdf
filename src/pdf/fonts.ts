import opentype from 'opentype.js';
import { PDFDocument, PDFName, PDFString, PDFRef, PDFHexString } from 'pdf-lib';
import type { FontInstance } from '../fonts/loader';

/* eslint-disable @typescript-eslint/no-explicit-any */

let subsetCounter = 0;

function subsetTag() {
  // Six uppercase letters, unique per font in a document.
  let n = subsetCounter++;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag = String.fromCharCode(65 + (n % 26)) + tag;
    n = Math.floor(n / 26);
  }
  return tag;
}

function toOpentypePath(commands: { command: string; args: number[] }[]) {
  const p = new opentype.Path();
  for (const { command, args: a } of commands) {
    switch (command) {
      case 'moveTo': p.moveTo(a[0], a[1]); break;
      case 'lineTo': p.lineTo(a[0], a[1]); break;
      case 'quadraticCurveTo': p.quadraticCurveTo(a[0], a[1], a[2], a[3]); break;
      case 'bezierCurveTo': p.curveTo(a[0], a[1], a[2], a[3], a[4], a[5]); break;
      case 'closePath': p.close(); break;
      default: break;
    }
  }
  return p;
}

/**
 * Build a compact CFF-flavored OpenType font containing only the used glyphs (CID order),
 * then embed it as a Type0 / CIDFontType0 font with explicit widths and a ToUnicode CMap.
 */
export function embedInstance(doc: PDFDocument, instance: FontInstance, ref: PDFRef) {
  const ctx = doc.context;
  const upm = instance.unitsPerEm;
  const entries = [...instance.used.entries()].sort((a, b) => a[1].cid - b[1].cid);
  const maxCid = entries.length > 0 ? entries[entries.length - 1][1].cid : 0;

  const glyphs: any[] = [new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: Math.round(upm / 2), path: new opentype.Path() })];
  const widths: number[] = [];
  let bboxMinX = 0, bboxMinY = 0, bboxMaxX = 0, bboxMaxY = 0;

  // Fill CIDs densely: cid i ↔ glyph index i.
  const byCid = new Map(entries.map(([gid, info]) => [info.cid, { gid, text: info.text }]));
  for (let cid = 1; cid <= maxCid; cid++) {
    const info = byCid.get(cid);
    let advance = 0;
    let path = new opentype.Path();
    if (info) {
      if (instance.invisible) {
        advance = instance.invisibleWidths?.get(cid) ?? 1000;
      } else {
        try {
          const glyph = instance.font.getGlyph(info.gid);
          advance = glyph.advanceWidth ?? 0;
          path = toOpentypePath(glyph.path?.commands ?? []);
          const bbox = glyph.bbox;
          if (bbox && Number.isFinite(bbox.minX)) {
            bboxMinX = Math.min(bboxMinX, bbox.minX); bboxMinY = Math.min(bboxMinY, bbox.minY);
            bboxMaxX = Math.max(bboxMaxX, bbox.maxX); bboxMaxY = Math.max(bboxMaxY, bbox.maxY);
          }
        } catch (error) {
          console.warn('[vector-pdf] glyph extraction failed', error);
        }
      }
    }

    glyphs.push(new opentype.Glyph({ name: `g${cid}`, unicode: 0xE000 + (cid % 0x1800), advanceWidth: Math.round(advance), path }));
    widths.push(Math.round((advance * 1000) / upm));
  }

  const familyName = `VPDF${instance.label}`.slice(0, 60);
  const font = new opentype.Font({
    familyName,
    styleName: 'Regular',
    unitsPerEm: upm,
    ascender: Math.round(instance.ascent),
    descender: Math.round(instance.descent),
    glyphs,
  });
  const otf = new Uint8Array(font.toArrayBuffer());

  const baseFont = `${subsetTag()}+${instance.label}`;
  const k = 1000 / upm;
  const fontFile = ctx.register(ctx.flateStream(otf, { Subtype: 'OpenType' }));
  const descriptor = ctx.register(ctx.obj({
    Type: 'FontDescriptor',
    FontName: baseFont,
    Flags: 4,
    FontBBox: [Math.round(bboxMinX * k), Math.round(bboxMinY * k), Math.round(bboxMaxX * k), Math.round(bboxMaxY * k)],
    ItalicAngle: instance.italicAngle || 0,
    Ascent: Math.round(instance.ascent * k),
    Descent: Math.round(instance.descent * k),
    CapHeight: Math.round(instance.capHeight * k),
    StemV: 80,
    FontFile3: fontFile,
  }));

  const cidFont = ctx.register(ctx.obj({
    Type: 'Font',
    Subtype: 'CIDFontType0',
    BaseFont: baseFont,
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
    FontDescriptor: descriptor,
    DW: 0,
    W: widths.length > 0 ? [1, widths] : [],
  }));

  const toUnicode = ctx.register(ctx.flateStream(buildToUnicode(byCid)));
  ctx.assign(ref, ctx.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: baseFont,
    Encoding: 'Identity-H',
    DescendantFonts: [cidFont],
    ToUnicode: toUnicode,
  }));
}

function utf16Hex(s: string) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    out += s.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return out;
}

function buildToUnicode(byCid: Map<number, { gid: number; text: string }>) {
  const lines: string[] = [];
  const mapped = [...byCid.entries()].filter(([, v]) => v.text.length > 0).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < mapped.length; i += 100) {
    const chunk = mapped.slice(i, i + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [cid, { text }] of chunk) {
      lines.push(`<${cid.toString(16).padStart(4, '0')}> <${utf16Hex(text)}>`);
    }
    lines.push('endbfchar');
  }

  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...lines,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}

export function hexText(s: string) {
  return PDFHexString.fromText(s);
}

export { PDFName };
