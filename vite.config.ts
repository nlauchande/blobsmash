import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { help } from './tools/help';
import { serviceWorker } from './tools/pwa';

/**
 * The privacy promise, enforced by the browser: the built page may only talk
 * to its own origin, so file contents have nowhere else to go. Applied at
 * build time only, because the dev server needs inline scripts for HMR.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'blobsmash:csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

/**
 * pdf.js loads fonts, character maps and image decoders at runtime. Copy them
 * from the npm package into public/ so they are served from this site rather
 * than a CDN. The folder is generated (and git-ignored), keyed on the pdf.js
 * version so an upgrade refreshes it.
 */
function pdfjsAssets(): Plugin {
  return {
    name: 'blobsmash:pdfjs-assets',
    buildStart() {
      const require = createRequire(import.meta.url);
      const manifest = require.resolve('pdfjs-dist/package.json');
      const { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
      const source = dirname(manifest);
      const target = join(import.meta.dirname, 'public', 'pdfjs');
      const marker = join(target, '.version');
      if (existsSync(marker) && readFileSync(marker, 'utf8') === version) return;

      rmSync(target, { recursive: true, force: true });
      for (const dir of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
        cpSync(join(source, dir), join(target, dir), {
          recursive: true,
          // QuickJS runs scripts embedded in PDFs; previews never do that.
          filter: (path) => !/quickjs/i.test(path),
        });
      }
      writeFileSync(marker, version);
    },
  };
}

export default defineConfig({
  // Relative asset paths, so the build works under /blobsmash/ on GitHub
  // Pages, at a custom domain root, or opened from any static host.
  base: './',
  plugins: [contentSecurityPolicy(), pdfjsAssets(), help(), serviceWorker(join(import.meta.dirname, 'src', 'sw.ts'))],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Each tool is its own page; they share style.css, the formats and the service worker.
    rollupOptions: {
      input: {
        main: join(import.meta.dirname, 'index.html'),
        combine: join(import.meta.dirname, 'combine.html'),
        filter: join(import.meta.dirname, 'filter.html'),
        match: join(import.meta.dirname, 'match.html'),
        learn: join(import.meta.dirname, 'learn.html'),
        odd: join(import.meta.dirname, 'odd.html'),
      },
    },
  },
  // No test block: `npm test` leaves out tests/acceptance/ with --exclude (package.json),
  // because a draft change's tests are expected to fail. `python scripts/gate.py test` runs
  // the acceptance tests of approved changes with this config, so it must not exclude them.
});
