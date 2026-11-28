/**
 * Display list produced by measuring the laid-out DOM.
 *
 * All coordinates are CSS pixels in the export document's space (origin at the top-left of the
 * content column, y pointing down). The PDF writer maps them to points per page.
 */

export type RGBA = { r: number; g: number; b: number; a: number };

/** Affine matrix [a, b, c, d, e, f] mapping local coordinates to document pixels. */
export type Matrix = [number, number, number, number, number, number];

export type Rect = { x: number; y: number; w: number; h: number };

export type PathCommand =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: 'Z' };

export type StrokeStyle = {
  color: RGBA;
  width: number;
  dash?: number[];
  dashOffset?: number;
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
  miterLimit?: number;
};

type Base = {
  /** Vertical extent in document pixels, used for pagination and page assignment. */
  top: number;
  bottom: number;
  /** Axis-aligned clip rectangles (document pixels) that must all apply. */
  clips?: Rect[];
  /** PDF blend mode name (e.g. "Multiply") when not Normal. */
  blend?: string;
};

export type GradientStop = { offset: number; color: RGBA };

/** Gradient paint; coordinates are in the op's local space (before `transform`). */
export type Gradient =
  | { type: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: GradientStop[]; opacity?: number }
  | { type: 'radial'; cx: number; cy: number; r: number; fx: number; fy: number; stops: GradientStop[]; opacity?: number };

export type PathOp = Base & {
  kind: 'path';
  path: PathCommand[];
  transform?: Matrix;
  fill?: RGBA;
  /** Gradient fill (takes precedence over `fill`). */
  gradient?: Gradient;
  fillRule?: 'nonzero' | 'evenodd';
  stroke?: StrokeStyle;
  /** Gradient stroke paint (takes precedence over `stroke.color`). */
  strokeGradient?: Gradient;
};

export type GlyphPlacement = {
  /** Glyph id in the source face instance. */
  gid: number;
  /** Pen x position in local units (document px unless a transform is set). */
  x: number;
  /** Baseline y in local units. */
  y: number;
  /** Unicode text this glyph represents (for ToUnicode / copy-paste), possibly empty. */
  text: string;
};

export type TextOp = Base & {
  kind: 'text';
  fontKey: string;
  size: number;
  color: RGBA;
  glyphs: GlyphPlacement[];
  /** Local → document transform (SVG text); identity when absent. */
  transform?: Matrix;
  /** Synthetic oblique skew (tan of angle) and synthetic bold stroke width (px). */
  skew?: number;
  emboldenWidth?: number;
};

export type ImageOp = Base & {
  kind: 'image';
  imageKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity?: number;
  transform?: Matrix;
};

export type LinkOp = Base & {
  kind: 'link';
  rect: Rect;
  url?: string;
  /** Target element id for internal links. */
  targetId?: string;
};

export type PaintOp = PathOp | TextOp | ImageOp | LinkOp;

/** Vertical interval that must not be split across pages. */
export type Atom = { top: number; bottom: number; keepWithNext?: boolean };

export type Heading = { level: number; title: string; id?: string; top: number };

export type ImageResource = {
  bytes: Uint8Array;
  format: 'png' | 'jpeg';
};

export type DisplayList = {
  ops: PaintOp[];
  atoms: Atom[];
  forcedBreaks: number[];
  headings: Heading[];
  anchors: Map<string, number>;
  images: Map<string, ImageResource>;
  width: number;
  height: number;
  background?: RGBA;
};
