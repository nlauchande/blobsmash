/**
 * The local query engine: DuckDB compiled to WebAssembly, running in its own
 * Web Worker. Nothing here is loaded until someone opens a file, so the rest
 * of blobsmash never pays for it. Files are read in place from disk through
 * the browser's File API; nothing is uploaded.
 */
import type { AsyncDuckDB, AsyncDuckDBConnection } from '@duckdb/duckdb-wasm';
import type { ExcelToCsvResponse } from './excel-worker';
import { familyOf, quoteIdent, type Column } from './query';

export type SourceKind = 'csv' | 'parquet' | 'excel' | 'json';

export interface Opened {
  kind: SourceKind;
  columns: Column[];
  total: number;
  /** For Excel: which sheet was read. */
  note?: string;
}

export interface Rows {
  header: string[];
  rows: string[][];
}

export function sourceKind(name: string): SourceKind | undefined {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return 'csv';
  if (ext === 'parquet' || ext === 'pq') return 'parquet';
  if (ext === 'xlsx' || ext === 'xlsm') return 'excel';
  if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') return 'json';
  return undefined;
}

let booting: Promise<AsyncDuckDB> | undefined;

/** Loads DuckDB once, on first use (about 7 MB over the wire, then cached). */
function boot(): Promise<AsyncDuckDB> {
  booting ??= (async () => {
    const [duckdb, { default: wasm }, { default: workerUrl }] = await Promise.all([
      import('@duckdb/duckdb-wasm'),
      import('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'),
      import('@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'),
    ]);
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(workerUrl));
    await db.instantiate(wasm);
    // Never reach out for extensions: everything needed is built in, and the
    // page's CSP would block the request anyway.
    await db.open({ query: { castBigIntToDouble: true } });
    const conn = await db.connect();
    // Parquet support is an extension; it is served from this site
    // (tools/duckdb-ext.ts), never from extensions.duckdb.org.
    const repo = new URL('./duckdb-ext', document.baseURI).href;
    await conn.query(`SET custom_extension_repository = '${repo}'`);
    await conn.query(`SET autoinstall_known_extensions = false`);
    await conn.query(`SET autoload_known_extensions = false`);
    await conn.close();
    return db;
  })();
  return booting;
}

function excelToCsv(file: File): Promise<ExcelToCsvResponse> {
  const worker = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ExcelToCsvResponse>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data as ExcelToCsvResponse);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(file);
  }).finally(() => worker.terminate());
}

const strings = (table: { toArray(): unknown[]; schema: { fields: { name: string }[] } }): Rows => {
  const header = table.schema.fields.map((f) => f.name);
  const rows = (table.toArray() as Record<string, unknown>[]).map((row) =>
    header.map((h) => (row[h] == null ? '' : String(row[h]))),
  );
  return { header, rows };
};

export class Engine {
  private conn?: AsyncDuckDBConnection;
  private db?: AsyncDuckDB;
  private registered: string[] = [];

  /** Reads the file's columns and row count. Replaces any file opened before. */
  async open(file: File): Promise<Opened> {
    const kind = sourceKind(file.name);
    if (!kind) throw new Error('Pick a CSV, Excel (.xlsx), Parquet or JSON file.');
    this.db ??= await boot();
    this.conn ??= await this.db.connect();
    await this.close();

    const { DuckDBDataProtocol } = await import('@duckdb/duckdb-wasm');
    let note: string | undefined;
    if (kind === 'excel') {
      const result = await excelToCsv(file);
      if (!result.ok) throw new Error(result.problem === 'empty' ? 'That workbook is empty.' : 'That doesn’t look like an .xlsx workbook.');
      await this.db.registerFileBuffer('source.csv', new Uint8Array(result.csv));
      this.registered.push('source.csv');
      await this.conn.query(`CREATE OR REPLACE TABLE data AS SELECT * FROM read_csv('source.csv', header = true)`);
      if (result.sheets > 1) note = `Sheet “${result.sheet}” (1 of ${result.sheets})`;
    } else {
      // Read straight from disk, a slice at a time, so a multi-GB file never
      // has to fit in memory as one buffer.
      const name = `source.${kind}`;
      await this.db.registerFileHandle(name, file, DuckDBDataProtocol.BROWSER_FILEREADER, true);
      this.registered.push(name);
      if (kind === 'parquet' || kind === 'json') await this.loadExtension(kind);
      // CSV and JSON are loaded once into DuckDB's columnar format so every
      // change of filter is fast; Parquet is already columnar, so it is
      // queried in place.
      await this.conn.query(
        kind === 'csv'
          ? `CREATE OR REPLACE TABLE data AS SELECT * FROM read_csv('${name}', sample_size = 100000)`
          : kind === 'json'
            ? `CREATE OR REPLACE TABLE data AS SELECT * FROM read_json_auto('${name}', sample_size = 100000, maximum_object_size = 1073741824)`
            : `CREATE OR REPLACE VIEW data AS SELECT * FROM read_parquet('${name}')`,
      );
      if (kind === 'json') note = await this.unwrapJson();
      // CSV and JSON now live in DuckDB's own table, so let go of the file.
      if (kind !== 'parquet') {
        await this.db.dropFile(name);
        this.registered.pop();
      }
    }

    const described = await this.conn.query(`DESCRIBE data`);
    const columns = (described.toArray() as { column_name: string; column_type: string }[]).map((r) => ({
      name: r.column_name,
      type: r.column_type,
      family: familyOf(r.column_type),
    }));
    const total = await this.count('');
    return { kind, columns, total, note };
  }

  /**
   * Many JSON files are one object holding the records in an array, such as
   * {"data": [{...}, {...}]}. That reads as a single row; when it does, use
   * the first array of objects as the rows instead.
   */
  private async unwrapJson(): Promise<string | undefined> {
    if ((await this.count('')) !== 1) return undefined;
    const described = (await this.conn!.query(`DESCRIBE data`)).toArray() as { column_name: string; column_type: string }[];
    const records = described.find((c) => /^STRUCT\(.*\)\[\]$/s.test(c.column_type));
    if (!records) return undefined;
    const col = quoteIdent(records.column_name);
    await this.conn!.query(`CREATE OR REPLACE TABLE rows AS SELECT r.* FROM (SELECT unnest(${col}) AS r FROM data)`);
    await this.conn!.query(`DROP TABLE data`);
    await this.conn!.query(`ALTER TABLE rows RENAME TO data`);
    return `Rows from “${records.column_name}”`;
  }

  private loaded = new Set<string>();
  private async loadExtension(name: string) {
    if (this.loaded.has(name)) return;
    await this.conn!.query(`INSTALL ${name}`);
    await this.conn!.query(`LOAD ${name}`);
    this.loaded.add(name);
  }

  async count(where: string): Promise<number> {
    const result = await this.conn!.query(`SELECT count(*) AS n FROM data${where ? ` WHERE ${where}` : ''}`);
    return Number((result.toArray()[0] as { n: number }).n);
  }

  /** The first matching rows, every value as display text. */
  async preview(where: string, limit = 100): Promise<Rows> {
    return strings(
      await this.conn!.query(`SELECT COLUMNS(*)::VARCHAR FROM data${where ? ` WHERE ${where}` : ''} LIMIT ${limit}`),
    );
  }

  /** The most common values of a column, to suggest in the value box. */
  async topValues(column: string, limit = 30): Promise<string[]> {
    const col = quoteIdent(column);
    const result = await this.conn!.query(
      `SELECT ${col}::VARCHAR AS v FROM data WHERE ${col} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT ${limit}`,
    );
    return (result.toArray() as { v: string }[]).map((r) => r.v);
  }

  async exportCsv(where: string): Promise<Uint8Array> {
    // COPY writes into an in-memory buffer; without registering it first,
    // DuckDB-WASM tries to truncate a file it can't, once extensions are loaded.
    await this.db!.registerEmptyFileBuffer('out.csv');
    await this.conn!.query(`COPY (SELECT * FROM data${where ? ` WHERE ${where}` : ''}) TO 'out.csv' (HEADER, DELIMITER ',')`);
    const bytes = await this.db!.copyFileToBuffer('out.csv');
    await this.db!.dropFile('out.csv');
    return bytes;
  }

  async exportRows(where: string, limit: number): Promise<Rows> {
    return this.preview(where, limit);
  }

  private async close() {
    // Only one of these exists; dropping the wrong kind errors, so try both.
    await this.conn?.query(`DROP VIEW IF EXISTS data`).catch(() => {});
    await this.conn?.query(`DROP TABLE IF EXISTS data`).catch(() => {});
    for (const name of this.registered.splice(0)) await this.db?.dropFile(name);
  }
}
