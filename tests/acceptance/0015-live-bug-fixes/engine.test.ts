// The site's own Engine (src/filter/engine.ts), run against a real DuckDB: the Node build of
// @duckdb/duckdb-wasm in a Node worker. Only file access differs. Node has no browser FileReader, so a
// file's bytes are registered instead, under the name the Engine chose. And COPY writes real files
// in Node, so downloads are read back from a temporary folder.
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Worker as NodeWorker } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const DIST = dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node.cjs'));
const PUBLIC = join(import.meta.dirname, '..', '..', '..', 'public');

vi.mock('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url', () => ({ default: join(DIST, 'duckdb-eh.wasm') }));
vi.mock('@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url', () => ({ default: join(DIST, 'duckdb-node-eh.worker.cjs') }));
vi.mock('@duckdb/duckdb-wasm', () => {
  const duckdb = require(join(DIST, 'duckdb-node.cjs'));
  return {
    ...duckdb,
    AsyncDuckDB: class extends duckdb.AsyncDuckDB {
      async registerFileHandle(name: string, file: File) {
        await this.registerFileBuffer(name, new Uint8Array(await file.arrayBuffer()));
      }
      async registerEmptyFileBuffer() {}
      async copyFileToBuffer(name: string) {
        return new Uint8Array(readFileSync(name));
      }
      async dropFile(name: string) {
        await super.dropFile(name);
        rmSync(name, { force: true });
      }
    },
  };
});

/** A browser Worker's few members, over a Node worker thread. */
const running: NodeWorker[] = [];
class BrowserWorker {
  private thread: NodeWorker;
  constructor(script: string) {
    const start = `const { parentPort } = require('node:worker_threads');
      globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
      parentPort.on('message', (data) => globalThis.onmessage({ data }));
      require(${JSON.stringify(script)});`;
    this.thread = new NodeWorker(start, { eval: true });
    running.push(this.thread);
  }
  addEventListener(kind: string, listener: (event: unknown) => void) {
    this.thread.on(kind, (data) => listener(kind === 'message' ? { data } : data));
  }
  removeEventListener() {}
  postMessage(message: unknown, transfer: ArrayBuffer[]) {
    this.thread.postMessage(message, transfer);
  }
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).trim().split('\n');

let server: Server;
const home = process.cwd();
const work = mkdtempSync(join(tmpdir(), 'blobsmash-0015-'));
let Engine: typeof import('../../../src/filter/engine').Engine;
/** Files as a person would have them: rows numbered from 0, whose `who` starts with a tag. */
const files: Record<string, File> = {};

/** A new tab: nothing loaded, a new DuckDB. */
async function newTab() {
  vi.stubGlobal('Worker', BrowserWorker);
  vi.stubGlobal('document', { baseURI: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
  vi.resetModules();
  ({ Engine } = await import('../../../src/filter/engine'));
}
const closeTab = () => Promise.all(running.splice(0).map((w) => w.terminate()));

beforeAll(async () => {
  process.chdir(work);
  // The site's own copy of DuckDB's Parquet add-on.
  server = createServer((req, res) => res.end(readFileSync(join(PUBLIC, req.url!))));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  await newTab();
  const { AsyncDuckDB, VoidLogger } = await import('@duckdb/duckdb-wasm');
  const db = new AsyncDuckDB(new VoidLogger(), new BrowserWorker(join(DIST, 'duckdb-node-eh.worker.cjs')) as unknown as Worker);
  await db.instantiate(join(DIST, 'duckdb-eh.wasm'));
  await db.open({});
  const conn = await db.connect();
  await conn.query(`SET custom_extension_repository = '${document.baseURI}duckdb-ext'`);
  await conn.query('INSTALL parquet');
  await conn.query('LOAD parquet');
  for (const [name, tag, rows] of [['first', 'AAA', 5000], ['smaller', 'CCC', 300], ['larger', 'DDD', 20000]] as const) {
    for (const ext of ['parquet', 'csv']) {
      const out = `${name}.${ext}`;
      await db.registerEmptyFileBuffer(out);
      await conn.query(`COPY (SELECT i AS id, '${tag}-' || i AS who FROM range(${rows}) r(i)) TO '${out}' (FORMAT ${ext})`);
      files[out] = new File([(await db.copyFileToBuffer(out)) as BlobPart], out);
    }
  }
  await closeTab();
}, 60_000);
beforeEach(newTab);
afterEach(closeTab);
afterAll(() => {
  vi.unstubAllGlobals();
  server.close();
  process.chdir(home);
  rmSync(work, { recursive: true, force: true });
});

// Before the fix DuckDB could loop for ever on the mixed-up file, so a hang counts as a failure.
describe('opening another file in the same tab', () => {
  for (const ext of ['parquet', 'csv']) {
    it(`1. shows and downloads the new ${ext} file's rows, whether smaller or larger`, async () => {
      const engine = new Engine();
      for (const [name, tag, rows] of [['first', 'AAA', 5000], ['smaller', 'CCC', 300], ['larger', 'DDD', 20000], ['first', 'AAA', 5000]] as const) {
        expect((await engine.open(files[`${name}.${ext}`]!)).total).toBe(rows);
        expect(await engine.count(`who LIKE '${tag}-%'`)).toBe(rows);
        expect((await engine.preview('')).rows.every((r) => r[1]!.startsWith(`${tag}-`))).toBe(true);
        const csv = text(await engine.export('', 'csv'));
        expect(csv).toHaveLength(rows + 1);
        expect(csv.slice(1).every((r) => r.includes(`${tag}-`))).toBe(true);
      }
    }, 15_000);
  }

  it('2. Match: replacing one side leaves the other alone, and swapping gives each side the other file', async () => {
    const [a, b] = [new Engine('a'), new Engine('b')];
    const tags = async () => [(await a.preview('', 1)).rows[0]![1]!.slice(0, 3), (await b.preview('', 1)).rows[0]![1]!.slice(0, 3)];
    const all = async (e: typeof a, tag: string, rows: number) => expect(await e.count(`who LIKE '${tag}-%'`)).toBe(rows);
    await a.open(files['first.parquet']!);
    await b.open(files['larger.parquet']!);
    await all(a, 'AAA', 5000);
    await all(b, 'DDD', 20000);
    await a.open(files['smaller.parquet']!);
    expect(await tags()).toEqual(['CCC', 'DDD']);
    await all(a, 'CCC', 300);
    await all(b, 'DDD', 20000);
    await a.open(files['larger.parquet']!);
    await b.open(files['smaller.parquet']!);
    expect(await tags()).toEqual(['DDD', 'CCC']);
    await all(a, 'DDD', 20000);
    await all(b, 'CCC', 300);
  }, 15_000);
});

describe('downloading a view as CSV', () => {
  it('3. works for a query with quotes in it, as Match builds for "differ"', async () => {
    const engine = new Engine('a');
    await engine.open(files['first.csv']!);
    const view = `(SELECT CAST("id" AS VARCHAR) AS "key", 'amount' AS "column", who AS "A · it's" FROM a WHERE id < 3 AND who <> 'differ')`;
    expect(text(await engine.csvOf(view))).toEqual([`key,column,A · it's`, '0,amount,AAA-0', '1,amount,AAA-1', '2,amount,AAA-2']);
  }, 15_000);

  it('4. still works for a plain table with a filter, more than once', async () => {
    const engine = new Engine('a');
    await engine.open(files['first.csv']!);
    expect(text(await engine.csvOf('a', 'id < 2'))).toEqual(['id,who', '0,AAA-0', '1,AAA-1']);
    expect(text(await engine.csvOf('a', 'id = 7'))).toEqual(['id,who', '7,AAA-7']);
  }, 15_000);
});
