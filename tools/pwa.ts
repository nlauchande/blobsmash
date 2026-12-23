import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { transformWithOxc, type Plugin } from 'vite';

export interface Precache {
  /** Changes whenever any built file changes, so each deploy is a new worker. */
  version: string;
  /** Every file the site needs, relative to the worker's scope. */
  files: string[];
}

/**
 * The worker itself and dotfiles (such as pdfjs/.version) are never cached.
 * Nor are videos: the demo streams when someone presses play, so installing
 * the app doesn't download megabytes nobody asked for. The same goes for
 * WebAssembly query engines (DuckDB is ~35 MB): src/sw.ts keeps a copy the
 * first time a tool loads one, so it then works offline too.
 */
const skip = (path: string) =>
  path === 'sw.js' ||
  /\.(mp4|webm)$/i.test(path) ||
  /duckdb.*\.wasm$/i.test(path) ||
  // Ask your file: its runtime (10 MB) and any model weights, only for those who choose them.
  /wllama.*\.wasm$/i.test(path) ||
  path.startsWith('models/') ||
  path.split('/').some((part) => part.startsWith('.'));

/**
 * Lists every file in a finished build and hashes their contents together,
 * along with the worker's own code, so a change to either is a new version.
 */
export function precacheManifest(outDir: string, workerCode = ''): Precache {
  const files = (readdirSync(outDir, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
    .filter((entry) => entry.isFile())
    .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((path) => !skip(path))
    .sort();

  const hash = createHash('sha256').update(workerCode).update('\0');
  for (const file of files) {
    hash.update(file).update('\0').update(readFileSync(join(outDir, file))).update('\0');
  }
  // index.html is the page itself, so ask for it by its directory URL.
  const urls = files.map((file) => (file === 'index.html' ? './' : `./${file}`));
  return { version: hash.digest('hex').slice(0, 16), files: urls };
}

/**
 * Builds src/sw.ts into dist/sw.js once every other file is written, with the
 * list of files to keep for offline use baked in. Hand-written rather than
 * Workbox so the site stays free of runtime dependencies.
 */
export function serviceWorker(source: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'blobsmash:service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    async closeBundle() {
      const { code } = await transformWithOxc(readFileSync(source, 'utf8'), source, { lang: 'ts' });
      const manifest = precacheManifest(outDir, code);
      const script = `const PRECACHE = ${JSON.stringify(manifest)};\n${code}`;
      writeFileSync(join(outDir, 'sw.js'), script);
      this.info?.(`service worker caches ${manifest.files.length} files (version ${manifest.version})`);
    },
  };
}
