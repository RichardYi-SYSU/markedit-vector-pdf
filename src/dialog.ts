import { MarkEdit } from 'markedit-api';
import { MissingPreviewError } from './html';
import { deliverPdf, isExporting, renderPdf, RenderCache, showExportError, withExportLock, type RenderedPdf } from './export';
import { loadEffectiveSettings, loadSettings, marginPresets, pageSizePoints, pageSizes, saveStoredSettings, validateSettings, type Settings } from './settings';
import { localized } from './strings';

type Target = 'save' | 'print';

let current: { focus: () => void } | undefined;

/** The export dialog: page setup on the right, a live preview of the actual PDF on the left. */
export async function openExportDialog(target: Target = 'save') {
  if (current) {
    current.focus();
    return;
  }
  if (isExporting()) return;

  const dialog = new ExportDialog(await loadEffectiveSettings(), target);
  current = dialog;
  dialog.onClose = () => { current = undefined; };
  dialog.show();
}

const paperNames: Record<string, string> = { a3: 'A3', a4: 'A4', a5: 'A5', b5: 'B5', letter: 'Letter', legal: 'Legal', tabloid: 'Tabloid' };

const t = localized;

class ExportDialog {
  onClose?: () => void;

  private settings: Settings;
  private readonly target: Target;
  private readonly cache = new RenderCache();
  private host!: HTMLElement;
  private root!: ShadowRoot;
  private els: Record<string, HTMLElement> = {};

  private version = 0;
  private renderedVersion = -1;
  private rendered?: RenderedPdf;
  private rendering?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private previewUrl?: string;
  private closed = false;
  private delivering = false;
  /** The user picked "Custom" margins; keep the fields visible even if the values match a preset. */
  private customMargins = false;
  private resizeObserver?: ResizeObserver;
  private readonly previousFocus = document.activeElement as HTMLElement | null;

  constructor(settings: Settings, target: Target) {
    this.settings = settings;
    this.target = target;
  }

  show() {
    this.host = document.createElement('div');
    this.host.setAttribute('data-vpdf-dialog', '');
    this.host.style.cssText = 'position: fixed; inset: 0; z-index: 2147483646;';
    this.root = this.host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${styles}</style>${this.markup()}`;
    document.body.appendChild(this.host);

    this.root.querySelectorAll<HTMLElement>('[id]').forEach(el => { this.els[el.id] = el; });
    this.bind();
    this.syncControls();
    this.update(0);
    this.focus();
  }

  focus() {
    (this.els[this.target === 'print' && this.els.print ? 'print' : 'save'] as HTMLButtonElement | undefined)?.focus();
  }

  private markup() {
    const paperOptions = Object.keys(pageSizes).map(k => `<option value="${k}">${paperNames[k] ?? k}</option>`).join('');
    const marginOptions = (['default', 'narrow', 'wide', 'minimal'] as const)
      .map(k => `<option value="${k}">${t(`margin${k[0].toUpperCase()}${k.slice(1)}` as 'marginDefault')}</option>`).join('');
    const printButton = typeof MarkEdit.showPrintPanel === 'function' ? `<button id="print" type="button">${t('print')}</button>` : '';
    const mm = '<span class="unit">mm</span>';
    return `
<div class="backdrop" id="backdrop">
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="title">
    <div class="preview">
      <div class="frames" id="frames"></div>
      <div class="status" id="status" hidden><span class="spinner"></span><span>${t('updating')}</span></div>
      <div class="error" id="error" hidden></div>
    </div>
    <form class="sidebar" id="form" autocomplete="off">
      <h2 id="title">${t('dialogTitle')}</h2>
      <div class="info" id="info">&nbsp;</div>
      <div class="grid">
        <label for="paper">${t('paper')}</label>
        <select id="paper">${paperOptions}<option value="custom">${t('custom')}</option></select>

        <div class="sub" id="customPaper">
          <input id="paperWidth" type="number" min="50" max="2000" step="1" aria-label="${t('width')}">
          <span class="times">×</span>
          <input id="paperHeight" type="number" min="50" max="2000" step="1" aria-label="${t('height')}">${mm}
        </div>

        <span class="label">${t('orientation')}</span>
        <div class="segmented" role="radiogroup">
          <button type="button" id="portrait" role="radio">${t('portrait')}</button>
          <button type="button" id="landscape" role="radio">${t('landscape')}</button>
        </div>

        <label for="marginPreset">${t('margins')}</label>
        <select id="marginPreset">${marginOptions}<option value="custom">${t('custom')}</option></select>

        <div class="sub margins" id="customMargins">
          ${(['top', 'bottom', 'left', 'right'] as const).map(side => `
          <label><span>${t(side)}</span><input id="margin-${side}" type="number" min="0" max="100" step="1">${mm}</label>`).join('')}
        </div>

        <label for="scale">${t('scale')}</label>
        <div class="range">
          <input id="scale" type="range" min="50" max="150" step="5">
          <span id="scaleValue" class="value"></span>
        </div>

        <label for="colorScheme">${t('appearance')}</label>
        <select id="colorScheme">
          <option value="light">${t('light')}</option>
          <option value="dark">${t('dark')}</option>
          <option value="auto">${t('auto')}</option>
        </select>

        <span class="label">${t('options')}</span>
        <div class="checks">
          <label><input id="pageNumbers" type="checkbox"> ${t('pageNumbers')}</label>
          <label><input id="outline" type="checkbox"> ${t('bookmarks')}</label>
        </div>
      </div>

      <details id="cssDetails">
        <summary>${t('customCss')}</summary>
        <textarea id="extraCss" spellcheck="false" placeholder=".markdown-body { font-size: 15px; }"></textarea>
      </details>

      <div class="footer">
        <button type="button" class="link" id="reset">${t('reset')}</button>
        <div class="buttons">
          <button type="button" id="cancel">${t('cancel')}</button>
          ${printButton}
          <button type="submit" id="save">${t('save')}</button>
        </div>
      </div>
    </form>
  </div>
</div>`;
  }

  private input(id: string) {
    return this.els[id] as HTMLInputElement;
  }

  private bind() {
    const change = (delay = 250) => this.update(delay);

    this.els.paper.addEventListener('change', () => {
      const value = (this.els.paper as HTMLSelectElement).value;
      if (value === 'custom') {
        const [w, h] = currentPaper(this.settings);
        this.settings.pageSize = [w, h];
      } else {
        this.settings.pageSize = paperNames[value] ?? value;
      }
      this.syncControls();
      change(0);
    });
    for (const id of ['paperWidth', 'paperHeight']) {
      this.els[id].addEventListener('input', () => {
        const w = Number(this.input('paperWidth').value);
        const h = Number(this.input('paperHeight').value);
        if (w >= 50 && w <= 2000 && h >= 50 && h <= 2000) {
          this.settings.pageSize = [w, h];
          change(600);
        }
      });
    }

    for (const id of ['portrait', 'landscape']) {
      this.els[id].addEventListener('click', () => {
        this.settings.landscape = id === 'landscape';
        this.syncControls();
        change(0);
      });
    }

    this.els.marginPreset.addEventListener('change', () => {
      const value = (this.els.marginPreset as HTMLSelectElement).value as keyof typeof marginPresets | 'custom';
      this.customMargins = value === 'custom';
      if (value !== 'custom') this.settings.margins = { ...marginPresets[value] };
      this.syncControls();
      change(0);
    });
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      this.els[`margin-${side}`].addEventListener('input', event => {
        const v = Number((event.target as HTMLInputElement).value);
        if (Number.isFinite(v) && v >= 0 && v <= 100) {
          this.settings.margins = { ...this.settings.margins, [side]: v };
          change(600);
        }
      });
    }

    this.els.scale.addEventListener('input', () => {
      this.settings.scale = Number(this.input('scale').value) / 100;
      this.els.scaleValue.textContent = `${Math.round(this.settings.scale * 100)}%`;
      change(400);
    });

    this.els.colorScheme.addEventListener('change', () => {
      this.settings.colorScheme = (this.els.colorScheme as HTMLSelectElement).value as Settings['colorScheme'];
      change(0);
    });
    this.els.pageNumbers.addEventListener('change', () => {
      this.settings.pageNumbers = this.input('pageNumbers').checked;
      change(0);
    });
    this.els.outline.addEventListener('change', () => {
      this.settings.outline = this.input('outline').checked;
      change(0);
    });
    this.els.extraCss.addEventListener('input', () => {
      this.settings.extraCss = (this.els.extraCss as HTMLTextAreaElement).value;
      change(800);
    });

    this.els.reset.addEventListener('click', () => {
      this.settings = loadSettings();
      this.customMargins = false;
      this.syncControls();
      change(0);
    });

    this.els.cancel.addEventListener('click', () => this.close());
    this.els.print?.addEventListener('click', () => void this.deliver('print'));
    this.els.form.addEventListener('submit', event => {
      event.preventDefault();
      void this.deliver(this.target === 'print' && this.els.print ? 'print' : 'save');
    });

    this.root.addEventListener('keydown', event => {
      const e = event as KeyboardEvent;
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!this.delivering) this.close();
      }
    });
    this.resizeObserver = new ResizeObserver(() => this.fitPreview());
    this.resizeObserver.observe(this.els.frames);
    // Keep keystrokes from reaching the editor underneath.
    this.host.addEventListener('keydown', event => event.stopPropagation());
  }

  /** Reflect `this.settings` in the controls. */
  private syncControls() {
    const s = this.settings;
    const paper = Array.isArray(s.pageSize) ? 'custom' : String(s.pageSize).toLowerCase();
    (this.els.paper as HTMLSelectElement).value = paper;
    this.els.customPaper.hidden = paper !== 'custom';
    if (paper === 'custom') {
      const [w, h] = currentPaper(s);
      this.input('paperWidth').value = String(round(w));
      this.input('paperHeight').value = String(round(h));
    }

    this.els.portrait.setAttribute('aria-checked', String(!s.landscape));
    this.els.landscape.setAttribute('aria-checked', String(s.landscape));

    const preset = this.customMargins ? undefined : (Object.keys(marginPresets) as (keyof typeof marginPresets)[])
      .find(k => sameMargins(marginPresets[k], s.margins));
    (this.els.marginPreset as HTMLSelectElement).value = preset ?? 'custom';
    this.els.customMargins.hidden = preset !== undefined;
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      this.input(`margin-${side}`).value = String(round(s.margins[side]));
    }

    const scale = Math.min(150, Math.max(50, Math.round(s.scale * 100)));
    this.input('scale').value = String(scale);
    this.els.scaleValue.textContent = `${Math.round(s.scale * 100)}%`;
    (this.els.colorScheme as HTMLSelectElement).value = s.colorScheme;
    this.input('pageNumbers').checked = s.pageNumbers;
    this.input('outline').checked = s.outline;
    (this.els.extraCss as HTMLTextAreaElement).value = s.extraCss;
    if (s.extraCss) (this.els.cssDetails as HTMLDetailsElement).open = true;
  }

  /** Schedule a preview render after `delay` ms; changes during a render queue one more. */
  private update(delay: number) {
    this.version++;
    this.host.dataset.state = 'pending';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.renderLoop(), delay);
  }

  private async renderLoop() {
    if (this.rendering) return this.rendering;
    this.rendering = (async () => {
      while (!this.closed && this.renderedVersion !== this.version) {
        const version = this.version;
        const settings = validateSettings(structuredClone(this.settings), loadSettings());
        this.els.status.hidden = false;
        try {
          const rendered = await withExportLock(() => renderPdf(settings, this.cache));
          if (!rendered) {
            // Another export is running; try again shortly.
            await new Promise(resolve => setTimeout(resolve, 300));
            continue;
          }
          if (this.closed) return;
          this.rendered = rendered;
          this.renderedVersion = version;
          this.els.error.hidden = true;
          this.showPreview(rendered);
        } catch (error) {
          if (this.closed) return;
          this.renderedVersion = version;
          this.rendered = undefined;
          if (error instanceof MissingPreviewError) {
            this.close();
            await showExportError(error);
            return;
          }
          console.error('[vector-pdf] preview failed', error);
          this.els.error.hidden = false;
          this.els.error.textContent = `${t('previewFailed')}: ${String((error as Error)?.message ?? error)}`;
          this.els.info.textContent = ' ';
        }
      }
    })();
    try {
      await this.rendering;
    } finally {
      this.rendering = undefined;
      if (!this.closed) {
        this.els.status.hidden = true;
        if (this.renderedVersion === this.version) this.host.dataset.state = 'idle';
      }
    }
  }

  private showPreview(rendered: RenderedPdf) {
    const size = formatBytes(rendered.bytes.length);
    this.els.info.textContent = rendered.pages === 1
      ? t('onePage').replace('{size}', size)
      : t('pages').replace('{n}', String(rendered.pages)).replace('{size}', size);

    const url = URL.createObjectURL(new Blob([rendered.bytes as BlobPart], { type: 'application/pdf' }));
    const frames = this.els.frames;
    const old = Array.from(frames.children) as HTMLIFrameElement[];
    const oldUrl = this.previewUrl;
    this.previewUrl = url;

    // Load the new PDF behind the old one and swap when ready, so the preview doesn't flash.
    const iframe = document.createElement('iframe');
    iframe.title = t('dialogTitle');
    iframe.className = 'loading';
    const swap = () => {
      iframe.className = '';
      old.forEach(f => f.remove());
      if (oldUrl) URL.revokeObjectURL(oldUrl);
    };
    iframe.addEventListener('load', swap, { once: true });
    setTimeout(() => { if (iframe.isConnected && iframe.className) swap(); }, 3000);
    iframe.src = url;
    frames.appendChild(iframe);
    this.fitPreview();
  }

  /**
   * WebKit's PDF viewer fits the page width to the frame, so size the frame to show one whole page at a time;
   * margins and page breaks are then easy to judge.
   */
  private fitPreview() {
    const frames = this.els.frames;
    const page = pageSizePoints(this.settings);
    const box = frames.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    // The viewer adds a small gutter around each page.
    const width = Math.min(box.width, Math.max(240, (box.height - 24) * (page.width / page.height) + 24));
    frames.style.setProperty('--fit-width', `${Math.floor(width)}px`);
  }

  /** Make sure the preview reflects the latest settings, then hand the PDF to the save or print panel. */
  private async deliver(target: Target) {
    if (this.delivering) return;
    this.delivering = true;
    this.setButtonsEnabled(false);
    try {
      clearTimeout(this.timer);
      while (this.renderedVersion !== this.version || this.rendering) {
        await this.renderLoop();
      }
      if (!this.rendered || this.closed) return;
      const settings = validateSettings(structuredClone(this.settings), loadSettings());
      const done = await deliverPdf(this.rendered, target);
      if (done) {
        await saveStoredSettings(settings);
        this.close();
      }
    } catch (error) {
      await showExportError(error);
    } finally {
      this.delivering = false;
      if (!this.closed) {
        this.setButtonsEnabled(true);
        this.focus();
      }
    }
  }

  private setButtonsEnabled(enabled: boolean) {
    for (const id of ['save', 'print', 'cancel', 'reset']) {
      const button = this.els[id] as HTMLButtonElement | undefined;
      if (button) button.disabled = !enabled;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.resizeObserver?.disconnect();
    this.host.remove();
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.cache.clear();
    this.onClose?.();
    try {
      if (this.previousFocus?.isConnected) this.previousFocus.focus(); else MarkEdit.editorView?.focus();
    } catch {
      // Ignore focus errors.
    }
  }
}

function currentPaper(settings: Settings): [number, number] {
  if (Array.isArray(settings.pageSize)) return settings.pageSize;
  return pageSizes[String(settings.pageSize).toLowerCase()] ?? pageSizes.a4;
}

function sameMargins(a: Settings['margins'], b: Settings['margins']) {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

function round(v: number) {
  return Math.round(v * 10) / 10;
}

function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const styles = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.backdrop {
  --bg: #f5f5f7; --fg: #1d1d1f; --muted: #6e6e73; --line: rgba(0,0,0,0.1);
  --control: #fff; --control-line: rgba(0,0,0,0.15); --preview: #d8d8dc; --accent: #0a84ff;
  --seg: rgba(0,0,0,0.06); --seg-on: #fff;
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,0.28); font: 13px/1.35 -apple-system, BlinkMacSystemFont, sans-serif; color: var(--fg);
  -webkit-font-smoothing: antialiased;
  animation: fade 0.12s ease-out;
}
@media (prefers-color-scheme: dark) {
  .backdrop {
    --bg: #2a2a2c; --fg: #f5f5f7; --muted: #98989d; --line: rgba(255,255,255,0.1);
    --control: #3a3a3c; --control-line: rgba(255,255,255,0.12); --preview: #1c1c1e;
    --seg: rgba(255,255,255,0.08); --seg-on: #636366;
    background: rgba(0,0,0,0.45);
  }
}
@keyframes fade { from { opacity: 0; } }
.dialog {
  width: min(1080px, calc(100vw - 40px)); height: min(820px, calc(100vh - 40px));
  display: grid; grid-template-columns: minmax(0, 1fr) 300px;
  background: var(--bg); border-radius: 12px; overflow: hidden;
  box-shadow: 0 0 0 0.5px rgba(0,0,0,0.25), 0 20px 60px rgba(0,0,0,0.35);
}
.preview { position: relative; background: var(--preview); min-width: 0; }
.frames { position: absolute; inset: 0; display: flex; justify-content: center; }
.frames iframe { position: absolute; top: 0; height: 100%; border: 0; width: var(--fit-width, 100%); max-width: 100%; }
.frames iframe.loading { visibility: hidden; }
.status {
  position: absolute; top: 10px; right: 10px; display: flex; gap: 6px; align-items: center;
  padding: 4px 10px; border-radius: 999px; background: rgba(0,0,0,0.65); color: #fff; font-size: 12px;
  pointer-events: none;
}
.spinner {
  width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,0.35);
  border-top-color: #fff; animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.error {
  position: absolute; left: 16px; right: 16px; bottom: 16px; padding: 10px 12px; border-radius: 8px;
  background: #ffe5e5; color: #a1131c; white-space: pre-wrap; user-select: text;
}
.sidebar {
  display: flex; flex-direction: column; min-height: 0; overflow: auto;
  padding: 18px 18px 16px; border-left: 0.5px solid var(--line);
}
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.info { margin: 2px 0 14px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.grid { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 10px 10px; align-items: center; }
.grid > label, .grid > .label { color: var(--muted); text-align: right; }
.sub { grid-column: 2; display: flex; align-items: center; gap: 6px; margin-top: -4px; }
.margins { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
.margins label { display: flex; align-items: center; gap: 4px; color: var(--muted); }
.margins label span:first-child { width: 2.2em; }
.unit, .times { color: var(--muted); font-size: 12px; }
select, input[type=number], textarea {
  font: inherit; color: var(--fg); background: var(--control); border: 0.5px solid var(--control-line);
  border-radius: 6px; outline: none;
}
select { width: 100%; height: 24px; padding: 0 6px; }
input[type=number] { width: 100%; min-width: 0; height: 22px; padding: 0 6px; text-align: right; font-variant-numeric: tabular-nums; }
select:focus-visible, input:focus-visible, textarea:focus-visible, button:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 45%, transparent);
}
.segmented { display: grid; grid-template-columns: 1fr 1fr; padding: 2px; border-radius: 7px; background: var(--seg); }
.segmented button {
  font: inherit; color: var(--fg); border: 0; background: transparent; height: 20px; border-radius: 5px; cursor: default;
}
.segmented button[aria-checked=true] { background: var(--seg-on); box-shadow: 0 0.5px 2px rgba(0,0,0,0.2); }
.range { display: flex; align-items: center; gap: 8px; }
.range input { flex: 1; min-width: 0; accent-color: var(--accent); }
.value { width: 3em; text-align: right; font-variant-numeric: tabular-nums; }
.checks { display: flex; flex-direction: column; gap: 6px; }
.checks label { display: flex; align-items: center; gap: 6px; }
.checks input {
  appearance: none; -webkit-appearance: none; margin: 0; flex: none; width: 14px; height: 14px; border-radius: 4px;
  background: var(--control); border: 0.5px solid var(--control-line); box-shadow: 0 0.5px 1px rgba(0,0,0,0.12);
  display: grid; place-content: center;
}
.checks input:checked { background: var(--accent); border-color: transparent; }
.checks input:checked::after {
  content: ''; width: 7px; height: 4px; margin-top: -2px; border: solid #fff; border-width: 0 0 1.75px 1.75px; transform: rotate(-45deg);
}
details { margin-top: 16px; }
summary { color: var(--muted); cursor: default; }
textarea {
  display: block; width: 100%; height: 110px; margin-top: 8px; padding: 6px 8px; resize: vertical;
  font: 12px/1.4 ui-monospace, Menlo, monospace;
}
.footer { margin-top: auto; padding-top: 18px; display: flex; flex-direction: column; gap: 10px; }
.buttons { display: flex; justify-content: flex-end; gap: 8px; }
.buttons button {
  font: inherit; min-width: 72px; height: 24px; padding: 0 12px; border-radius: 6px; cursor: default;
  color: var(--fg); background: var(--control); border: 0.5px solid var(--control-line);
  box-shadow: 0 0.5px 1px rgba(0,0,0,0.12);
}
.buttons button[type=submit] { background: var(--accent); color: #fff; border-color: transparent; }
.buttons button:disabled { opacity: 0.5; }
button.link {
  align-self: flex-start; font: inherit; font-size: 12px; color: var(--accent); background: none; border: 0; padding: 0; cursor: default;
}
button.link:disabled { opacity: 0.5; }
`;
