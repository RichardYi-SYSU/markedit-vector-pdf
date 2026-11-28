# Vector PDF Export for MarkEdit

Export Markdown from [MarkEdit](https://github.com/MarkEdit-app/MarkEdit) to a **vector PDF that looks exactly like the preview**:

- **Selectable, searchable text.** Text is embedded as real fonts (subsets of your system fonts), not screenshots. Copy/paste works, including Chinese, Japanese and Korean.
- **TeX math** rendered by KaTeX, the same as in the preview. KaTeX fonts are bundled, so it works offline and needs no TeX installation.
- **Mermaid diagrams** rendered as vector graphics: flowcharts, sequence, class, state, ER, Gantt, pie and more.
- **Syntax-highlighted code** with the preview's colors. Long lines wrap instead of being clipped.
- **Images** embedded at full resolution: local, remote and data URIs; PNG, JPEG, GIF, WebP and SVG.
- GitHub alerts, task lists, tables, footnotes and emoji.
- Smart pagination that never cuts through a line of text, a formula, an image, a diagram or a table row, and keeps headings with the content that follows.
- PDF bookmarks from headings, clickable links (internal and external) and page numbers.

## Requirements

- MarkEdit 1.29.0 or later. The Print item needs 1.37.0 or later.
- [Markdown View Modes](https://github.com/MarkEdit-app/MarkEdit-preview) (MarkEdit-preview), the official preview extension. The PDF is rendered from its HTML so that it matches the preview, including your preview theme and settings.

## Installation

Install **Vector PDF Export** from the [MarkEdit Extension Registry](https://markedit-app.github.io/extensions/).

To install it manually, copy `markedit-vector-pdf.js` from the [latest release](../../releases) into `~/Library/Containers/app.cyan.markedit/Data/Documents/scripts/` and relaunch MarkEdit.

## Usage

Choose **Extensions › Vector PDF Export › Export as PDF…** (<kbd>⌥⌘E</kbd>). The export dialog shows a live preview of the actual PDF next to the page setup:

- **Paper**: A3, A4, A5, B5, Letter, Legal, Tabloid, or a custom size in millimeters.
- **Orientation**: portrait or landscape.
- **Margins**: Default, Narrow, Wide, Minimal, or custom values for each side.
- **Scale**: 50–150%.
- **Appearance**: light, dark, or match the app.
- **Include**: page numbers and bookmarks.
- **Custom CSS**: extra CSS for the exported document.

The preview updates as you change a setting. Click **Save…** to pick where to save the file, or **Print…** to open the system print panel. The dialog remembers your choices for the next export. **Restore Defaults** goes back to the defaults from settings.json.

## Default settings

To change the defaults that the dialog starts with, add an `extension.markeditVectorPdf` node to [settings.json](https://github.com/MarkEdit-app/MarkEdit/wiki/Customization#advanced-settings). Changes take effect after MarkEdit relaunches. The built-in defaults are:

```json
{
  "extension.markeditVectorPdf": {
    "pageSize": "A4",
    "landscape": false,
    "margins": { "top": 18, "right": 16, "bottom": 18, "left": 16 },
    "scale": 1,
    "pageNumbers": true,
    "colorScheme": "light",
    "outline": true,
    "extraCss": "",
    "showPrintItem": true
  }
}
```

- `pageSize`: `"A3"`, `"A4"`, `"A5"`, `"B5"`, `"Letter"`, `"Legal"`, `"Tabloid"`, or `[width, height]` in millimeters.
- `landscape`: Rotate the page.
- `margins`: Page margins in millimeters, either one number or an object with `top`, `right`, `bottom` and `left`.
- `scale`: Content scale (0.25–4). At `1`, 1 CSS pixel is 0.75 pt, the same as printing a web page at 100%; 16px body text becomes 12pt. Use `0.85` for denser pages.
- `pageNumbers`: Draw "n / N" at the bottom of each page.
- `colorScheme`: `"light"`, `"dark"`, or `"auto"` to follow the app's appearance.
- `outline`: Add PDF bookmarks generated from headings.
- `extraCss`: Extra CSS applied to the exported document, for example `".markdown-body { font-size: 15px; }"`.
- `showPrintItem`: Show the **Print as PDF…** menu item, which opens the same dialog with Print as the default button.

Mermaid themes follow MarkEdit-preview's `mermaid.lightTheme` / `mermaid.darkTheme` settings.

Remote images are downloaded and embedded. This relies on MarkEdit's `general.disableCorsRestrictions` setting, which is on by default. Images from hosts that don't respond within 15 seconds are skipped.

### Page breaks

Insert a manual page break with any of these:

```markdown
<div style="page-break-after: always"></div>

<!-- pagebreak -->

\newpage
```

## How it works

MarkEdit runs extensions inside a WebView without `window.print()`, so this extension builds the PDF itself:

1. It renders the document with MarkEdit-preview's `MarkEditGetHtml`, renders Mermaid diagrams, and resolves images.
2. It lays the HTML out in a hidden, script-disabled iframe at the width of the PDF page.
3. It measures the layout: text line fragments, glyph positions, boxes, borders, images and SVG geometry, including Mermaid's HTML labels.
4. It reads glyph outlines from the same macOS font files WebKit uses (SF Pro, SF Mono, PingFang, Menlo and others), including weights of variable fonts. It then writes compact embedded fonts with Unicode mappings so text stays selectable.
5. It paginates and writes the PDF with [pdf-lib](https://github.com/Hopding/pdf-lib).

## Development

```sh
npm install
npm run build          # dist/markedit-vector-pdf.js
npm run install-local  # copy into MarkEdit's scripts folder, then relaunch MarkEdit
```

`harness/` contains an offscreen WKWebView test harness that runs the real export with a mocked MarkEdit API:

```sh
swiftc -O -o build/harness harness/Harness.swift
swiftc -O -o build/render harness/render.swift
./build/harness --md test/sample.md --out build/sample.pdf --snapshot build/layout.png
./build/render build/sample.pdf build/page 2
```

Other extensions and scripts can call `window.MarkEditPdfExport.openDialog()` to open the dialog, or `window.MarkEditPdfExport.exportPdf()` to export directly with the remembered settings.

## License

MIT
