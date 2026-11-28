declare const __PKG_VERSION__: string;

declare module '*.woff2?inline' {
  const dataUrl: string;
  export default dataUrl;
}

declare module 'opentype.js';

interface Window {
  MarkEditGetHtml?: (styled: boolean) => Promise<string>;
  MarkEditRenderHtml?: (markdown: string, styled: boolean) => Promise<string>;
  MarkEditPdfExport?: unknown;
}
declare module 'fontkit';
