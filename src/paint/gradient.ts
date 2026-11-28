import type { Gradient, GradientStop, RGBA } from './types';
import { parseColor } from './color';

export type CssLinearGradient = { angle: number; stops: { color: RGBA; position?: number; px?: number }[] };

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** Parse the first `linear-gradient(...)` in a computed `background-image` value. */
export function parseLinearGradient(value: string | undefined | null): CssLinearGradient | undefined {
  if (!value || value === 'none') return undefined;
  const layers = splitTopLevel(value);
  const layer = layers.find(l => /^(-webkit-)?linear-gradient\(/.test(l));
  if (!layer) return undefined;
  const inner = layer.slice(layer.indexOf('(') + 1, layer.lastIndexOf(')'));
  const args = splitTopLevel(inner);
  if (args.length < 2) return undefined;

  let angle = 180; // "to bottom"
  const first = args[0].trim();
  let stopArgs = args;
  const deg = /^(-?[\d.]+)(deg|rad|turn|grad)$/.exec(first);
  if (deg) {
    const v = parseFloat(deg[1]);
    angle = deg[2] === 'rad' ? (v * 180) / Math.PI : deg[2] === 'turn' ? v * 360 : deg[2] === 'grad' ? v * 0.9 : v;
    stopArgs = args.slice(1);
  } else if (first.startsWith('to ')) {
    const dir = first.slice(3).trim();
    const map: Record<string, number> = {
      'top': 0, 'right': 90, 'bottom': 180, 'left': 270,
      'top right': 45, 'right top': 45, 'bottom right': 135, 'right bottom': 135,
      'bottom left': 225, 'left bottom': 225, 'top left': 315, 'left top': 315,
    };
    angle = map[dir] ?? 180;
    stopArgs = args.slice(1);
  }

  const stops: CssLinearGradient['stops'] = [];
  for (const arg of stopArgs) {
    // "<color> [<pos>] [<pos>]"
    const m = /^(.*?\))\s*(.*)$/.exec(arg) ?? /^(\S+)\s*(.*)$/.exec(arg);
    if (!m) continue;
    const color = parseColor(m[1]);
    if (!color) {
      const transparent = /transparent/.test(m[1]);
      if (!transparent) continue;
    }
    const pos = m[2].trim().split(/\s+/).filter(Boolean)[0];
    const entry: CssLinearGradient['stops'][number] = { color: color ?? { r: 0, g: 0, b: 0, a: 0 } };
    if (pos?.endsWith('%')) entry.position = parseFloat(pos) / 100;
    else if (pos?.endsWith('px')) entry.px = parseFloat(pos);
    stops.push(entry);
  }

  return stops.length >= 2 ? { angle, stops } : undefined;
}

/** Resolve a CSS linear gradient against a box (document pixels). */
export function gradientForBox(g: CssLinearGradient, r: { left: number; top: number; width: number; height: number }, opacity: number): Gradient {
  const rad = (g.angle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const length = Math.abs(r.width * Math.sin(rad)) + Math.abs(r.height * Math.cos(rad));
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const stops = normalizeStops(g.stops.map(s => ({ color: s.color, position: s.position ?? (s.px !== undefined && length > 0 ? s.px / length : undefined) })));
  return {
    type: 'linear',
    x1: cx - (dx * length) / 2,
    y1: cy - (dy * length) / 2,
    x2: cx + (dx * length) / 2,
    y2: cy + (dy * length) / 2,
    stops,
    opacity,
  };
}

/** Fill in missing stop positions as CSS does (evenly between known positions, clamped monotonic). */
export function normalizeStops(input: { color: RGBA; position?: number }[]): GradientStop[] {
  const n = input.length;
  const pos = input.map(s => s.position);
  if (pos[0] === undefined) pos[0] = 0;
  if (pos[n - 1] === undefined) pos[n - 1] = 1;
  let max = 0;
  for (let i = 0; i < n; i++) {
    if (pos[i] !== undefined) {
      pos[i] = Math.max(max, pos[i]!);
      max = pos[i]!;
    }
  }
  let i = 0;
  while (i < n) {
    if (pos[i] === undefined) {
      let j = i;
      while (pos[j] === undefined) j++;
      const a = pos[i - 1]!, b = pos[j]!;
      for (let k = i; k < j; k++) pos[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
      i = j;
    } else {
      i++;
    }
  }
  return input.map((s, k) => ({ offset: Math.max(0, Math.min(1, pos[k]!)), color: s.color }));
}

/**
 * Resolve an SVG <linearGradient>/<radialGradient> (following href inheritance) for a shape with
 * the given local bounding box.
 */
export function svgGradient(
  el: Element,
  style: (e: Element) => CSSStyleDeclaration,
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  opacity: number,
): Gradient | undefined {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur && chain.length < 8 && !chain.includes(cur)) {
    chain.push(cur);
    const href: string | null = cur.getAttribute('href') ?? cur.getAttribute('xlink:href');
    cur = href?.startsWith('#') ? el.ownerDocument.getElementById(href.slice(1)) : null;
  }

  const attr = (name: string) => {
    for (const e of chain) {
      const v = e.getAttribute(name);
      if (v !== null) return v;
    }
    return null;
  };

  const stopsOwner = chain.find(e => e.querySelector('stop'));
  if (!stopsOwner) return undefined;
  const stops = normalizeStops(Array.from(stopsOwner.querySelectorAll('stop')).map(stop => {
    const cs = style(stop);
    const color = parseColor(cs.getPropertyValue('stop-color')) ?? { r: 0, g: 0, b: 0, a: 1 };
    const stopOpacity = parseFloat(cs.getPropertyValue('stop-opacity') || '1');
    const raw = stop.getAttribute('offset') ?? '0';
    const offset = raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw);
    return { color: { ...color, a: color.a * (Number.isFinite(stopOpacity) ? stopOpacity : 1) }, position: Number.isFinite(offset) ? offset : undefined };
  }));
  if (stops.length === 0) return undefined;

  const userSpace = attr('gradientUnits') === 'userSpaceOnUse';
  const w = bbox.maxX - bbox.minX || 1;
  const h = bbox.maxY - bbox.minY || 1;
  const coord = (name: string, fallback: string, axis: 'x' | 'y' | 'r') => {
    const raw = (attr(name) ?? fallback).trim();
    const pct = raw.endsWith('%');
    const v = parseFloat(raw);
    if (!Number.isFinite(v)) return 0;
    if (userSpace) {
      if (!pct) return v;
      const ref = axis === 'x' ? w : axis === 'y' ? h : Math.hypot(w, h) / Math.SQRT2;
      return (v / 100) * ref;
    }
    const f = pct ? v / 100 : v;
    return axis === 'x' ? bbox.minX + f * w : axis === 'y' ? bbox.minY + f * h : f * Math.min(w, h);
  };

  const alpha = stops.reduce((sum, s) => sum + s.color.a, 0) / stops.length;
  const isRadial = chain[0].localName.toLowerCase() === 'radialgradient';
  if (isRadial) {
    const cx = coord('cx', '50%', 'x');
    const cy = coord('cy', '50%', 'y');
    return { type: 'radial', cx, cy, r: coord('r', '50%', 'r'), fx: attr('fx') !== null ? coord('fx', '50%', 'x') : cx, fy: attr('fy') !== null ? coord('fy', '50%', 'y') : cy, stops, opacity: opacity * alpha };
  }

  return {
    type: 'linear',
    x1: coord('x1', '0%', 'x'),
    y1: coord('y1', '0%', 'y'),
    x2: coord('x2', '100%', 'x'),
    y2: coord('y2', '0%', 'y'),
    stops,
    opacity: opacity * alpha,
  };
}
