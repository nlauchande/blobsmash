/**
 * Blobsmash's own query engine, driven by bench/run.ts instead of a page someone
 * clicks. Files go in the way they do on the Filter rows page: a File from an
 * <input>, opened with Engine.open().
 */
import { Engine } from '../../src/filter/engine';

export interface Answer {
  seconds: number;
  out_rows: number;
  out_cols: number;
  check: number[];
  fingerprint?: number[];
}

export interface Bench {
  boot(): Promise<{ seconds: number; version: string; threads: number }>;
  open(tables: string[]): Promise<{ seconds: number; in_rows: number }>;
  ask(sql: string, checkSql: string, fingerprintSql?: string): Promise<Answer>;
  memory(): Promise<Record<string, unknown>[]>;
}

const engine = new Engine('x');
const since = (start: number) => (performance.now() - start) / 1000;
const numbers = (row: Record<string, unknown>) => Object.values(row).map(Number);

const bench: Bench = {
  async boot() {
    const start = performance.now();
    await engine.rows('SELECT 1');
    const seconds = since(start);
    const [about] = await engine.rows(
      "SELECT library_version AS version, current_setting('threads') AS threads FROM pragma_version()",
    );
    return { seconds, version: String(about!.version), threads: Number(about!.threads) };
  },

  /** Opens the chosen files, in the order of `tables`; the first is always x. */
  async open(tables) {
    const files = [...document.querySelector<HTMLInputElement>('#files')!.files!];
    if (files.length !== tables.length) throw new Error(`Expected ${tables.length} files, got ${files.length}`);
    const start = performance.now();
    let in_rows = 0;
    for (const [i, table] of tables.entries()) {
      const { total } = await (table === 'x' ? engine : new Engine(table)).open(files[i]!);
      if (table === 'x') in_rows = total;
    }
    return { seconds: since(start), in_rows };
  },

  /** What the reference times for DuckDB: make the answer as a table, then count its rows and columns. */
  async ask(sql, checkSql, fingerprintSql) {
    try {
      const start = performance.now();
      await engine.rows(sql);
      const [count] = await engine.rows('SELECT count(*) AS cnt FROM ans');
      await engine.rows('SELECT * FROM ans LIMIT 0');
      const seconds = since(start);
      const [check] = await engine.rows(checkSql);
      const [{ cols } = { cols: 0 }] = await engine.rows(
        "SELECT count(*) AS cols FROM information_schema.columns WHERE table_name = 'ans'",
      );
      return {
        seconds,
        out_rows: Number(count!.cnt),
        out_cols: Number(cols),
        check: numbers(check!),
        fingerprint: fingerprintSql ? numbers((await engine.rows(fingerprintSql))[0]!) : undefined,
      };
    } finally {
      await engine.rows('DROP TABLE IF EXISTS ans').catch(() => {});
    }
  },

  memory: () => engine.rows("SELECT current_setting('memory_limit') AS memory_limit"),
};

Object.assign(window, { bench });
