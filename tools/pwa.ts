import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { transformWithOxc, type Plugin } from 'vite';

export interface Precache {
  /** Changes whenever any built file changes, so each deploy is a new worker. */
  version: string;
  /** Every file the site needs, relative to the worker's scope. */
  files: string[];
  /** Pages people choose to use: each with the files only it needs, kept once someone opens it. */
  optional: Record<string, string[]>;
}

/** The machine learning tools. Visitors who never open them download nothing for them. */
const OPTIONAL_PAGES = ['learn.html', 'odd.html'];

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
  path.split('/').some((part) => part.startsWith('.'));

/** Every built file a page leads to: what it names, what those name, and so on. */
function reachable(outDir: string, pages: string[], files: string[]): Set<string> {
  const assets = files.filter((file) => file.startsWith('assets/')).map((file) => [file, file.slice('assets/'.length)] as const);
  const found = new Set(pages);
  // A set can grow while it is walked; each new file is visited too.
  for (const file of found) {
    if (!/\.(html|m?js|css)$/i.test(file)) continue;
    const text = readFileSync(join(outDir, file), 'utf8');
    for (const [path, name] of assets) if (text.includes(name)) found.add(path);
  }
  return found;
}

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

  const optionalPages = OPTIONAL_PAGES.filter((page) => files.includes(page));
  const needed = reachable(outDir, files.filter((file) => file.endsWith('.html') && !optionalPages.includes(file)), files);
  const own = new Map(optionalPages.map((page) => [page, [...reachable(outDir, [page], files)].filter((file) => !needed.has(file)).sort()]));
  const left = new Set([...own.values()].flat());

  const hash = createHash('sha256').update(workerCode).update('\0');
  for (const file of files) {
    hash.update(file).update('\0').update(readFileSync(join(outDir, file))).update('\0');
  }
  // index.html is the page itself, so ask for it by its directory URL.
  const urls = files.filter((file) => !left.has(file)).map((file) => (file === 'index.html' ? './' : `./${file}`));
  const optional = Object.fromEntries([...own].map(([page, list]) => [`./${page}`, list.map((file) => `./${file}`)]));
  return { version: hash.digest('hex').slice(0, 16), files: urls, optional };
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
