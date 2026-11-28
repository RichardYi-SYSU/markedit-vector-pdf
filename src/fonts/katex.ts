/**
 * KaTeX fonts bundled as data URLs so math renders offline and the exact same bytes are used for
 * layout (via @font-face in the export frame) and for outlines (via fontkit).
 */
const modules = import.meta.glob('../../node_modules/katex/dist/fonts/*.woff2', {
  eager: true,
  query: '?inline',
  import: 'default',
}) as Record<string, string>;

export const katexFontData: Record<string, string> = Object.fromEntries(
  Object.entries(modules).map(([path, url]) => [path.split('/').pop()!.replace(/\.woff2$/, ''), url]),
);

/** @font-face rules matching katex.css, pointing at the bundled fonts. */
export function katexFontFaceCss(): string {
  return Object.entries(katexFontData).map(([name, url]) => {
    const [family, style] = name.split('-');
    const weight = style.includes('Bold') ? 'bold' : 'normal';
    const italic = style.includes('Italic') ? 'italic' : 'normal';
    return `@font-face{font-family:${family};src:url(${url}) format("woff2");font-weight:${weight};font-style:${italic};font-display:block}`;
  }).join('\n');
}
