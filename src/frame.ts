/**
 * Hidden, sandboxed iframe used to lay the document out at the PDF content width.
 * Scripts are disabled (`sandbox="allow-same-origin"`), so inline handlers in the preview HTML never run.
 */
export type LayoutFrame = {
  iframe: HTMLIFrameElement;
  doc: Document;
  dispose: () => void;
};

// requestAnimationFrame is paused for occluded windows; fall back to a timer.
const nextFrame = (win: Window) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, 50);
  win.requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
});

const withTimeout = <T>(promise: Promise<T>, ms: number) => Promise.race([promise, new Promise<void>(resolve => setTimeout(resolve, ms))]);

export async function layoutFrame(html: string, widthPx: number): Promise<LayoutFrame> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-same-origin');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.style.cssText = [
    'position: fixed',
    'left: -100000px',
    'top: 0',
    `width: ${widthPx}px`,
    'height: 2000px',
    'border: 0',
    'margin: 0',
    'padding: 0',
    'visibility: hidden',
    'pointer-events: none',
    'zoom: 1',
  ].join(';');

  let timer: ReturnType<typeof setTimeout> | undefined;
  const loaded = new Promise<void>((resolve, reject) => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    timer = setTimeout(() => reject(new Error('Timed out laying out the document')), 60_000);
  });

  iframe.srcdoc = html;
  document.body.appendChild(iframe);
  try {
    await loaded;
  } catch (error) {
    iframe.remove();
    throw error;
  } finally {
    clearTimeout(timer);
  }

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    throw new Error('Cannot access the layout frame');
  }

  // Wait for web fonts (bundled KaTeX) and images.
  await withTimeout(doc.fonts.ready.then(() => undefined, () => undefined), 10_000);

  await withTimeout(Promise.all(Array.from(doc.images).map(img => img.complete ? Promise.resolve() : img.decode().catch(() => undefined))), 20_000);

  fitWideContent(doc);

  // Make the frame tall enough that nothing scrolls, so viewport coordinates equal document coordinates.
  for (let i = 0; i < 4; i++) {
    const height = Math.ceil(Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0)) + 8;
    if (Math.abs(parseFloat(iframe.style.height) - height) < 1) break;
    iframe.style.height = `${height}px`;
    await nextFrame(window);
  }

  win.scrollTo(0, 0);
  await withTimeout(doc.fonts.ready.then(() => undefined, () => undefined), 5_000);

  return {
    iframe,
    doc,
    dispose: () => iframe.remove(),
  };
}

/** Available content width of an element's parent. */
function availableWidth(el: Element) {
  const parent = el.parentElement;
  if (!parent) return Infinity;
  const cs = parent.ownerDocument.defaultView!.getComputedStyle(parent);
  return parent.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
}

/** Visually shrink an element (and the space it takes) by a factor, anchored at its top-left corner. */
function shrink(el: HTMLElement, factor: number) {
  const cs = el.ownerDocument.defaultView!.getComputedStyle(el);
  const height = el.getBoundingClientRect().height;
  el.style.transformOrigin = '0 0';
  el.style.transform = `scale(${factor})`;
  el.style.marginBottom = `${(parseFloat(cs.marginBottom) || 0) - height * (1 - factor)}px`;
}

/**
 * The preview scrolls wide tables and equations horizontally; on paper they are scaled down to the
 * page width instead (tables wrap their text first if scaling alone would make them too small).
 */
function fitWideContent(doc: Document) {
  for (const table of Array.from(doc.querySelectorAll<HTMLTableElement>('.markdown-body table'))) {
    const available = availableWidth(table);
    let width = table.getBoundingClientRect().width;
    if (width <= available + 0.5) continue;
    if (available / width < 0.65) {
      // Let cells wrap at word boundaries, then scale whatever is still too wide.
      table.style.setProperty('width', 'auto', 'important');
      table.style.setProperty('max-width', `${Math.round(width * 0.65)}px`, 'important');
      width = table.getBoundingClientRect().width;
      if (width <= available + 0.5) continue;
    }
    shrink(table, Math.max(0.3, available / width));
  }

  for (const display of Array.from(doc.querySelectorAll<HTMLElement>('.katex-display'))) {
    const inner = display.querySelector<HTMLElement>(':scope > .katex') ?? display;
    const html = inner.querySelector<HTMLElement>('.katex-html') ?? inner;
    const available = display.clientWidth;
    const width = Math.max(html.scrollWidth, ...Array.from(html.children).map(c => c.getBoundingClientRect().right - display.getBoundingClientRect().left));
    if (width <= available + 0.5 || available <= 0) continue;
    shrink(inner, Math.max(0.3, available / width));
  }
}
