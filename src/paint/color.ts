import type { RGBA } from './types';

let probe: CanvasRenderingContext2D | null = null;

/**
 * Parse a computed CSS color. WebKit normally serializes as rgb()/rgba(), but modern color spaces
 * (color(), oklch(), …) may appear; those are normalized through a canvas.
 */
export function parseColor(value: string | null | undefined): RGBA | undefined {
  if (!value) {
    return undefined;
  }

  const v = value.trim().toLowerCase();
  if (v === 'transparent' || v === 'none' || v === '') {
    return undefined;
  }

  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    return finish(+m[1], +m[2], +m[3], m[4] === undefined ? 1 : parseAlpha(m[4]));
  }

  const srgb = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (srgb) {
    return finish(+srgb[1] * 255, +srgb[2] * 255, +srgb[3] * 255, srgb[4] === undefined ? 1 : parseAlpha(srgb[4]));
  }

  const hex = /^#([0-9a-f]{3,8})$/.exec(v);
  if (hex) {
    return parseHex(hex[1]);
  }

  // Fallback: let canvas normalize named colors and other color spaces.
  probe ??= document.createElement('canvas').getContext('2d');
  if (!probe) {
    return undefined;
  }

  probe.fillStyle = '#000000';
  probe.fillStyle = value;
  const normalized = String(probe.fillStyle);
  if (normalized.startsWith('#')) {
    return parseHex(normalized.slice(1));
  }

  const n = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(normalized);
  return n ? finish(+n[1], +n[2], +n[3], n[4] === undefined ? 1 : parseAlpha(n[4])) : undefined;
}

function parseAlpha(s: string) {
  return s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s);
}

function parseHex(h: string): RGBA | undefined {
  const expand = h.length <= 4 ? h.split('').map(c => c + c).join('') : h;
  const r = parseInt(expand.slice(0, 2), 16);
  const g = parseInt(expand.slice(2, 4), 16);
  const b = parseInt(expand.slice(4, 6), 16);
  const a = expand.length >= 8 ? parseInt(expand.slice(6, 8), 16) / 255 : 1;
  return finish(r, g, b, a);
}

function finish(r: number, g: number, b: number, a: number): RGBA | undefined {
  if (!(a > 0.001)) {
    return undefined;
  }

  return { r: clamp(r / 255), g: clamp(g / 255), b: clamp(b / 255), a: Math.min(1, a) };
}

function clamp(x: number) {
  return Math.max(0, Math.min(1, x));
}

export function withAlpha(color: RGBA, alpha: number): RGBA | undefined {
  const a = color.a * alpha;
  return a > 0.001 ? { ...color, a } : undefined;
}

export function sameColor(a: RGBA, b: RGBA) {
  return Math.abs(a.r - b.r) < 1e-4 && Math.abs(a.g - b.g) < 1e-4 && Math.abs(a.b - b.b) < 1e-4 && Math.abs(a.a - b.a) < 1e-4;
}
