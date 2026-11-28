import * as fontkit from 'fontkit';
import { MarkEdit } from 'markedit-api';
import type { FaceDescriptor } from './registry';
import { base64ToBytes, dataUrlToBytes } from '../utils/base64';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type FontkitFont = any;
export type FontkitGlyph = any;

/**
 * A concrete font instance (face + variation coordinates) that glyphs are drawn from.
 * Each instance becomes one embedded PDF font.
 */
export type FontInstance = {
  key: string;
  label: string;
  font: FontkitFont;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  /** Source glyph id → info about the glyph in the embedded font. */
  used: Map<number, { cid: number; text: string }>;
  /** Next CID to assign (0 is .notdef). */
  nextCid: number;
  /** Invisible instances only carry text for extraction (emoji, rasterized glyphs). */
  invisible?: boolean;
  invisibleWidths?: Map<number, number>;
  underlinePosition: number;
  underlineThickness: number;
};

const fileCache = new Map<string, Promise<Uint8Array | undefined>>();

export function readFileBytes(path: string): Promise<Uint8Array | undefined> {
  let cached = fileCache.get(path);
  if (!cached) {
    cached = (async () => {
      try {
        const t0 = performance.now();
        const object = await MarkEdit.getFileObject(path);
        const t1 = performance.now();
        const bytes = object?.data ? await base64ToBytes(object.data) : undefined;
        if ((window as unknown as { __vpdfDebug?: boolean }).__vpdfDebug) {
          console.log(`[vector-pdf] read ${path.split('/').pop()} ${bytes?.length ?? 0}B bridge=${Math.round(t1 - t0)}ms decode=${Math.round(performance.now() - t1)}ms`);
        }
        return bytes;
      } catch (error) {
        console.error(`[vector-pdf] failed to read ${path}`, error);
        return undefined;
      }
    })();
    fileCache.set(path, cached);
  }
  return cached;
}

const faceCache = new Map<string, Promise<FontkitFont | undefined>>();

export function loadFace(desc: FaceDescriptor): Promise<FontkitFont | undefined> {
  let cached = faceCache.get(desc.id);
  if (!cached) {
    cached = (async () => {
      const bytes = desc.source.kind === 'file'
        ? await readFileBytes(desc.source.path)
        : await dataUrlToBytes(desc.source.dataUrl);
      if (!bytes) {
        return undefined;
      }

      try {
        const postscriptName = desc.source.kind === 'file' ? desc.source.postscriptName : undefined;
        const font = (fontkit as any).create(bytes, postscriptName);
        if (font && Array.isArray(font.fonts)) {
          // A collection without a requested name: use the first face.
          return font.fonts[0];
        }
        return font;
      } catch (error) {
        console.error(`[vector-pdf] failed to parse font ${desc.id}`, error);
        return undefined;
      }
    })();
    faceCache.set(desc.id, cached);
  }
  return cached;
}

const instanceCache = new Map<string, Promise<FontInstance | undefined>>();
let instanceCounter = 0;

/** Variation coordinates WebKit uses for a CSS weight / size on a given face. */
export function variationFor(desc: FaceDescriptor, font: FontkitFont, weight: number, sizePx: number): Record<string, number> | undefined {
  const axes = font.variationAxes ?? {};
  if (!desc.variable || Object.keys(axes).length === 0) {
    return undefined;
  }

  const coords: Record<string, number> = {};
  if (axes.wght) {
    coords.wght = clamp(monoWeight(desc, weight) ?? weight, axes.wght.min, axes.wght.max);
  }
  if (axes.YAXS && desc.family === 'SF Mono') {
    coords.YAXS = clamp(monoYaxs(weight), axes.YAXS.min, axes.YAXS.max);
  }
  if (axes.opsz && desc.opticalSize) {
    coords.opsz = clamp(sizePx, axes.opsz.min, axes.opsz.max);
  }
  return coords;
}

// SF Mono named instances measured from CoreText (wght / YAXS).
const monoTable: [number, number, number][] = [
  [300, 294.673, 294.673],
  [400, 400, 324.3341],
  [500, 483.535, 320.702],
  [600, 571.3074, 324.9394],
  [700, 683.2929, 335.8352],
  [800, 790, 360],
  [900, 900, 380],
];

function interpolate(weight: number, column: 1 | 2) {
  if (weight <= monoTable[0][0]) return monoTable[0][column];
  for (let i = 1; i < monoTable.length; i++) {
    const [w1] = monoTable[i];
    const [w0] = monoTable[i - 1];
    if (weight <= w1) {
      const t = (weight - w0) / (w1 - w0);
      return monoTable[i - 1][column] + t * (monoTable[i][column] - monoTable[i - 1][column]);
    }
  }
  return monoTable[monoTable.length - 1][column];
}

function monoWeight(desc: FaceDescriptor, weight: number) {
  return desc.family === 'SF Mono' ? interpolate(weight, 1) : undefined;
}

function monoYaxs(weight: number) {
  return interpolate(weight, 2);
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function getInstance(desc: FaceDescriptor, weight: number, sizePx: number): Promise<FontInstance | undefined> {
  return (async () => {
    const base = await loadFace(desc);
    if (!base) {
      return undefined;
    }

    const coords = variationFor(desc, base, weight, sizePx);
    // Round coordinates so nearby sizes share one embedded font.
    const rounded = coords ? Object.fromEntries(Object.entries(coords).map(([k, v]) => [k, Math.round(v * 4) / 4])) : undefined;
    const key = `${desc.id}${rounded ? '@' + Object.entries(rounded).map(([k, v]) => `${k}=${v}`).join(',') : ''}`;

    let cached = instanceCache.get(key);
    if (!cached) {
      cached = Promise.resolve().then(() => {
        let font = base;
        if (rounded) {
          try {
            font = base.getVariation(rounded);
          } catch (error) {
            console.warn(`[vector-pdf] variation failed for ${desc.id}`, error);
          }
        }

        const post = font.post ?? {};
        const instance: FontInstance = {
          key,
          label: sanitizeName(`${(base.postscriptName ?? desc.family).replace(/^\./, '')}${rounded?.wght ? `-W${Math.round(rounded.wght)}` : ''}`),
          font,
          unitsPerEm: font.unitsPerEm,
          ascent: font.ascent,
          descent: font.descent,
          capHeight: font.capHeight || font.ascent * 0.7,
          italicAngle: font.italicAngle ?? 0,
          used: new Map(),
          nextCid: 1,
          underlinePosition: post.underlinePosition ?? -font.unitsPerEm * 0.1,
          underlineThickness: post.underlineThickness ?? font.unitsPerEm * 0.05,
        };
        instanceCounter += 1;
        return instance;
      });
      instanceCache.set(key, cached);
    }

    return await cached;
  })();
}

function sanitizeName(name: string) {
  return name.replace(/[^A-Za-z0-9-]/g, '').slice(0, 60) || 'Font';
}

let invisible: FontInstance | undefined;

/** A glyph-less font used for invisible text over rasterized glyphs (emoji), so they stay copyable. */
export function invisibleInstance(): FontInstance {
  invisible ??= {
    key: 'invisible',
    label: 'VectorPDFInvisible',
    font: undefined,
    unitsPerEm: 1000,
    ascent: 800,
    descent: -200,
    capHeight: 700,
    italicAngle: 0,
    used: new Map(),
    nextCid: 1,
    invisible: true,
    invisibleWidths: new Map(),
    underlinePosition: -100,
    underlineThickness: 50,
  };
  return invisible;
}

/** Reset per-export glyph usage while keeping parsed fonts cached across exports. */
let generation = 0;

/** Changes whenever glyph usage is reset or fonts are released; display lists from older generations are stale. */
export function usageGeneration() {
  return generation;
}

export async function resetUsage() {
  generation++;
  for (const instance of await Promise.all(instanceCache.values())) {
    if (instance) {
      instance.used = new Map();
      instance.nextCid = 1;
    }
  }
  invisible = undefined;
}

export async function allInstances(): Promise<FontInstance[]> {
  const list = (await Promise.all(instanceCache.values())).filter((x): x is FontInstance => !!x && x.used.size > 0);
  if (invisible && invisible.used.size > 0) {
    list.push(invisible);
  }
  return list;
}

/** Register a source glyph for drawing and return its CID in the embedded font. */
export function useGlyph(instance: FontInstance, gid: number, text: string): number {
  const existing = instance.used.get(gid);
  if (existing) {
    if (!existing.text && text) {
      existing.text = text;
    }
    return existing.cid;
  }

  const cid = instance.nextCid++;
  instance.used.set(gid, { cid, text });
  return cid;
}

/** Parse the AAT 'trak' table (track 0) and return tracking in px for a size, or 0. */
export function trackingFor(font: FontkitFont, sizePx: number): number {
  const cache: Map<number, number> = (font.__trakCache ??= new Map());
  const hit = cache.get(sizePx);
  if (hit !== undefined) {
    return hit;
  }

  let value = 0;
  try {
    const entry = font.directory?.tables?.trak;
    const stream = font.stream;
    if (entry && stream?.buffer) {
      const buf: Uint8Array = stream.buffer;
      const dv = new DataView(buf.buffer, buf.byteOffset + entry.offset, entry.length);
      const horizOffset = dv.getUint16(6);
      if (horizOffset) {
        const nTracks = dv.getUint16(horizOffset);
        const nSizes = dv.getUint16(horizOffset + 2);
        const sizeTableOffset = dv.getUint32(horizOffset + 4);
        const sizes = Array.from({ length: nSizes }, (_, i) => dv.getInt32(sizeTableOffset + i * 4) / 65536);
        for (let t = 0; t < nTracks; t++) {
          const base = horizOffset + 8 + t * 8;
          const track = dv.getInt32(base) / 65536;
          if (track !== 0) {
            continue;
          }
          const valuesOffset = dv.getUint16(base + 6);
          const values = Array.from({ length: nSizes }, (_, i) => dv.getInt16(valuesOffset + i * 2));
          value = interpolateTrack(sizes, values, sizePx) * sizePx / font.unitsPerEm;
        }
      }
    }
  } catch {
    value = 0;
  }

  cache.set(sizePx, value);
  return value;
}

function interpolateTrack(sizes: number[], values: number[], size: number) {
  if (sizes.length === 0) return 0;
  if (size <= sizes[0]) return values[0];
  for (let i = 1; i < sizes.length; i++) {
    if (size <= sizes[i]) {
      const t = (size - sizes[i - 1]) / (sizes[i] - sizes[i - 1]);
      return values[i - 1] + t * (values[i] - values[i - 1]);
    }
  }
  return values[values.length - 1];
}

export function instanceCount() {
  return instanceCounter;
}

/** Drop cached font files, parsed faces and instances (they are reloaded on the next export). */
export function releaseFontCaches() {
  generation++;
  fileCache.clear();
  faceCache.clear();
  instanceCache.clear();
  invisible = undefined;
}
