/**
 * DuckDB-WASM keeps Parquet and JSON support in separate extensions that it
 * would normally fetch from extensions.duckdb.org. The page's CSP
 * (connect-src 'self') blocks that, by design, so the extensions are
 * committed under public/duckdb-ext/<version>/wasm_eh/ and served from this
 * site. A test checks each file against the hash below.
 *
 * To upgrade @duckdb/duckdb-wasm: run `select library_version from
 * pragma_version()` to get the DuckDB version, download each
 * https://extensions.duckdb.org/<version>/wasm_eh/<name>.duckdb_extension.wasm
 * into the new folder, and update the version and hashes here.
 */
export const DUCKDB_VERSION = 'v1.5.4';

export const EXTENSIONS = {
  parquet: '4845705bbd69fc9ad52878d96a505c73cae4a6c509822079cc2413e5eb437f95',
  json: '993b19f7929cc305b2529c548f2842e8e7a5b112d1c88f31c84798b51901ca16',
} as const;

export type Extension = keyof typeof EXTENSIONS;
