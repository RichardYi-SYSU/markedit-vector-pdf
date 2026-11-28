import { MarkEdit } from 'markedit-api';
import type { MenuItem } from 'markedit-api';
import { exportPdf, lastLayoutFrame, type ExportOptions } from './src/export';
import { openExportDialog } from './src/dialog';
import { loadSettings } from './src/settings';
import { localized } from './src/strings';

declare global {
  interface Window {
    __markeditVectorPdfInitialized__?: boolean;
    __harnessShowLayout__?: () => { width: number; height: number } | null;
  }
}

if (!window.__markeditVectorPdfInitialized__) {
  window.__markeditVectorPdfInitialized__ = true;

  const settings = loadSettings();
  const children: MenuItem[] = [
    {
      title: localized('exportItem'),
      icon: 'doc.richtext',
      key: 'e',
      modifiers: ['Command', 'Option'],
      action: () => void openExportDialog('save'),
    },
  ];

  if (settings.showPrintItem && typeof MarkEdit.showPrintPanel === 'function') {
    children.push({
      title: localized('printItem'),
      icon: 'printer',
      action: () => void openExportDialog('print'),
    });
  }

  MarkEdit.addMainMenuItem({
    title: localized('menuTitle'),
    icon: 'doc.richtext',
    children,
  });

  // Allow other extensions or scripts to export programmatically.
  window.MarkEditPdfExport = {
    version: __PKG_VERSION__,
    exportPdf: (options?: ExportOptions) => exportPdf(options),
    openDialog: (target?: 'save' | 'print') => openExportDialog(target),
  };

  // Test hook for the WebKit harness (harness/), never installed inside MarkEdit.
  if ((window as unknown as { __harness__?: unknown }).__harness__) window.__harnessShowLayout__ = () => {
    const frame = lastLayoutFrame();
    if (!frame) return null;
    const { iframe } = frame;
    iframe.style.left = '0px';
    iframe.style.visibility = 'visible';
    iframe.style.zIndex = '2147483647';
    iframe.style.background = '#fff';
    return { width: iframe.offsetWidth, height: iframe.offsetHeight };
  };
}
