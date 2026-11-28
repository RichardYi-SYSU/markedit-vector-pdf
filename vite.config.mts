import { defineConfig, mergeConfig } from 'vite';
import { defaultViteConfig } from 'markedit-vite';
import mainPackage from './package.json' with { type: 'json' };

export default defineConfig(mergeConfig(defaultViteConfig({ copyDistFile: false }), {
  define: {
    __PKG_VERSION__: JSON.stringify(mainPackage.version),
  },
  build: {
    target: 'safari17.4',
    lib: {
      entry: 'main.ts',
      formats: ['cjs'],
      fileName: () => `${mainPackage.name}.js`,
    },
    minify: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 20000,
    assetsInlineLimit: 100_000_000,
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
}));
