import { MarkEdit } from 'markedit-api';

export type ColorScheme = 'light' | 'dark' | 'auto';

export type Settings = {
  /** Paper size name or [width, height] in millimeters. */
  pageSize: string | [number, number];
  landscape: boolean;
  /** Margins in millimeters. */
  margins: { top: number; right: number; bottom: number; left: number };
  /** Content scale: 1 maps 1 CSS px to 0.75 pt (like printing from a browser at 100%). */
  scale: number;
  pageNumbers: boolean;
  colorScheme: ColorScheme;
  outline: boolean;
  /** Extra CSS applied to the export document. */
  extraCss: string;
  /** Also offer a Print… menu item (MarkEdit 1.37+). */
  showPrintItem: boolean;
};

export const pageSizes: Record<string, [number, number]> = {
  a3: [297, 420],
  a4: [210, 297],
  a5: [148, 210],
  b5: [176, 250],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
  tabloid: [279.4, 431.8],
};

const defaults: Settings = {
  pageSize: 'A4',
  landscape: false,
  margins: { top: 18, right: 16, bottom: 18, left: 16 },
  scale: 1,
  pageNumbers: true,
  colorScheme: 'light',
  outline: true,
  extraCss: '',
  showPrintItem: true,
};

export const settingsKey = 'extension.markeditVectorPdf';

export const marginPresets = {
  default: { top: 18, right: 16, bottom: 18, left: 16 },
  narrow: { top: 10, right: 10, bottom: 10, left: 10 },
  wide: { top: 25, right: 25, bottom: 25, left: 25 },
  minimal: { top: 6, right: 6, bottom: 6, left: 6 },
};

/** Validate a settings object, falling back to `base` for anything missing or invalid. */
export function validateSettings(value: unknown, base: Settings): Settings {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Settings, unknown>>;
  const validMargin = (v: unknown, fallback: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : fallback;
  const marginObject = (typeof raw.margins === 'object' && raw.margins !== null ? raw.margins : {}) as Partial<Settings['margins']>;
  const uniform = typeof raw.margins === 'number' ? raw.margins : undefined;
  const marginsValue = {
    top: validMargin(uniform ?? marginObject.top, base.margins.top),
    right: validMargin(uniform ?? marginObject.right, base.margins.right),
    bottom: validMargin(uniform ?? marginObject.bottom, base.margins.bottom),
    left: validMargin(uniform ?? marginObject.left, base.margins.left),
  };
  const validSize = (v: unknown): v is Settings['pageSize'] => (typeof v === 'string' && pageSizes[v.toLowerCase()] !== undefined)
    || (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 50 && n <= 2000));
  const bool = (v: unknown, fallback: boolean) => typeof v === 'boolean' ? v : fallback;

  return {
    pageSize: validSize(raw.pageSize) ? raw.pageSize : base.pageSize,
    landscape: bool(raw.landscape, base.landscape),
    margins: marginsValue,
    scale: typeof raw.scale === 'number' && raw.scale >= 0.25 && raw.scale <= 4 ? raw.scale : base.scale,
    pageNumbers: bool(raw.pageNumbers, base.pageNumbers),
    colorScheme: raw.colorScheme === 'light' || raw.colorScheme === 'dark' || raw.colorScheme === 'auto' ? raw.colorScheme : base.colorScheme,
    outline: bool(raw.outline, base.outline),
    extraCss: typeof raw.extraCss === 'string' ? raw.extraCss : base.extraCss,
    showPrintItem: bool(raw.showPrintItem, base.showPrintItem),
  };
}

/** Defaults from settings.json (`extension.markeditVectorPdf`). */
export function loadSettings(): Settings {
  return validateSettings(MarkEdit.userSettings?.[settingsKey], defaults);
}

// Choices made in the export dialog are remembered and override settings.json.
const storageKey = 'markeditVectorPdf.preferences';
type StoredSettings = Omit<Settings, 'showPrintItem'>;

function preferencesPath(): string | undefined {
  try {
    const library = MarkEdit.getDirectoryPath?.('library');
    return library ? `${library.replace(/\/$/, '')}/Application Support/markedit-vector-pdf.json` : undefined;
  } catch {
    return undefined;
  }
}

async function readStored(): Promise<unknown> {
  const path = preferencesPath();
  if (path && typeof MarkEdit.getFileContent === 'function') {
    try {
      const text = await MarkEdit.getFileContent(path);
      if (text) return JSON.parse(text);
    } catch {
      // Fall through to localStorage.
    }
  }
  try {
    const text = localStorage.getItem(storageKey);
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

/** settings.json values overridden by the choices last used in the export dialog. */
export async function loadEffectiveSettings(): Promise<Settings> {
  const base = loadSettings();
  const stored = await readStored();
  return { ...validateSettings(stored, base), showPrintItem: base.showPrintItem };
}

export async function saveStoredSettings(settings: Settings | undefined) {
  const { showPrintItem: _, ...rest } = settings ?? ({} as Settings);
  const text = settings ? JSON.stringify(rest as StoredSettings, null, 2) : '';
  try {
    if (settings) localStorage.setItem(storageKey, text); else localStorage.removeItem(storageKey);
  } catch {
    // Storage unavailable.
  }
  const path = preferencesPath();
  if (!path) return;
  try {
    if (settings) {
      await MarkEdit.createFile?.({ path, string: text, overwrites: true });
    } else {
      await MarkEdit.deleteFile?.(path);
    }
  } catch {
    // Not fatal: localStorage still has the choices.
  }
}

/** Page size in points. */
export function pageSizePoints(settings: Settings): { width: number; height: number } {
  const mm = Array.isArray(settings.pageSize)
    ? settings.pageSize
    : pageSizes[String(settings.pageSize).toLowerCase()] ?? pageSizes.a4;
  const toPt = (v: number) => (v * 72) / 25.4;
  const [w, h] = settings.landscape ? [mm[1], mm[0]] : [mm[0], mm[1]];
  return { width: toPt(w), height: toPt(h) };
}

export function mmToPt(v: number) {
  return (v * 72) / 25.4;
}

/** Mermaid themes configured for MarkEdit-preview, so diagrams match the preview. */
export function previewMermaidThemes(): { light: string; dark: string } {
  const preview = (MarkEdit.userSettings?.['extension.markeditPreview'] ?? {}) as { mermaid?: { lightTheme?: string; darkTheme?: string } };
  return {
    light: preview.mermaid?.lightTheme ?? 'default',
    dark: preview.mermaid?.darkTheme ?? 'dark',
  };
}
