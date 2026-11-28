// Minimal mock of the MarkEdit API surface used by MarkEdit-preview (lite host) and this extension.
(() => {
  const h = window.__harness__;
  const call = (method, args = {}) => window.webkit.messageHandlers.native.postMessage({ method, args });
  const menuItems = [];

  const origLog = console.log, origErr = console.error, origWarn = console.warn;
  const fmt = (a) => a.map(x => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch { return String(x); } })() : String(x))).join(' ');
  console.log = (...a) => { origLog(...a); call('log', { message: fmt(a) }); };
  console.warn = (...a) => { origWarn(...a); call('log', { message: 'WARN ' + fmt(a) }); };
  console.error = (...a) => { origErr(...a); call('log', { message: 'ERROR ' + fmt(a) }); };
  window.addEventListener('error', e => call('log', { message: `UNCAUGHT ${e.message} @${e.filename}:${e.lineno}` }));
  window.addEventListener('unhandledrejection', e => call('log', { message: `UNHANDLED ${e.reason?.message ?? e.reason}\n${e.reason?.stack ?? ''}` }));

  window.MarkEdit = {
    userSettings: h.settings ?? {},
    editorAPI: {
      getText: () => h.markdown,
    },
    addMainMenuItem: (item) => { menuItems.push(...(Array.isArray(item) ? item : [item])); },
    getFileInfo: async (path) => {
      const info = await call('getFileInfo', { path: path ?? h.filePath });
      return info ?? undefined;
    },
    getFileObject: async (path) => (await call('getFileObject', { path: path ?? h.filePath })) ?? undefined,
    getFileContent: async (path) => (await call('getFileContent', { path: path ?? h.filePath })) ?? undefined,
    listFiles: async (path) => (await call('listFiles', { path })) ?? undefined,
    showSavePanel: async (options) => call('showSavePanel', options),
    showAlert: async (alert) => call('showAlert', alert),
    showTextBox: async () => undefined,
    onEditorReady: (cb) => setTimeout(cb, 0),
  };

  try { localStorage.removeItem('markeditVectorPdf.preferences'); } catch {}
  window.__harnessMenu__ = menuItems;
  window.__vpdfDebug = true;
  window.__harnessRun__ = async () => {
    const api = window.MarkEditPdfExport;
    if (!api) throw new Error('MarkEditPdfExport not installed');
    const t0 = performance.now();
    const result = await api.exportPdf({ keepLayout: true });
    return JSON.stringify({ ms: Math.round(performance.now() - t0), ...result });
  };
})();
