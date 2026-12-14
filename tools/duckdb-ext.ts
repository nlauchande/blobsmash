import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * DuckDB-WASM keeps Parquet and JSON support in separate extensions that it would
 * normally fetch from extensions.duckdb.org at runtime. The page's CSP
 * (connect-src 'self') blocks that, by design. So the build fetches each
 * extension once, checks it against a pinned hash, and serves it from this
 * site under public/duckdb-ext/ (git-ignored, like public/pdfjs/).
 *
 * Bump DUCKDB and the hashes together with @duckdb/duckdb-wasm:
 * `select library_version from pragma_version()` gives the version.
 */
export const DUCKDB = 'v1.5.4';
const EXTENSIONS: Record<string, string> = {
  parquet: '4845705bbd69fc9ad52878d96a505c73cae4a6c509822079cc2413e5eb437f95',
  json: '993b19f7929cc305b2529c548f2842e8e7a5b112d1c88f31c84798b51901ca16',
};

export function duckdbExtensions(publicDir: string): Plugin {
  return {
    name: 'blobsmash:duckdb-extensions',
    async buildStart() {
      for (const [name, sha256] of Object.entries(EXTENSIONS)) {
        const path = join(publicDir, 'duckdb-ext', DUCKDB, 'wasm_eh', `${name}.duckdb_extension.wasm`);
        const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
        if (existsSync(path) && hash(readFileSync(path)) === sha256) continue;
        const url = `https://extensions.duckdb.org/${DUCKDB}/wasm_eh/${name}.duckdb_extension.wasm`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Couldn't fetch ${url}: ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (hash(bytes) !== sha256) throw new Error(`${url} doesn't match its pinned sha256`);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
      }
    },
  };
}
