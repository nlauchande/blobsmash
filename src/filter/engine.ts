/**
 * The local query engine: DuckDB compiled to WebAssembly, running in its own
 * Web Worker. Nothing here is loaded until someone opens a file, so the rest
 * of blobsmash never pays for it. Files are read in place from disk through
 * the browser's File API; nothing is uploaded.
 */
import { ENGINE_FAILED, EngineError, fetchEngine, OpenError } from './engine-file';
import type { AsyncDuckDB, AsyncDuckDBConnection } from '@duckdb/duckdb-wasm';
import type { SheetInfo } from './excel';
import type { ExcelRequest, ExcelResponse } from './excel-worker';
import type { Extension } from './extensions';
import { copySql, familyOf, flattenSelect, quoteIdent, quoteText, type Column, type ExportFormat } from './query';

export type SourceKind = 'csv' | 'parquet' | 'excel' | 'json';

export interface Opened {
  kind: SourceKind;
  columns: Column[];
  total: number;
  /** Something worth saying about how the file was read. */
  note?: string;
  /** Excel only: the sheets with data, and which one was read. */
  sheets?: SheetInfo[];
  sheet?: number;
}

export interface Rows {
  header: string[];
  rows: string[][];
}

export { OpenError };

export function sourceKind(name: string): SourceKind | undefined {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return 'csv';
  if (ext === 'parquet' || ext === 'pq') return 'parquet';
  if (ext === 'xlsx' || ext === 'xlsm') return 'excel';
  if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') return 'json';
  return undefined;
}

let booting: Promise<AsyncDuckDB> | undefined;

/** Loads DuckDB once, on first use (about 8 MB over the wire, then cached). */
function boot(): Promise<AsyncDuckDB> {
  booting ??= (async () => {
    const [duckdb, { default: wasm }, { default: workerUrl }] = await Promise.all([
      import('@duckdb/duckdb-wasm'),
      import('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'),
      import('@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'),
    ]).catch((error) => {
      throw new EngineError(ENGINE_FAILED, { cause: error });
    });
    // Nothing to download when DuckDB is read from disk, as in the Node tests.
    const files = [wasm, workerUrl].filter((url) => /^https?:/.test(new URL(url, import.meta.url).href));
    await Promise.all(files.map((url) => fetchEngine(url)));
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(workerUrl));
    await db.instantiate(wasm);
    await db.open({ query: { castBigIntToDouble: true } });
    const conn = await db.connect();
    // Extensions come from this site (src/filter/extensions.ts), never from
    // extensions.duckdb.org, and only when asked for.
    await conn.query(`SET custom_extension_repository = '${new URL('./duckdb-ext', document.baseURI).href}'`);
    await conn.query(`SET autoinstall_known_extensions = false`);
    await conn.query(`SET autoload_known_extensions = false`);
    // There is no disk to spill to in a browser tab; trying makes DuckDB-WASM
    // fail ("truncateFile not implemented") on big files. Keep work in memory.
    await conn.query(`SET temp_directory = ''`);
    await conn.close();
    return db;
  })().catch((error) => {
    booting = undefined;
    throw navigator.onLine
      ? error
      : new EngineError('Filter rows needs to be online once to load its query engine. After that it works offline.');
  });
  return booting;
}

function readExcel(request: ExcelRequest): Promise<ExcelResponse> {
  const worker = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ExcelResponse>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data as ExcelResponse);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

const where_ = (where: string) => (where ? ` WHERE ${where}` : '');

export class Engine {
  private db?: AsyncDuckDB;
  private conn?: AsyncDuckDBConnection;
  private loaded = new Set<Extension>();
  /** The file registered for a Parquet view, kept until the next file is opened. */
  private registered?: string;
  private opens = 0;

  /**
   * `table` names the table the file is loaded into. Filter rows uses the
   * default; Match two files opens two engines, `a` and `b`, which share one
   * DuckDB (boot() runs once), so a query can join them.
   */
  constructor(private readonly table = 'data') {}

  /** Reads the file's columns and row count. Replaces any file opened before. */
  async open(file: File, sheet?: number): Promise<Opened> {
    const kind = sourceKind(file.name);
    if (!kind) throw new OpenError(`“${file.name}” isn’t a CSV, Excel, Parquet or JSON file.`);
    this.db ??= await boot();
    this.conn ??= await this.db.connect();
    const t = this.table;
    await this.drop(t);
    await this.drop(`${t}_raw`);
    if (this.registered) await this.db.dropFile(this.registered);
    this.registered = undefined;

    const { DuckDBDataProtocol } = await import('@duckdb/duckdb-wasm');
    const opened: Partial<Opened> = { kind };
    // A new name for every file: DuckDB caches what it has read by file name,
    // so reusing one would show the previous file's rows.
    const name = `${t}-source-${++this.opens}.${kind === 'excel' ? 'csv' : kind}`;
    if (kind === 'excel') {
      const result = await readExcel({ file, sheet });
      if (!result.ok) {
        throw new OpenError(result.problem === 'empty' ? 'That file has no rows.' : 'That doesn’t look like an .xlsx workbook.');
      }
      await this.db.registerFileBuffer(name, new Uint8Array(result.csv));
      await this.conn.query(`CREATE TABLE ${t} AS SELECT * FROM read_csv('${name}', header = true)`);
      await this.db.dropFile(name);
      opened.sheets = result.sheets;
      opened.sheet = result.sheet;
    } else {
      // Read straight from disk, a slice at a time, so a big file never has to
      // fit in memory as one buffer.
      await this.db.registerFileHandle(name, file, DuckDBDataProtocol.BROWSER_FILEREADER, true);
      if (kind === 'parquet') {
        // Parquet is already columnar, so it is queried in place.
        await this.load('parquet');
        await this.conn.query(`CREATE VIEW ${t} AS SELECT * FROM read_parquet('${name}')`);
        this.registered = name;
      } else if (kind === 'csv') {
        // CSV is loaded once into DuckDB's columnar format so each filter is fast.
        await this.conn.query(`CREATE TABLE ${t} AS SELECT * FROM read_csv('${name}', sample_size = 100000)`);
        await this.db.dropFile(name);
      } else {
        await this.load('json');
        await this.conn.query(
          `CREATE TABLE ${t}_raw AS SELECT * FROM read_json_auto('${name}', sample_size = 100000, maximum_object_size = 1073741824)`,
        );
        await this.db.dropFile(name);
        opened.note = await this.shapeJson();
      }
    }

    const columns = await this.describe(t);
    const total = await this.count('');
    if (total === 0 || columns.length === 0) throw new OpenError('That file has no rows.');
    return { ...opened, columns: columns.map((c) => ({ ...c, family: familyOf(c.type) })), total } as Opened;
  }

  /**
   * Many JSON files are one object holding the records in an array, such as
   * {"data": [{...}, {...}]}. That reads as a single row; when it does, the
   * first array of objects becomes the rows. Then nested objects are turned
   * into dotted columns (address.city).
   */
  private async shapeJson(): Promise<string | undefined> {
    const conn = this.conn!;
    const t = this.table;
    const raw = `${t}_raw`;
    const records = `${t}_records`;
    let note: string | undefined;
    const [one] = (await conn.query(`SELECT count(*) AS n FROM ${raw}`)).toArray() as { n: number }[];
    if (Number(one?.n) === 1) {
      const found = (await this.describe(raw)).find((c) => /^STRUCT\(.*\)\[\]$/s.test(c.type));
      if (found) {
        await conn.query(`CREATE TABLE ${records} AS SELECT r.* FROM (SELECT unnest(${quoteIdent(found.name)}) AS r FROM ${raw})`);
        await this.drop(raw);
        await conn.query(`ALTER TABLE ${records} RENAME TO ${raw}`);
        note = `Rows from “${found.name}”`;
      }
    }
    const select = flattenSelect(await this.describe(raw));
    if (select) {
      await conn.query(`CREATE TABLE ${t} AS SELECT ${select.join(', ')} FROM ${raw}`);
      await this.drop(raw);
    } else {
      await conn.query(`ALTER TABLE ${raw} RENAME TO ${t}`);
    }
    return note;
  }

  async count(where: string): Promise<number> {
    const result = await this.conn!.query(`SELECT count(*) AS n FROM ${this.table}${where_(where)}`);
    return Number((result.toArray()[0] as { n: number }).n);
  }

  /** The first matching rows, every value as display text. */
  async preview(where: string, limit = 100): Promise<Rows> {
    const table = await this.conn!.query(`SELECT COLUMNS(*)::VARCHAR FROM ${this.table}${where_(where)} LIMIT ${limit}`);
    const header = table.schema.fields.map((f) => f.name);
    const rows = (table.toArray() as Record<string, unknown>[]).map((row) =>
      header.map((h) => (row[h] == null ? '' : String(row[h]))),
    );
    return { header, rows };
  }

  /** The most common values of a column, to suggest in the value box. */
  async topValues(column: string, limit = 30): Promise<string[]> {
    const col = quoteIdent(column);
    const result = await this.conn!.query(
      `SELECT ${col}::VARCHAR AS v FROM ${this.table} WHERE ${col} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT ${limit}`,
    );
    return (result.toArray() as { v: string }[]).map((r) => r.v);
  }

  /** Every matching row as a CSV (with header) or JSON Lines file. */
  async export(where: string, format: ExportFormat): Promise<Uint8Array> {
    if (format === 'json') await this.load('json');
    const target = `out.${format === 'csv' ? 'csv' : 'jsonl'}`;
    // COPY writes into an in-memory buffer that has to exist first.
    await this.db!.registerEmptyFileBuffer(target);
    await this.conn!.query(copySql(where, format, target));
    const bytes = await this.db!.copyFileToBuffer(target);
    await this.db!.dropFile(target);
    return bytes;
  }

  /** Runs SQL (several statements allowed) and returns the last one's rows as plain objects. */
  async rows(sql: string): Promise<Record<string, unknown>[]> {
    this.db ??= await boot();
    this.conn ??= await this.db.connect();
    const result = await this.conn.query(sql);
    return (result.toArray() as { toJSON(): Record<string, unknown> }[]).map((r) => r.toJSON());
  }

  /** Any table's rows as display text: its header and the first `limit` rows (`where` optional). */
  async previewOf(table: string, limit: number, where = ''): Promise<Rows> {
    const result = await this.conn!.query(`SELECT COLUMNS(*)::VARCHAR FROM ${table}${where_(where)} LIMIT ${limit}`);
    const header = result.schema.fields.map((f) => f.name);
    const rows = (result.toArray() as Record<string, unknown>[]).map((row) =>
      header.map((h) => (row[h] == null ? '' : String(row[h]))),
    );
    return { header, rows };
  }

  /** A whole table or subquery (optionally filtered) as a CSV file with a header. */
  async csvOf(table: string, where = ''): Promise<Uint8Array> {
    const target = `${this.table}-out.csv`;
    await this.db!.registerEmptyFileBuffer(target);
    await this.conn!.query(`COPY (SELECT * FROM ${table}${where_(where)}) TO '${target}' (FORMAT csv, HEADER)`);
    const bytes = await this.db!.copyFileToBuffer(target);
    await this.db!.dropFile(target);
    return bytes;
  }

  /**
   * Where the open file's rows can be read from by number: SQL for the source
   * and for a row's number, counting from 0 in file order. Parquet rows are
   * numbered by the reader and other files by their table, so a range of rows
   * is found without reading the rest.
   */
  numberedRows(columns: string[]): { from: string; row: string } {
    const t = this.table;
    const from = this.registered ? `read_parquet(${quoteText(this.registered)})` : t;
    const row = this.registered ? 'file_row_number' : 'rowid';
    // A file with a column of that name hides the number, so its rows are counted instead.
    if (columns.some((c) => c.toLowerCase() === row)) return { from: t, row: '(row_number() OVER () - 1)' };
    return { from, row: `${t}.${row}` };
  }

  /** The rows of any SELECT as a CSV file, with or without the header line. */
  async csvFrom(select: string, header = true): Promise<Uint8Array> {
    const target = `${this.table}-rows.csv`;
    await this.db!.registerEmptyFileBuffer(target);
    try {
      await this.conn!.query(`COPY (${select}) TO '${target}' (FORMAT csv, HEADER ${header})`);
      return await this.db!.copyFileToBuffer(target);
    } finally {
      await this.db!.dropFile(target);
    }
  }

  private async describe(table: string): Promise<{ name: string; type: string }[]> {
    const rows = (await this.conn!.query(`DESCRIBE ${table}`)).toArray() as { column_name: string; column_type: string }[];
    return rows.map((r) => ({ name: r.column_name, type: r.column_type }));
  }

  private async load(name: Extension) {
    if (this.loaded.has(name)) return;
    await this.conn!.query(`INSTALL ${name}`);
    await this.conn!.query(`LOAD ${name}`);
    this.loaded.add(name);
  }

  /** Drops a table or view by that name, whichever it is. */
  private async drop(name: string) {
    await this.conn!.query(`DROP VIEW IF EXISTS ${name}`).catch(() => {});
    await this.conn!.query(`DROP TABLE IF EXISTS ${name}`).catch(() => {});
  }
}
