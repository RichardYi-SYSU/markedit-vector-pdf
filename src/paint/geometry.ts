import type { Matrix, PathCommand } from './types';

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m: Matrix, n: Matrix): Matrix {
  // Returns m × n (apply n first, then m).
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function translate(tx: number, ty: number): Matrix {
  return [1, 0, 0, 1, tx, ty];
}

export function scale(sx: number, sy = sx): Matrix {
  return [sx, 0, 0, sy, 0, 0];
}

export function rotate(radians: number): Matrix {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [c, s, -s, c, 0, 0];
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function isIdentity(m: Matrix | undefined) {
  return !m || (Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && Math.abs(m[3] - 1) < 1e-9 && Math.abs(m[4]) < 1e-9 && Math.abs(m[5]) < 1e-9);
}

export function fromDOMMatrix(m: DOMMatrix | SVGMatrix): Matrix {
  return [m.a, m.b, m.c, m.d, m.e, m.f];
}

/** Vertical extent of a path after transformation (control points give a safe bound). */
export function pathBounds(path: PathCommand[], m?: Matrix) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => {
    const [px, py] = m ? apply(m, x, y) : [x, y];
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  };

  for (const c of path) {
    if (c.op === 'M' || c.op === 'L') {
      add(c.x, c.y);
    } else if (c.op === 'C') {
      add(c.x1, c.y1); add(c.x2, c.y2); add(c.x, c.y);
    }
  }

  return { minX, minY, maxX, maxY };
}

export function rectPath(x: number, y: number, w: number, h: number): PathCommand[] {
  return [
    { op: 'M', x, y },
    { op: 'L', x: x + w, y },
    { op: 'L', x: x + w, y: y + h },
    { op: 'L', x, y: y + h },
    { op: 'Z' },
  ];
}

const KAPPA = 0.5522847498307936;

/** Rounded rectangle with per-corner elliptical radii [tl, tr, br, bl], each [rx, ry]. */
export function roundedRectPath(x: number, y: number, w: number, h: number, radii: [number, number][]): PathCommand[] {
  const [tl, tr, br, bl] = clampRadii(w, h, radii);
  if (tl[0] + tl[1] + tr[0] + tr[1] + br[0] + br[1] + bl[0] + bl[1] < 0.01) {
    return rectPath(x, y, w, h);
  }

  const p: PathCommand[] = [];
  p.push({ op: 'M', x: x + tl[0], y });
  p.push({ op: 'L', x: x + w - tr[0], y });
  if (tr[0] > 0 || tr[1] > 0) {
    p.push({ op: 'C', x1: x + w - tr[0] + tr[0] * KAPPA, y1: y, x2: x + w, y2: y + tr[1] - tr[1] * KAPPA, x: x + w, y: y + tr[1] });
  }
  p.push({ op: 'L', x: x + w, y: y + h - br[1] });
  if (br[0] > 0 || br[1] > 0) {
    p.push({ op: 'C', x1: x + w, y1: y + h - br[1] + br[1] * KAPPA, x2: x + w - br[0] + br[0] * KAPPA, y2: y + h, x: x + w - br[0], y: y + h });
  }
  p.push({ op: 'L', x: x + bl[0], y: y + h });
  if (bl[0] > 0 || bl[1] > 0) {
    p.push({ op: 'C', x1: x + bl[0] - bl[0] * KAPPA, y1: y + h, x2: x, y2: y + h - bl[1] + bl[1] * KAPPA, x, y: y + h - bl[1] });
  }
  p.push({ op: 'L', x, y: y + tl[1] });
  if (tl[0] > 0 || tl[1] > 0) {
    p.push({ op: 'C', x1: x, y1: y + tl[1] - tl[1] * KAPPA, x2: x + tl[0] - tl[0] * KAPPA, y2: y, x: x + tl[0], y });
  }
  p.push({ op: 'Z' });
  return p;
}

function clampRadii(w: number, h: number, radii: [number, number][]) {
  // CSS: scale all radii down uniformly if adjacent radii overlap.
  const [tl, tr, br, bl] = radii;
  let f = 1;
  const check = (sum: number, len: number) => { if (sum > len && sum > 0) f = Math.min(f, len / sum); };
  check(tl[0] + tr[0], w);
  check(bl[0] + br[0], w);
  check(tl[1] + bl[1], h);
  check(tr[1] + br[1], h);
  return radii.map(([rx, ry]) => [Math.max(0, rx * f), Math.max(0, ry * f)] as [number, number]);
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
  const kx = rx * KAPPA, ky = ry * KAPPA;
  return [
    { op: 'M', x: cx + rx, y: cy },
    { op: 'C', x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
    { op: 'C', x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
    { op: 'C', x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
    { op: 'C', x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
    { op: 'Z' },
  ];
}

/**
 * Parse SVG path data into absolute M/L/C/Z commands (quadratics and arcs converted to cubics).
 */
export function parsePathData(d: string): PathCommand[] {
  const out: PathCommand[] = [];
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) {
    return out;
  }

  let i = 0;
  let cmd = '';
  let x = 0, y = 0, sx = 0, sy = 0;
  let lastCx = 0, lastCy = 0; // last cubic control point (for S)
  let lastQx = 0, lastQy = 0; // last quadratic control point (for T)
  let prev = '';

  const isCmd = (t: string) => /^[a-zA-Z]$/.test(t);
  const num = () => {
    const t = tokens[i++];
    return t === undefined ? NaN : parseFloat(t);
  };
  const flag = () => {
    // Arc flags may be packed without separators ("a1 1 0 00 1 1"); handle single digits.
    const t = tokens[i];
    if (t !== undefined && /^[01]{2,}/.test(t)) {
      tokens[i] = t.slice(1);
      return t[0] === '1' ? 1 : 0;
    }
    return num() ? 1 : 0;
  };

  const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    out.push({ op: 'C', x1, y1, x2, y2, x: ex, y: ey });
    lastCx = x2; lastCy = y2;
    x = ex; y = ey;
  };

  const quad = (qx: number, qy: number, ex: number, ey: number) => {
    cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
    lastQx = qx; lastQy = qy;
  };

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      break;
    }

    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;

    if (C === 'Z') {
      out.push({ op: 'Z' });
      x = sx; y = sy;
      prev = 'Z';
      // Z takes no arguments; continue to next command.
      if (i < tokens.length && !isCmd(tokens[i])) {
        // Malformed; skip number.
        i++;
      }
      continue;
    }

    const before = i;
    switch (C) {
      case 'M': {
        const nx = num() + ox, ny = num() + oy;
        if (Number.isNaN(nx) || Number.isNaN(ny)) break;
        out.push({ op: 'M', x: nx, y: ny });
        x = sx = nx; y = sy = ny;
        // Subsequent pairs are implicit lineTo.
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': {
        const nx = num() + ox, ny = num() + oy;
        if (Number.isNaN(nx) || Number.isNaN(ny)) break;
        out.push({ op: 'L', x: nx, y: ny });
        x = nx; y = ny;
        break;
      }
      case 'H': {
        const nx = num() + ox;
        if (Number.isNaN(nx)) break;
        out.push({ op: 'L', x: nx, y });
        x = nx;
        break;
      }
      case 'V': {
        const ny = num() + oy;
        if (Number.isNaN(ny)) break;
        out.push({ op: 'L', x, y: ny });
        y = ny;
        break;
      }
      case 'C': {
        const x1 = num() + ox, y1 = num() + oy, x2 = num() + ox, y2 = num() + oy, ex = num() + ox, ey = num() + oy;
        if ([x1, y1, x2, y2, ex, ey].some(Number.isNaN)) break;
        cubic(x1, y1, x2, y2, ex, ey);
        break;
      }
      case 'S': {
        const reflect = prev === 'C' || prev === 'S';
        const x1 = reflect ? 2 * x - lastCx : x, y1 = reflect ? 2 * y - lastCy : y;
        const x2 = num() + ox, y2 = num() + oy, ex = num() + ox, ey = num() + oy;
        if ([x2, y2, ex, ey].some(Number.isNaN)) break;
        cubic(x1, y1, x2, y2, ex, ey);
        break;
      }
      case 'Q': {
        const qx = num() + ox, qy = num() + oy, ex = num() + ox, ey = num() + oy;
        if ([qx, qy, ex, ey].some(Number.isNaN)) break;
        quad(qx, qy, ex, ey);
        break;
      }
      case 'T': {
        const reflect = prev === 'Q' || prev === 'T';
        const qx = reflect ? 2 * x - lastQx : x, qy = reflect ? 2 * y - lastQy : y;
        const ex = num() + ox, ey = num() + oy;
        if ([ex, ey].some(Number.isNaN)) break;
        quad(qx, qy, ex, ey);
        break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num();
        const large = flag(), sweep = flag();
        const ex = num() + ox, ey = num() + oy;
        if ([rx, ry, rot, ex, ey].some(Number.isNaN)) break;
        arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey).forEach(c => cubic(c[0], c[1], c[2], c[3], c[4], c[5]));
        x = ex; y = ey;
        break;
      }
      default:
        i++;
    }

    if (i === before) {
      // Avoid infinite loops on malformed data.
      i++;
    }

    prev = C;
  }

  return out;
}

/** Convert an SVG elliptical arc to cubic Bézier segments. */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, angle: number, large: number, sweep: number, x2: number, y2: number): number[][] {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
    return [[x1, y1, x2, y2, x2, y2]];
  }

  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  rx = Math.abs(rx); ry = Math.abs(ry);

  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }

  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let coef = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) coef = -coef;
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
    return sign * Math.acos(Math.max(-1, Math.min(1, dot)));
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dtheta = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dtheta > 0) dtheta -= 2 * Math.PI;
  if (sweep && dtheta < 0) dtheta += 2 * Math.PI;

  const segments = Math.max(1, Math.ceil(Math.abs(dtheta) / (Math.PI / 2)));
  const delta = dtheta / segments;
  const t = (4 / 3) * Math.tan(delta / 4);
  const result: number[][] = [];

  let th = theta1;
  for (let s = 0; s < segments; s++) {
    const c1 = Math.cos(th), s1 = Math.sin(th);
    const c2 = Math.cos(th + delta), s2 = Math.sin(th + delta);
    const p = (ex: number, ey: number) => [cx + rx * ex * cos - ry * ey * sin, cy + rx * ex * sin + ry * ey * cos];
    const [ax, ay] = p(c1 - t * s1, s1 + t * c1);
    const [bx, by] = p(c2 + t * s2, s2 - t * c2);
    const [ex, ey] = p(c2, s2);
    result.push([ax, ay, bx, by, ex, ey]);
    th += delta;
  }

  return result;
}

/** Endpoint vertices with incoming/outgoing directions, for SVG markers. */
export function pathVertices(path: PathCommand[]) {
  type V = { x: number; y: number; inAngle?: number; outAngle?: number };
  const verts: V[] = [];
  let cx = 0, cy = 0, startX = 0, startY = 0;
  let startIndex = 0;

  const angle = (x0: number, y0: number, x1: number, y1: number) => Math.atan2(y1 - y0, x1 - x0);

  for (const c of path) {
    if (c.op === 'M') {
      verts.push({ x: c.x, y: c.y });
      startIndex = verts.length - 1;
      cx = startX = c.x; cy = startY = c.y;
    } else if (c.op === 'L') {
      const a = angle(cx, cy, c.x, c.y);
      const last = verts[verts.length - 1];
      if (last) last.outAngle ??= a;
      verts.push({ x: c.x, y: c.y, inAngle: a });
      cx = c.x; cy = c.y;
    } else if (c.op === 'C') {
      const ox = (c.x1 !== cx || c.y1 !== cy) ? c.x1 : (c.x2 !== cx || c.y2 !== cy) ? c.x2 : c.x;
      const oy = (c.x1 !== cx || c.y1 !== cy) ? c.y1 : (c.x2 !== cx || c.y2 !== cy) ? c.y2 : c.y;
      const ix = (c.x2 !== c.x || c.y2 !== c.y) ? c.x2 : (c.x1 !== c.x || c.y1 !== c.y) ? c.x1 : cx;
      const iy = (c.x2 !== c.x || c.y2 !== c.y) ? c.y2 : (c.x1 !== c.x || c.y1 !== c.y) ? c.y1 : cy;
      const last = verts[verts.length - 1];
      if (last) last.outAngle ??= angle(cx, cy, ox, oy);
      verts.push({ x: c.x, y: c.y, inAngle: angle(ix, iy, c.x, c.y) });
      cx = c.x; cy = c.y;
    } else if (c.op === 'Z') {
      const a = angle(cx, cy, startX, startY);
      const last = verts[verts.length - 1];
      if (last) last.outAngle ??= a;
      const first = verts[startIndex];
      if (first) first.inAngle ??= a;
      cx = startX; cy = startY;
    }
  }

  return verts;
}
