import type { DisplayList } from './paint/types';

export type PageSlice = { start: number; end: number };

/**
 * Split the single tall layout into page slices without cutting through text lines, images,
 * diagrams, display math or table rows, keeping headings with the content that follows.
 */
export function paginate(list: DisplayList, pageHeight: number): PageSlice[] {
  const H = pageHeight;
  const docBottom = Math.max(list.height, ...list.ops.map(op => op.bottom).filter(Number.isFinite), 0);

  // Unbreakable intervals; headings extend to the bottom of the next atom below them.
  const atoms = list.atoms
    .filter(a => a.bottom > a.top && Number.isFinite(a.top) && Number.isFinite(a.bottom))
    .sort((a, b) => a.top - b.top);

  const intervals: { top: number; bottom: number }[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    let bottom = a.bottom;
    if (a.keepWithNext) {
      const next = atoms.find(b => b.top >= a.bottom - 0.5 && !b.keepWithNext);
      if (next && next.top - a.bottom < H * 0.25) {
        bottom = Math.max(bottom, next.bottom);
      }
    }
    // Ignore intervals taller than a page; they must be split anyway.
    if (bottom - a.top < H) {
      intervals.push({ top: a.top, bottom });
    }
  }

  // Merge overlaps into disjoint unbreakable spans.
  intervals.sort((a, b) => a.top - b.top);
  const spans: { top: number; bottom: number }[] = [];
  for (const iv of intervals) {
    const last = spans[spans.length - 1];
    if (last && iv.top < last.bottom - 0.25) {
      last.bottom = Math.max(last.bottom, iv.bottom);
    } else {
      spans.push({ ...iv });
    }
  }

  const forced = [...new Set(list.forcedBreaks.map(v => Math.round(v * 100) / 100))].filter(v => v > 0.5).sort((a, b) => a - b);
  const opTops = list.ops.filter(op => op.kind !== 'link').map(op => op.top).filter(Number.isFinite).sort((a, b) => a - b);

  const slices: PageSlice[] = [];
  let start = 0;
  let guard = 0;
  const minFill = H * 0.2;

  while (start < docBottom - 0.5 && guard++ < 10000) {
    const limit = start + H;
    let end = limit;

    const forcedBreak = forced.find(f => f > start + 0.5 && f <= limit);
    if (forcedBreak !== undefined) {
      end = forcedBreak;
    } else if (limit < docBottom) {
      // If the limit falls inside an unbreakable span, break before the span.
      const span = spans.find(s => s.top < limit - 0.01 && s.bottom > limit + 0.01);
      // Content that fits on a page by itself moves to the next page whole, however empty that leaves
      // this one, as long as real content (not only the padding of an enclosing box) comes before it.
      const fitsOnPage = span !== undefined && span.bottom - span.top <= H - 0.5;
      const contentBefore = span !== undefined && atoms.some(a => a.top >= start - 0.5 && a.bottom <= span.top + 0.5);
      if (span && fitsOnPage && contentBefore && span.top > start + 0.5) {
        end = span.top;
      } else if (span && span.top > start + minFill) {
        end = span.top;
      } else if (span) {
        // A span taller than a page (merged keep-with-next chains) near the top has to be split anyway;
        // try the latest span boundary after minFill, otherwise cut at the limit.
        const candidates = spans.filter(s => s.bottom > start + minFill && s.bottom <= limit).map(s => s.bottom);
        end = candidates.length > 0 ? Math.max(...candidates) : limit;
      }
    } else {
      end = docBottom;
    }

    end = Math.min(end, docBottom);

    // Don't leave the top sliver of a box (blockquote bar, code background) at the page bottom:
    // move the cut up to the start of boxes that begin after the last content above the cut.
    if (forcedBreak === undefined && end < docBottom) {
      const contentAbove = Math.max(start, ...spans.filter(sp => sp.bottom <= end + 0.01).map(sp => sp.bottom));
      const opening = list.ops
        .filter(op => op.kind !== 'link' && op.bottom - op.top < H * 0.9 && op.top > contentAbove - 0.01 && op.top < end && op.bottom > end + 0.5)
        .map(op => op.top);
      if (opening.length > 0) {
        const candidate = Math.min(...opening);
        if (candidate > start + minFill) end = candidate;
      }
    }

    if (end <= start + 0.5) {
      end = Math.min(limit, docBottom);
    }

    slices.push({ start, end });

    // Next page starts at the first painted thing at or after the cut, unless something spans the cut.
    // Content (images, text) always continues on the next page; very tall path ops are usually
    // page-wide backgrounds and should not prevent skipping the gap between blocks.
    const spansCut = list.ops.some(op => op.kind !== 'link' && (op.kind !== 'path' || op.bottom - op.top < H * 0.9) && op.top < end - 0.5 && op.bottom > end + 0.5);
    if (spansCut || forcedBreak !== undefined) {
      const nextTop = opTops.find(t => t >= end - 0.01);
      start = spansCut ? end : (nextTop !== undefined ? Math.max(end, nextTop) : end);
    } else {
      const nextTop = opTops.find(t => t >= end - 0.01);
      if (nextTop === undefined) break;
      start = nextTop;
    }
  }

  return slices.length > 0 ? slices : [{ start: 0, end: Math.max(1, docBottom) }];
}
