import { facesForFamily, matchFace, parseFamilyList, pingFangPath, type FaceDescriptor } from './registry';
import { getInstance, type FontInstance } from './loader';

export type TextStyle = {
  /** Raw computed font-family value. */
  familyValue: string;
  families: string[];
  weight: number;
  italic: boolean;
  /** Font size in px. */
  size: number;
};

export type ResolvedGlyph = {
  gid: number;
  /** Advance and offsets in px. */
  advance: number;
  xOffset: number;
  yOffset: number;
  /** Unicode text this glyph stands for (for ToUnicode). */
  text: string;
};

export type FontResolution = {
  kind: 'font';
  instance: FontInstance;
  glyphs: ResolvedGlyph[];
  syntheticBold: boolean;
  syntheticOblique: boolean;
};

export type Resolution = FontResolution | { kind: 'raster' };

export function textStyleFrom(cs: CSSStyleDeclaration, scale = 1): TextStyle {
  const weight = parseInt(cs.fontWeight, 10);
  return {
    familyValue: cs.fontFamily,
    families: parseFamilyList(cs.fontFamily),
    weight: Number.isFinite(weight) ? weight : (cs.fontWeight === 'bold' ? 700 : 400),
    italic: cs.fontStyle === 'italic' || cs.fontStyle.startsWith('oblique'),
    size: (parseFloat(cs.fontSize) || 16) * scale,
  };
}

const SYS = '/System/Library/Fonts';

const systemFamilies = new Set(['-apple-system', 'blinkmacsystemfont', 'system-ui', 'ui-sans-serif', '-apple-system-body', 'ui-monospace', 'sfmono-regular', 'sf mono', 'ui-serif', 'ui-rounded']);

function variableFace(family: string, file: string, postscriptName: string | undefined, range: [number, number], opticalSize = false): FaceDescriptor {
  return {
    id: `${file}#${postscriptName ?? ''}`,
    family,
    source: { kind: 'file', path: file, postscriptName },
    weight: range,
    italic: false,
    variable: true,
    opticalSize,
  };
}

/**
 * System fallback candidates (as families, so weights can be matched), resembling the cascade list
 * CoreText attaches to the system font. WebKit itself uses the private PingFang UI font for Han text,
 * whose outlines are stored in an undocumented table; PingFang SC has the same design and real weights.
 */
async function fallbackCandidates(): Promise<FaceDescriptor[][]> {
  const pingFang = await pingFangPath();
  const pingFangSC: FaceDescriptor[] = (['Ultralight', 'Thin', 'Light', 'Regular', 'Medium', 'Semibold'] as const).map((style, i) => ({
    id: `${pingFang}#PingFangSC-${style}`, family: 'PingFang SC',
    source: { kind: 'file' as const, path: pingFang, postscriptName: `PingFangSC-${style}` },
    weight: [100, 200, 300, 400, 500, 600][i], italic: false, variable: false,
  }));

  const groups: FaceDescriptor[][] = [
    pingFangSC,
    [variableFace('CJK Symbols Fallback', `${SYS}/CJKSymbolsFallback.ttc`, '.CJKSymbolsFallbackSC-Regular', [250, 900])],
    [variableFace('SF Arabic', `${SYS}/SFArabic.ttf`, undefined, [1, 1000], true)],
    [variableFace('SF Hebrew', `${SYS}/SFHebrew.ttf`, undefined, [1, 1000], true)],
    [variableFace('Thonburi UI', `${SYS}/ThonburiUI.ttc`, '.ThonburiUI-Regular', [300, 700])],
    ...['Devanagari', 'Bangla', 'Gujarati', 'Gurmukhi', 'Kannada', 'Malayalam', 'Odia', 'Tamil', 'Telugu']
      .map(name => [variableFace(`SF ${name}`, `${SYS}/SFIndia.ttc`, `.SF${name}-Regular`, [1, 1000], true)]),
    [variableFace('SF Armenian', `${SYS}/SFArmenian.ttf`, undefined, [1, 1000])],
    [variableFace('SF Georgian', `${SYS}/SFGeorgian.ttf`, undefined, [1, 1000])],
  ];

  for (const family of ['Lucida Grande', 'Apple Symbols', 'Menlo', 'Geneva', 'Hiragino Sans GB', 'Hiragino Sans', 'Apple SD Gothic Neo', 'Arial Unicode MS']) {
    const faces = await facesForFamily(family);
    if (faces.length > 0) groups.push(faces);
  }

  return groups;
}

let fallbackList: Promise<FaceDescriptor[][]> | undefined;

const emojiPattern = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
const ignorable = /[\u200B-\u200F\u2060-\u2064\uFE00-\uFE0F\u{E0100}-\u{E01EF}\uFEFF]/u;

/** Scripts that need contextual shaping or bidi reordering across a whole word. */
export const complexScript = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0FFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uA840-\uA87F\uA980-\uA9DF\uAA00-\uAA5F\uFB1D-\uFDFF\uFE70-\uFEFF]/;
export const rtlScript = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

export function isEmoji(grapheme: string) {
  if (!emojiPattern.test(grapheme)) {
    return false;
  }

  // Text-presentation symbols like © ® ™ ↔ are drawn from regular fonts unless VS16 is present.
  if (/\uFE0F|\p{Emoji_Presentation}|\p{Regional_Indicator}|\u20E3|\u200D/u.test(grapheme)) {
    return true;
  }

  const cp = grapheme.codePointAt(0) ?? 0;
  return cp >= 0x1F000;
}

/** Whether the font has glyphs for every non-ignorable code point of the text. */
function covers(instance: FontInstance, text: string) {
  for (const ch of text) {
    if (ignorable.test(ch)) {
      continue;
    }
    const cp = ch.codePointAt(0)!;
    if (!instance.font.hasGlyphForCodePoint(cp === 0xA0 ? 0x20 : cp)) {
      return false;
    }
  }
  return true;
}

function shape(instance: FontInstance, text: string, size: number): ResolvedGlyph[] {
  const scale = size / instance.unitsPerEm;
  try {
    const run = instance.font.layout(text.replace(/\u00A0/g, ' '));
    return run.glyphs.map((g: { id: number; codePoints?: number[] }, i: number) => ({
      gid: g.id,
      advance: run.positions[i].xAdvance * scale,
      xOffset: run.positions[i].xOffset * scale,
      yOffset: run.positions[i].yOffset * scale,
      text: g.codePoints && g.codePoints.length > 0 ? String.fromCodePoint(...g.codePoints) : '',
    })).filter((g: ResolvedGlyph) => g.gid !== 0);
  } catch {
    const glyph = instance.font.glyphForCodePoint(text.codePointAt(0)!);
    return glyph && glyph.id ? [{ gid: glyph.id, advance: glyph.advanceWidth * scale, xOffset: 0, yOffset: 0, text }] : [];
  }
}

const resolutionCache = new Map<string, Promise<Resolution>>();
const fallbackChoice = new Map<string, FaceDescriptor[]>();

/** Resolve the font WebKit used for a grapheme in a given style. */
export function resolveGrapheme(style: TextStyle, grapheme: string): Promise<Resolution> {
  const key = `${style.familyValue}|${style.weight}|${style.italic}|${style.size}|${grapheme}`;
  let cached = resolutionCache.get(key);
  if (!cached) {
    cached = isEmoji(grapheme)
      ? Promise.resolve({ kind: 'raster' } as const)
      : resolveText(style, grapheme).then(r => r ?? { kind: 'raster' } as const);
    resolutionCache.set(key, cached);
  }
  return cached;
}

/**
 * Resolve and shape a whole run (a word in a complex script) with one font, so contextual forms
 * and reordering are applied. Glyphs are returned in visual order.
 */
export async function resolveRun(style: TextStyle, text: string): Promise<FontResolution | undefined> {
  return await resolveText(style, text);
}

async function resolveText(style: TextStyle, text: string): Promise<FontResolution | undefined> {
  const tryFaces = async (faces: FaceDescriptor[]): Promise<FontResolution | undefined> => {
    const match = matchFace(faces, style.weight, style.italic);
    if (!match) return undefined;
    const instance = await getInstance(match.face, match.weight, style.size);
    if (!instance || !covers(instance, text)) return undefined;
    const glyphs = shape(instance, text, style.size);
    if (glyphs.length === 0 && !/^\s+$/.test(text)) return undefined;
    return { kind: 'font', instance, glyphs, syntheticBold: match.syntheticBold, syntheticOblique: match.syntheticOblique };
  };

  let anyFamily = false;
  for (const family of style.families) {
    const faces = await facesForFamily(family);
    if (faces.length === 0) continue;
    anyFamily = true;
    const hit = await tryFaces(faces);
    if (hit) return hit;

    // The system font carries CoreText's cascade list, which WebKit consults before the next family.
    if (systemFamilies.has(family.toLowerCase())) {
      const cascade = await systemFallback(style, text, tryFaces);
      if (cascade) return cascade;
    }
  }

  // No listed family exists: WebKit uses its standard font (Times).
  if (!anyFamily) {
    const hit = await tryFaces(await facesForFamily('times'));
    if (hit) return hit;
  }

  return await systemFallback(style, text, tryFaces);
}

async function systemFallback(
  style: TextStyle,
  text: string,
  tryFaces: (faces: FaceDescriptor[]) => Promise<FontResolution | undefined>,
): Promise<FontResolution | undefined> {
  const cp = firstSignificant(text);
  const blockKey = `${style.weight}|${style.italic}|${cp >> 7}`;
  const remembered = fallbackChoice.get(blockKey);
  if (remembered) {
    const hit = await tryFaces(remembered);
    if (hit) return hit;
  }

  const candidates = await (fallbackList ??= fallbackCandidates());
  for (const faces of orderForScript(candidates, cp)) {
    const hit = await tryFaces(faces);
    if (hit) {
      if ((globalThis as unknown as { __vpdfDebug?: boolean }).__vpdfDebug) {
        console.log(`[vector-pdf] fallback ${JSON.stringify(text)} U+${cp.toString(16)} -> ${faces[0].family}`);
      }
      fallbackChoice.set(blockKey, faces);
      return hit;
    }
  }

  return undefined;
}

function firstSignificant(text: string) {
  for (const ch of text) {
    if (!ignorable.test(ch) && !/\s/.test(ch)) return ch.codePointAt(0)!;
  }
  return text.codePointAt(0) ?? 0;
}

/** Prefer the fonts CoreText would pick for the script, so large fonts are only read when needed. */
function orderForScript(groups: FaceDescriptor[][], cp: number) {
  const family = (g: FaceDescriptor[]) => g[0].family;
  const pick = (names: string[]) => [
    ...names.map(n => groups.find(g => family(g) === n)).filter((g): g is FaceDescriptor[] => !!g),
    ...groups.filter(g => !names.includes(family(g))),
  ];
  const within = (lo: number, hi: number) => cp >= lo && cp <= hi;
  const isHan = within(0x2E80, 0x2FDF) || within(0x3000, 0x303F) || within(0x3100, 0x312F) || within(0x31A0, 0x31BF)
    || within(0x3200, 0x9FFF) || within(0xF900, 0xFAFF) || within(0xFE30, 0xFE4F) || within(0xFF00, 0xFFEF) || within(0x20000, 0x3FFFF);
  if (isHan) return pick(['PingFang SC', 'CJK Symbols Fallback', 'Hiragino Sans GB']);
  if (within(0x3040, 0x30FF) || within(0x31F0, 0x31FF)) return pick(['PingFang SC', 'Hiragino Sans', 'CJK Symbols Fallback']);
  if (within(0x1100, 0x11FF) || within(0x3130, 0x318F) || within(0xAC00, 0xD7AF)) return pick(['Apple SD Gothic Neo']);
  if (within(0x0590, 0x05FF) || within(0xFB1D, 0xFB4F)) return pick(['SF Hebrew']);
  if (within(0x0600, 0x08FF) || within(0xFB50, 0xFDFF) || within(0xFE70, 0xFEFF)) return pick(['SF Arabic']);
  if (within(0x0E00, 0x0E7F)) return pick(['Thonburi UI']);
  if (within(0x0900, 0x097F)) return pick(['SF Devanagari']);
  if (within(0x0980, 0x09FF)) return pick(['SF Bangla']);
  if (within(0x0A00, 0x0A7F)) return pick(['SF Gurmukhi']);
  if (within(0x0A80, 0x0AFF)) return pick(['SF Gujarati']);
  if (within(0x0B00, 0x0B7F)) return pick(['SF Odia']);
  if (within(0x0B80, 0x0BFF)) return pick(['SF Tamil']);
  if (within(0x0C00, 0x0C7F)) return pick(['SF Telugu']);
  if (within(0x0C80, 0x0CFF)) return pick(['SF Kannada']);
  if (within(0x0D00, 0x0D7F)) return pick(['SF Malayalam']);
  if (within(0x0530, 0x058F)) return pick(['SF Armenian']);
  if (within(0x10A0, 0x10FF)) return pick(['SF Georgian']);
  return pick(['Lucida Grande', 'Apple Symbols', 'Menlo', 'Geneva', 'CJK Symbols Fallback', 'PingFang SC', 'Arial Unicode MS']);
}

export function clearResolutionCache() {
  resolutionCache.clear();
}
