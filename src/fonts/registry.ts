import { MarkEdit } from 'markedit-api';
import * as fontkit from 'fontkit';
import { katexFontData } from './katex';
import { readFileBytes } from './loader';

/**
 * Maps CSS font-family names to font files that can be read and embedded.
 *
 * WebKit lays the document out with installed system fonts; to draw the exact same glyphs we read
 * the same font files (via MarkEdit.getFileObject) and pull outlines from them with fontkit.
 */

export type FaceSource =
  | { kind: 'file'; path: string; postscriptName?: string }
  | { kind: 'data'; name: string; dataUrl: string };

export type FaceDescriptor = {
  id: string;
  family: string;
  source: FaceSource;
  /** Static weight, or the supported range for variable fonts. */
  weight: number | [number, number];
  italic: boolean;
  variable: boolean;
  /** Whether the font has an 'opsz' axis that WebKit drives from the font size. */
  opticalSize?: boolean;
};

const SYS = '/System/Library/Fonts';
const SUP = '/System/Library/Fonts/Supplemental';

type StaticSpec = [file: string, weight: number, italic: boolean, postscriptName?: string];

function statics(family: string, specs: StaticSpec[]): FaceDescriptor[] {
  return specs.map(([file, weight, italic, postscriptName]) => ({
    id: `${file}#${postscriptName ?? ''}`,
    family,
    source: { kind: 'file', path: file, postscriptName },
    weight,
    italic,
    variable: false,
  }));
}

function variable(family: string, upright: string, italic: string | undefined, range: [number, number], opticalSize: boolean): FaceDescriptor[] {
  const faces: FaceDescriptor[] = [{
    id: upright, family, source: { kind: 'file', path: upright }, weight: range, italic: false, variable: true, opticalSize,
  }];
  if (italic) {
    faces.push({ id: italic, family, source: { kind: 'file', path: italic }, weight: range, italic: true, variable: true, opticalSize });
  }
  return faces;
}

const pingFangWeights: [string, number][] = [
  ['Ultralight', 100], ['Thin', 200], ['Light', 300], ['Regular', 400], ['Medium', 500], ['Semibold', 600],
];

function pingFang(region: 'SC' | 'TC' | 'HK' | 'MO', path: string): FaceDescriptor[] {
  return statics(`PingFang ${region}`, pingFangWeights.map(([style, weight]) => [path, weight, false, `PingFang${region}-${style}`]));
}

const systemUI = () => variable('system-ui', `${SYS}/SFNS.ttf`, `${SYS}/SFNSItalic.ttf`, [1, 1000], true);
const sfMono = () => variable('SF Mono', `${SYS}/SFNSMono.ttf`, `${SYS}/SFNSMonoItalic.ttf`, [300, 900], false);

/** Families with known locations. Keys are lower-cased. */
const knownFamilies: Record<string, () => Promise<FaceDescriptor[]> | FaceDescriptor[]> = {
  '-apple-system': systemUI,
  'blinkmacsystemfont': systemUI,
  'system-ui': systemUI,
  'ui-sans-serif': systemUI,
  '-apple-system-body': systemUI,
  'sf pro': systemUI,
  'sf pro text': systemUI,
  'sf pro display': systemUI,
  '.sf ns': systemUI,
  'ui-monospace': sfMono,
  'sfmono-regular': sfMono,
  'sf mono': sfMono,
  'ui-serif': () => [
    { id: `${SYS}/NewYork.ttf`, family: 'New York', source: { kind: 'file', path: `${SYS}/NewYork.ttf` }, weight: [400, 1000], italic: false, variable: true, opticalSize: true },
    { id: `${SYS}/NewYorkItalic.ttf`, family: 'New York', source: { kind: 'file', path: `${SYS}/NewYorkItalic.ttf` }, weight: [400, 1000], italic: true, variable: true, opticalSize: true },
  ],
  'menlo': () => statics('Menlo', [
    [`${SYS}/Menlo.ttc`, 400, false, 'Menlo-Regular'],
    [`${SYS}/Menlo.ttc`, 700, false, 'Menlo-Bold'],
    [`${SYS}/Menlo.ttc`, 400, true, 'Menlo-Italic'],
    [`${SYS}/Menlo.ttc`, 700, true, 'Menlo-BoldItalic'],
  ]),
  'monaco': () => statics('Monaco', [[`${SYS}/Monaco.ttf`, 400, false]]),
  'courier': () => statics('Courier', [
    [`${SYS}/Courier.ttc`, 400, false, 'Courier'],
    [`${SYS}/Courier.ttc`, 700, false, 'Courier-Bold'],
    [`${SYS}/Courier.ttc`, 400, true, 'Courier-Oblique'],
    [`${SYS}/Courier.ttc`, 700, true, 'Courier-BoldOblique'],
  ]),
  'monospace': () => knownFamilies['courier'](),
  'helvetica': () => statics('Helvetica', [
    [`${SYS}/Helvetica.ttc`, 400, false, 'Helvetica'],
    [`${SYS}/Helvetica.ttc`, 700, false, 'Helvetica-Bold'],
    [`${SYS}/Helvetica.ttc`, 400, true, 'Helvetica-Oblique'],
    [`${SYS}/Helvetica.ttc`, 700, true, 'Helvetica-BoldOblique'],
    [`${SYS}/Helvetica.ttc`, 300, false, 'Helvetica-Light'],
    [`${SYS}/Helvetica.ttc`, 300, true, 'Helvetica-LightOblique'],
  ]),
  'sans-serif': () => knownFamilies['helvetica'](),
  'helvetica neue': () => statics('Helvetica Neue', [
    [`${SYS}/HelveticaNeue.ttc`, 400, false, 'HelveticaNeue'],
    [`${SYS}/HelveticaNeue.ttc`, 700, false, 'HelveticaNeue-Bold'],
    [`${SYS}/HelveticaNeue.ttc`, 400, true, 'HelveticaNeue-Italic'],
    [`${SYS}/HelveticaNeue.ttc`, 700, true, 'HelveticaNeue-BoldItalic'],
    [`${SYS}/HelveticaNeue.ttc`, 500, false, 'HelveticaNeue-Medium'],
    [`${SYS}/HelveticaNeue.ttc`, 300, false, 'HelveticaNeue-Light'],
  ]),
  'times': () => statics('Times', [
    [`${SYS}/Times.ttc`, 400, false, 'Times-Roman'],
    [`${SYS}/Times.ttc`, 700, false, 'Times-Bold'],
    [`${SYS}/Times.ttc`, 400, true, 'Times-Italic'],
    [`${SYS}/Times.ttc`, 700, true, 'Times-BoldItalic'],
  ]),
  'serif': () => knownFamilies['times'](),
  'lucida grande': () => statics('Lucida Grande', [
    [`${SYS}/LucidaGrande.ttc`, 400, false, 'LucidaGrande'],
    [`${SYS}/LucidaGrande.ttc`, 700, false, 'LucidaGrande-Bold'],
  ]),
  'geneva': () => statics('Geneva', [[`${SYS}/Geneva.ttf`, 400, false]]),
  'apple symbols': () => statics('Apple Symbols', [[`${SYS}/Apple Symbols.ttf`, 400, false]]),
  'hiragino sans gb': () => statics('Hiragino Sans GB', [
    [`${SYS}/Hiragino Sans GB.ttc`, 300, false, 'HiraginoSansGB-W3'],
    [`${SYS}/Hiragino Sans GB.ttc`, 600, false, 'HiraginoSansGB-W6'],
  ]),
  'hiragino sans': () => statics('Hiragino Sans', [
    [`${SYS}/ヒラギノ角ゴシック W3.ttc`, 300, false, 'HiraginoSans-W3'],
    [`${SYS}/ヒラギノ角ゴシック W4.ttc`, 400, false, 'HiraginoSans-W4'],
    [`${SYS}/ヒラギノ角ゴシック W5.ttc`, 500, false, 'HiraginoSans-W5'],
    [`${SYS}/ヒラギノ角ゴシック W6.ttc`, 600, false, 'HiraginoSans-W6'],
    [`${SYS}/ヒラギノ角ゴシック W7.ttc`, 700, false, 'HiraginoSans-W7'],
  ]),
  'heiti sc': () => statics('Heiti SC', [
    [`${SYS}/STHeiti Light.ttc`, 300, false, 'STHeitiSC-Light'],
    [`${SYS}/STHeiti Medium.ttc`, 500, false, 'STHeitiSC-Medium'],
  ]),
  'heiti tc': () => statics('Heiti TC', [
    [`${SYS}/STHeiti Light.ttc`, 300, false, 'STHeitiTC-Light'],
    [`${SYS}/STHeiti Medium.ttc`, 500, false, 'STHeitiTC-Medium'],
  ]),
  'apple sd gothic neo': () => statics('Apple SD Gothic Neo', [
    [`${SYS}/AppleSDGothicNeo.ttc`, 400, false, 'AppleSDGothicNeo-Regular'],
    [`${SYS}/AppleSDGothicNeo.ttc`, 500, false, 'AppleSDGothicNeo-Medium'],
    [`${SYS}/AppleSDGothicNeo.ttc`, 600, false, 'AppleSDGothicNeo-SemiBold'],
    [`${SYS}/AppleSDGothicNeo.ttc`, 700, false, 'AppleSDGothicNeo-Bold'],
  ]),
  'pingfang sc': async () => pingFang('SC', await pingFangPath()),
  'pingfang tc': async () => pingFang('TC', await pingFangPath()),
  'pingfang hk': async () => pingFang('HK', await pingFangPath()),
  'pingfang mo': async () => pingFang('MO', await pingFangPath()),
};

/** Supplemental fonts named "<Family>[ Bold][ Italic].ttf". */
const supplementalFamilies: Record<string, string> = {
  'arial': 'Arial',
  'arial black': 'Arial Black',
  'arial narrow': 'Arial Narrow',
  'arial unicode ms': 'Arial Unicode',
  'georgia': 'Georgia',
  'verdana': 'Verdana',
  'tahoma': 'Tahoma',
  'trebuchet ms': 'Trebuchet MS',
  'times new roman': 'Times New Roman',
  'courier new': 'Courier New',
  'comic sans ms': 'Comic Sans MS',
  'impact': 'Impact',
  'andale mono': 'Andale Mono',
  'microsoft sans serif': 'Microsoft Sans Serif',
  'brush script mt': 'Brush Script',
};

const familyCache = new Map<string, Promise<FaceDescriptor[]>>();

export function facesForFamily(name: string): Promise<FaceDescriptor[]> {
  const key = name.trim().toLowerCase();
  let cached = familyCache.get(key);
  if (!cached) {
    cached = lookupFamily(key).catch(() => []);
    familyCache.set(key, cached);
  }
  return cached;
}

async function lookupFamily(key: string): Promise<FaceDescriptor[]> {
  const katex = katexFaces(key);
  if (katex.length > 0) {
    return katex;
  }

  const known = knownFamilies[key];
  if (known) {
    return await known();
  }

  const supplemental = supplementalFamilies[key];
  if (supplemental) {
    return await supplementalFaces(key, supplemental);
  }

  return await scannedFaces(key);
}

function katexFaces(key: string): FaceDescriptor[] {
  if (!key.startsWith('katex_')) {
    return [];
  }

  const faces: FaceDescriptor[] = [];
  for (const [fileName, dataUrl] of Object.entries(katexFontData)) {
    // e.g. KaTeX_Main-BoldItalic
    const [family, style] = fileName.split('-');
    if (family.toLowerCase() !== key) {
      continue;
    }

    faces.push({
      id: `katex:${fileName}`,
      family,
      source: { kind: 'data', name: fileName, dataUrl },
      weight: style.includes('Bold') ? 700 : 400,
      italic: style.includes('Italic'),
      variable: false,
    });
  }

  return faces;
}

async function supplementalFaces(key: string, base: string): Promise<FaceDescriptor[]> {
  const files = await listDirectory(SUP);
  return facesFromFileNames(key, base, SUP, files);
}

function facesFromFileNames(key: string, base: string, dir: string, files: string[]): FaceDescriptor[] {
  const faces: FaceDescriptor[] = [];
  const lowerBase = base.toLowerCase();
  for (const file of files) {
    const match = /^(.*?)\.(ttf|otf)$/i.exec(file);
    if (!match) {
      continue;
    }

    const stem = match[1];
    const lower = stem.toLowerCase();
    if (lower !== lowerBase && !lower.startsWith(`${lowerBase} `)) {
      continue;
    }

    const suffix = lower.slice(lowerBase.length).trim();
    if (suffix !== '' && !/^(bold|italic|bold italic|oblique|bold oblique|regular)$/.test(suffix)) {
      continue;
    }

    faces.push({
      id: `${dir}/${file}`,
      family: key,
      source: { kind: 'file', path: `${dir}/${file}` },
      weight: suffix.includes('bold') ? 700 : 400,
      italic: suffix.includes('italic') || suffix.includes('oblique'),
      variable: false,
    });
  }

  return faces;
}

type FontFile = { path: string; stem: string };
let fontFileIndex: Promise<FontFile[]> | undefined;

/** All font files in the standard font folders, including downloadable system font assets. */
function fontFiles(): Promise<FontFile[]> {
  fontFileIndex ??= (async () => {
    const home = await homeDirectory();
    const dirs = [SYS, SUP, '/Library/Fonts', ...(home ? [`${home}/Library/Fonts`] : [])];
    const assets = '/System/Library/AssetsV2';
    for (const collection of (await listDirectory(assets)).filter(n => n.startsWith('com_apple_MobileAsset_Font'))) {
      for (const asset of await listDirectory(`${assets}/${collection}`)) {
        if (asset.endsWith('.asset')) dirs.push(`${assets}/${collection}/${asset}/AssetData`);
      }
    }

    const out: FontFile[] = [];
    for (const dir of dirs) {
      for (const file of await listDirectory(dir)) {
        const match = /^(.*)\.(ttf|otf|ttc|otc)$/i.exec(file);
        if (match) out.push({ path: `${dir}/${file}`, stem: match[1] });
      }
    }
    return out;
  })();
  return fontFileIndex;
}

const normalizeName = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');

/* eslint-disable @typescript-eslint/no-explicit-any */
async function scannedFaces(key: string): Promise<FaceDescriptor[]> {
  const wanted = normalizeName(key);
  if (!wanted) return [];
  const candidates = (await fontFiles()).filter(f => {
    const stem = normalizeName(f.stem);
    return stem.length > 1 && (wanted.startsWith(stem) || stem.startsWith(wanted));
  }).slice(0, 12);

  const faces: FaceDescriptor[] = [];
  for (const file of candidates) {
    const bytes = await readFileBytes(file.path);
    if (!bytes) continue;
    let parsed: any;
    try {
      parsed = (fontkit as any).create(bytes);
    } catch {
      continue;
    }

    const members: any[] = Array.isArray(parsed?.fonts) ? parsed.fonts : [parsed];
    for (const face of members) {
      const names = [face.familyName, safeName(face, 'preferredFamily')].filter(Boolean).map((n: string) => normalizeName(n));
      if (!names.includes(wanted)) continue;
      const os2 = face['OS/2'] ?? {};
      const axes = face.variationAxes ?? {};
      const italic = (face.italicAngle ?? 0) !== 0 || !!os2.fsSelection?.italic || /italic|oblique/i.test(face.subfamilyName ?? '');
      faces.push({
        id: `${file.path}#${face.postscriptName ?? ''}`,
        family: key,
        source: { kind: 'file', path: file.path, postscriptName: Array.isArray(parsed?.fonts) ? face.postscriptName : undefined },
        weight: axes.wght ? [axes.wght.min, axes.wght.max] : (os2.usWeightClass || 400),
        italic,
        variable: !!axes.wght,
        opticalSize: !!axes.opsz,
      });
    }
    if (faces.length > 0) break;
  }

  return faces;
}

function safeName(face: any, key: string): string | undefined {
  try {
    return face.getName?.(key) ?? undefined;
  } catch {
    return undefined;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function homeDirectory(): Promise<string | undefined> {
  // The document path usually lives under the home folder: /Users/<name>/...
  try {
    const info = await MarkEdit.getFileInfo?.();
    // Untitled documents: MarkEdit's own folder also lives under the home folder.
    const path = info?.filePath ?? MarkEdit.getDirectoryPath?.('documents') ?? '';
    return /^(\/Users\/[^/]+)/.exec(path)?.[1];
  } catch {
    return undefined;
  }
}

const directoryCache = new Map<string, Promise<string[]>>();

export function listDirectory(path: string): Promise<string[]> {
  let cached = directoryCache.get(path);
  if (!cached) {
    cached = (async () => {
      try {
        return (await MarkEdit.listFiles?.(path)) ?? [];
      } catch {
        return [];
      }
    })();
    directoryCache.set(path, cached);
  }
  return cached;
}

let pingFangLocation: Promise<string> | undefined;

/** PingFang ships as a downloadable system asset whose folder name is a content hash. */
export function pingFangPath(): Promise<string> {
  pingFangLocation ??= (async () => {
    const direct = `${SYS}/PingFang.ttc`;
    if ((await listDirectory(SYS)).includes('PingFang.ttc')) {
      return direct;
    }

    const assets = '/System/Library/AssetsV2';
    const collections = (await listDirectory(assets))
      .filter(name => name.startsWith('com_apple_MobileAsset_Font'))
      .sort()
      .reverse();

    for (const collection of collections) {
      const base = `${assets}/${collection}`;
      for (const asset of await listDirectory(base)) {
        if (!asset.endsWith('.asset')) {
          continue;
        }

        const files = await listDirectory(`${base}/${asset}/AssetData`);
        if (files.includes('PingFang.ttc')) {
          return `${base}/${asset}/AssetData/PingFang.ttc`;
        }
      }
    }

    return direct;
  })();

  return pingFangLocation;
}

/**
 * CSS font matching (CSS Fonts 4 §5.2) for weight and style, with synthesis flags like WebKit.
 */
export function matchFace(faces: FaceDescriptor[], weight: number, italic: boolean) {
  if (faces.length === 0) {
    return undefined;
  }

  let pool = faces.filter(f => f.italic === italic);
  let syntheticOblique = false;
  if (pool.length === 0) {
    pool = faces;
    syntheticOblique = italic;
  }

  const covers = (f: FaceDescriptor) => Array.isArray(f.weight) ? (weight >= f.weight[0] && weight <= f.weight[1]) : f.weight === weight;
  const exact = pool.find(covers);
  let chosen = exact;
  if (!chosen) {
    const lo = (f: FaceDescriptor) => Array.isArray(f.weight) ? f.weight[0] : f.weight;
    const hi = (f: FaceDescriptor) => Array.isArray(f.weight) ? f.weight[1] : f.weight;
    const heavier = pool.filter(f => lo(f) > weight).sort((a, b) => lo(a) - lo(b));
    const lighter = pool.filter(f => hi(f) < weight).sort((a, b) => hi(b) - hi(a));
    if (weight >= 400 && weight <= 500) {
      const upTo500 = heavier.filter(f => lo(f) <= 500);
      chosen = upTo500[0] ?? lighter[0] ?? heavier[0];
    } else if (weight < 400) {
      chosen = lighter[0] ?? heavier[0];
    } else {
      chosen = heavier[0] ?? lighter[0];
    }
  }

  if (!chosen) {
    return undefined;
  }

  const effectiveWeight = Array.isArray(chosen.weight)
    ? Math.max(chosen.weight[0], Math.min(chosen.weight[1], weight))
    : chosen.weight;

  return {
    face: chosen,
    weight: effectiveWeight,
    syntheticBold: weight >= 600 && effectiveWeight < 600,
    syntheticOblique,
  };
}

/** Parse a computed font-family value into a list of family names. */
export function parseFamilyList(value: string): string[] {
  const out: string[] = [];
  const re = /\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,]+))\s*(?:,|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    const name = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (name) {
      out.push(name);
    }
    if (re.lastIndex >= value.length) {
      break;
    }
  }
  return out;
}
