import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';

const apiTarget = process.env.API_URL || 'http://127.0.0.1:3000';

/**
 * Inlines src/preferences/bootstrap.ts as a classic blocking script at the top of <head>, so the
 * saved theme and reading preferences are applied before the first paint (no flash).
 */
function inlinePreferencesBootstrap(): Plugin {
  const entry = fileURLToPath(new URL('./src/preferences/bootstrap.ts', import.meta.url));
  return {
    name: 'inline-preferences-bootstrap',
    async transformIndexHtml() {
      const result = await build({ entryPoints: [entry], bundle: true, write: false, format: 'iife', minify: true });
      return [{ tag: 'script', children: result.outputFiles[0]?.text ?? '', injectTo: 'head' }];
    },
  };
}

/** `--mode native` builds the Android app's bundle into dist-native/ (packaged by apps/mobile). */
function nativeBuildOptions(mode: string) {
  return mode === 'native' ? { outDir: 'dist-native' } : {};
}

/**
 * Android app: the page is drawn behind the system bars (see platform/native/native.css). Capacitor's
 * SystemBars plugin only lets it, and hands it the safe-area insets, when the served HTML declares
 * `viewport-fit=cover`: it checks as soon as the page is visible, before any script could add it.
 */
function nativeViewportFitCover(mode: string): Plugin {
  return {
    name: 'native-viewport-fit-cover',
    transformIndexHtml(html) {
      if (mode !== 'native') return html;
      const viewportMeta = /(<meta name="viewport" content=")([^"]*)(")/;
      if (!viewportMeta.test(html)) throw new Error('index.html has no viewport meta tag to mark viewport-fit=cover');
      return html.replace(viewportMeta, (_tag, start, content, end) => `${start}${content}, viewport-fit=cover${end}`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [inlinePreferencesBootstrap(), nativeViewportFitCover(mode), react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT || 5173),
    proxy: {
      '/api': apiTarget,
      '/admin/api': apiTarget,
    },
  },
  worker: { format: 'es' as const },
  build: { target: 'es2022', sourcemap: false, ...nativeBuildOptions(mode) },
}));
