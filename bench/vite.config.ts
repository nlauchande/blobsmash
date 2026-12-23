import { join } from 'node:path';
import { defineConfig } from 'vite';

/** Builds the benchmark page only. The site's own build (../vite.config.ts) never sees it. */
export default defineConfig({
  root: join(import.meta.dirname, 'web'),
  base: './',
  publicDir: false,
  worker: { format: 'es' },
  build: { target: 'es2022', outDir: join(import.meta.dirname, 'dist'), emptyOutDir: true },
});
