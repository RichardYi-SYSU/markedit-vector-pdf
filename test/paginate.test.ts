import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/paginate.ts';
import type { Atom, DisplayList, PaintOp } from '../src/paint/types.ts';

const H = 1000;

/** Build a display list where every block is one atom drawn by one op of the same extent. */
function doc(blocks: { top: number; bottom: number; keepWithNext?: boolean; kind?: 'text' | 'image' | 'path' }[], extra: Partial<DisplayList> = {}): DisplayList {
  const ops = blocks.map(b => ({ kind: b.kind ?? 'text', top: b.top, bottom: b.bottom }) as unknown as PaintOp);
  const atoms: Atom[] = blocks.filter(b => b.kind !== 'path').map(b => ({ top: b.top, bottom: b.bottom, keepWithNext: b.keepWithNext }));
  const height = Math.max(...blocks.map(b => b.bottom));
  return { ops, atoms, forcedBreaks: [], headings: [], anchors: new Map(), images: new Map(), width: 600, height, ...extra };
}

/** Text lines of `lineHeight` from `from` to `to`. */
function lines(from: number, to: number, lineHeight = 24) {
  const out = [];
  for (let y = from; y + lineHeight <= to; y += lineHeight) out.push({ top: y, bottom: y + lineHeight });
  return out;
}

const cuts = (list: DisplayList, top: number, bottom: number) => paginate(list, H).some(s => s.end > top + 0.5 && s.end < bottom - 0.5);

test('a figure that fits on a page is not split, even when it starts near the top', () => {
  // The registry review case: a diagram starting 15% down the page and 90% of a page tall.
  const list = doc([...lines(0, 150), { top: 150, bottom: 1050, kind: 'image' }, ...lines(1060, 1200)]);
  const slices = paginate(list, H);
  assert.equal(cuts(list, 150, 1050), false);
  assert.equal(slices[0].end, 150);
  assert.equal(slices[1].start, 150);
});

test('a figure that fills a whole page moves to the next page', () => {
  const list = doc([...lines(0, 48), { top: 50, bottom: 1049, kind: 'image' }]);
  assert.equal(cuts(list, 50, 1049), false);
});

test('a heading stays with the figure that follows it', () => {
  const list = doc([...lines(0, 300), { top: 300, bottom: 340, keepWithNext: true }, { top: 350, bottom: 1100, kind: 'image' }]);
  const slices = paginate(list, H);
  assert.equal(slices[0].end, 300);
});

test('content taller than a page is still split', () => {
  const list = doc([...lines(0, 100), { top: 100, bottom: 2500, kind: 'image' }]);
  const slices = paginate(list, H);
  assert.ok(slices.length >= 3);
  assert.ok(slices.every(s => s.end - s.start <= H + 0.01));
});

test('a figure is not pushed off a page that holds only the padding of its enclosing box', () => {
  // A blockquote box starting at the page top whose first child is a figure nearly a page tall.
  const list = doc([{ top: 0, bottom: 1200, kind: 'path' }, { top: 20, bottom: 1010, kind: 'image' }, ...lines(1020, 1180)]);
  const slices = paginate(list, H);
  assert.ok(slices[0].end - slices[0].start > 500, `first page holds only ${slices[0].end - slices[0].start}px`);
});

test('text lines are never cut and pages are filled', () => {
  const list = doc(lines(0, 5000, 23));
  const slices = paginate(list, H);
  for (const s of slices.slice(0, -1)) {
    assert.ok(s.end - s.start > H - 23, `page ${s.start}-${s.end} under-filled`);
  }
  assert.equal(list.atoms.some(a => slices.some(s => s.end > a.top + 0.5 && s.end < a.bottom - 0.5)), false);
});

test('forced page breaks are honored', () => {
  const list = doc(lines(0, 600), { forcedBreaks: [240] });
  assert.equal(paginate(list, H)[0].end, 240);
});
