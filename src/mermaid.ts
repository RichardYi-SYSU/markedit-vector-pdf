import mermaid from 'mermaid';

let initializedTheme: string | undefined;
let renderCounter = 0;

/**
 * Render `.mermaid` blocks (as emitted by MarkEdit-preview) to SVG, mirroring the preview:
 * diagrams are laid out in an unzoomed, hidden `.markdown-body` staging area of the main document.
 */
export async function renderMermaidBlocks(doc: Document, theme: string, widthPx: number): Promise<void> {
  const nodes = Array.from(doc.querySelectorAll<HTMLElement>('.mermaid'));
  if (nodes.length === 0) {
    return;
  }

  if (initializedTheme !== theme) {
    mermaid.initialize({ startOnLoad: false, theme: theme as never });
    initializedTheme = theme;
  }

  const staging = document.createElement('div');
  staging.className = 'markdown-body';
  staging.setAttribute('aria-hidden', 'true');
  staging.style.cssText = `position: fixed; left: 0; top: 0; width: ${widthPx}px; visibility: hidden; pointer-events: none; display: block; padding: 0; margin: 0; zoom: 1; z-index: -1;`;
  document.body.appendChild(staging);

  try {
    for (const node of nodes) {
      const code = (node.getAttribute('data-code') ?? node.textContent ?? '').trim();
      if (!code) {
        continue;
      }

      const container = document.createElement('div');
      container.style.width = `${widthPx}px`;
      staging.appendChild(container);
      const id = `vpdf-mermaid-${Date.now().toString(36)}-${renderCounter++}`;
      try {
        const t0 = performance.now();
        const { svg } = await mermaid.render(id, code, container);
        if ((window as unknown as { __vpdfDebug?: boolean }).__vpdfDebug) console.log(`[vector-pdf] mermaid ${Math.round(performance.now() - t0)}ms`);
        node.innerHTML = svg;
        node.setAttribute('data-processed', 'true');
      } catch (error) {
        console.warn('[vector-pdf] mermaid render failed', error);
        const pre = doc.createElement('pre');
        const codeEl = doc.createElement('code');
        codeEl.textContent = code;
        pre.appendChild(codeEl);
        node.replaceWith(pre);
      } finally {
        container.remove();
        // Mermaid may leave temporary nodes in the body on failure.
        document.getElementById(id)?.remove();
        document.getElementById(`d${id}`)?.remove();
      }
    }
  } finally {
    staging.remove();
  }
}
