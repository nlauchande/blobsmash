/**
 * Runs a match and reads its result back a slice at a time. Only the pairs
 * (./pairs.ts) are kept between steps; `m_rows` holds one slice of whole rows,
 * at most SLICE_ROWS of them, so memory stays flat however big the result is.
 * A result that fits in one slice is read once and stays in `m_rows`.
 * DOM-free, so the tests can run it on DuckDB's Node build.
 */
import {
  AHEAD,
  blocksSql,
  GROUPS,
  groupSumSql,
  PAIRS,
  pairCountSql,
  pairsSql,
  readAheadSql,
  readSliceSql,
  ROWS,
  shapeSql,
  SLICE,
  takeSliceSql,
  windows,
  type Match,
  type Range,
  type Sources,
  type Window,
} from './pairs';
import { differSql, type Side } from './sql';

/** What the result needs from the engine (src/filter/engine.ts). */
export interface Db {
  rows(sql: string): Promise<Record<string, unknown>[]>;
  csvFrom(select: string, header?: boolean): Promise<Uint8Array>;
}

/** The part of a result that is shown or downloaded: a group, or all; `differ` lists one row per failed check. */
export interface View {
  group?: string;
  /** Name of A, for the columns of the "differ" list. */
  differFrom?: string;
}

/** The files or settings changed while a result was being read. */
export class StaleResult extends Error {}

/** A key that repeats in both files would give more rows than fit. */
export class TooManyRows extends Error {
  constructor(readonly count: number) {
    super(`${count} rows`);
  }
}

export const SLICE_ROWS = 500_000;
/** Pairs beyond this are refused before they are made; about 1 GB of them. */
export const MAX_PAIRS = 50_000_000;

const num = (v: unknown) => Number(v ?? 0);

export class MatchResult {
  private closed = false;
  /** The whole result is in `m_rows`. */
  private whole = false;
  private last: Promise<unknown> = Promise.resolve();
  private readonly block: number;

  constructor(
    private readonly db: Db,
    readonly match: Match,
    private readonly sources: Sources,
    private readonly sliceRows = SLICE_ROWS,
  ) {
    this.block = Math.max(1, Math.floor(sliceRows / 10));
  }

  /** Works out which rows pair up. `mayExplode` when keys repeat in both files, so the size is checked first. */
  async build(mayExplode: boolean, most = MAX_PAIRS): Promise<void> {
    await this.alone(async () => {
      if (mayExplode && !(this.match.goal === 'lookup' && !this.match.repeat)) {
        const [r] = await this.db.rows(pairCountSql(this.match, this.sources));
        if (num(r?.n) > most) throw new TooManyRows(num(r?.n));
      }
      await this.db.rows(shapeSql(this.match));
      await this.db.rows(pairsSql(this.match, this.sources));
      const [total] = await this.db.rows(`SELECT count(*)::DOUBLE AS n FROM ${PAIRS}`);
      if (num(total?.n) <= this.sliceRows) {
        await this.fill(0, Number.MAX_SAFE_INTEGER, {});
        this.whole = true;
      }
    });
  }

  /**
   * Frees the pairs. Anything still reading them stops with StaleResult. Wait
   * for this before opening a file or starting another match: both reuse names.
   */
  close(): Promise<unknown> {
    if (!this.closed) {
      this.closed = true;
      const drop = [PAIRS, SLICE, ROWS, AHEAD].map((t) => `DROP TABLE IF EXISTS ${t};`).join(' ');
      this.last = this.last.then(() => this.db.rows(drop)).catch(() => {});
    }
    return this.last;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Rows of the result per group. */
  async counts(): Promise<Map<string, number>> {
    const rows = await this.alone(() => this.db.rows(`SELECT grp, count(*) AS n FROM ${PAIRS} GROUP BY 1`));
    return new Map(rows.map((r) => [this.groupName(r.grp), num(r.n)]));
  }

  /** A column's sum per group. */
  async sums(side: Side, column: string): Promise<Map<string, number>> {
    const rows = await this.alone(async () => {
      // Rows are added up in the result's order, whichever file is bigger:
      // sums of decimals differ in the last digits otherwise.
      await this.db.rows(`SET disabled_optimizers = 'build_side_probe_side'`);
      try {
        return await this.db.rows(groupSumSql(side, column, this.sources));
      } finally {
        await this.db.rows('RESET disabled_optimizers');
      }
    });
    return new Map(rows.map((r) => [this.groupName(r.grp), num(r.s)]));
  }

  /** How many rows a view has. */
  async count(view: View): Promise<number> {
    const n = view.differFrom === undefined ? 'count(*)' : 'coalesce(sum(bit_count(failed)), 0)';
    const [r] = await this.alone(() => this.db.rows(`SELECT ${n}::DOUBLE AS n FROM ${PAIRS}${this.where(view, ' WHERE ')}`));
    return num(r?.n);
  }

  /** The first rows of a view: `read` gets a SELECT that is only valid until it returns. */
  first<T>(view: View, limit: number, read: (select: string) => Promise<T>): Promise<T> {
    return this.alone(async () => {
      await this.fill(0, Number.MAX_SAFE_INTEGER, view, limit);
      return read(`${this.select(view)} LIMIT ${limit}`);
    });
  }

  /** Reads a whole view in slices, in order, until `read` returns false. An empty view gives one empty slice, for its header. */
  async eachSlice(view: View, read: (select: string, at: number, of: number) => Promise<unknown>): Promise<void> {
    const blocks = this.whole ? [] : await this.alone(() => this.db.rows(blocksSql(this.block, this.where(view))));
    let slices: Window[] = windows(blocks.map((b) => ({ block: num(b.block), n: num(b.n), b: num(b.b) })), this.block, this.sliceRows);
    if (!slices.length) slices = [{ lo: 0, hi: 0, rows: 0, b: 0 }];
    let ahead = 0;
    for (const [i, s] of slices.entries()) {
      // One slice at a time, so a click on a group is answered between two of them.
      const more = await this.alone(async () => {
        if (i >= ahead) ahead = await this.readAhead(slices, i, view);
        await this.fill(s.lo, s.hi, view, 0, '', ahead > i);
        return read(this.select(view), i, slices.length);
      });
      if (more === false) return;
    }
  }

  /** A whole view as a CSV file. Each slice is handed to the browser as it is written, which keeps big ones on disk. */
  async csv(view: View, progress: (done: number, of: number) => void = () => {}): Promise<Blob> {
    const parts: Blob[] = [];
    await this.eachSlice(view, async (select, i, of) => {
      progress(i, of);
      parts.push(new Blob([(await this.db.csvFrom(select, i === 0)) as BlobPart]));
    });
    return new Blob(parts, { type: 'text/csv' });
  }

  /** The first `most` rows of a view as CSV in pieces of `piece` rows, the first with the header. */
  async csvPieces(view: View, most: number, piece: number, read: (csv: Uint8Array, done: number) => Promise<unknown>): Promise<void> {
    let done = 0;
    await this.eachSlice(view, async (select, i) => {
      const [r] = await this.db.rows(`SELECT count(*)::DOUBLE AS n FROM (${select})`);
      const rows = Math.min(num(r?.n), most - done);
      for (let at = 0; at < rows || (i === 0 && at === 0); at += piece) {
        const csv = await this.db.csvFrom(`${select} LIMIT ${Math.min(piece, rows - at)} OFFSET ${at}`, i === 0 && at === 0);
        await read(csv, done + at);
      }
      done += rows;
      return done < most;
    });
  }

  /** About how many bytes a view's CSV will be, from about `sample` rows spread over it. */
  async csvSize(view: View, rows: number, sample = 1000): Promise<number> {
    const step = Math.max(1, Math.floor(rows / sample));
    return this.alone(async () => {
      const spread = `rowid % ${step} = 0`;
      await this.fill(0, Number.MAX_SAFE_INTEGER, view, 0, spread);
      const [r] = await this.db.rows(`SELECT count(*)::DOUBLE AS n FROM (${this.select(view)})`);
      const bytes = (await this.db.csvFrom(this.select(view), false)).length;
      return num(r?.n) ? (bytes / num(r?.n)) * rows : 0;
    });
  }

  private groupName = (grp: unknown) => GROUPS[this.match.goal][num(grp)] ?? '';

  private where({ group }: View, prefix = ''): string {
    if (!group) return '';
    return `${prefix}grp = ${(GROUPS[this.match.goal] as readonly string[]).indexOf(group)}`;
  }

  private select({ group, differFrom }: View): string {
    if (differFrom === undefined || this.match.goal !== 'reconcile') {
      const column = this.match.goal === 'compare' ? 'found_in' : 'status';
      return `SELECT * FROM ${ROWS}${this.whole && group ? ` WHERE ${column} = '${group}'` : ''}`;
    }
    const { keys, checks, bName } = this.match;
    return differSql({ table: ROWS, inOrder: !this.whole, keys, checks, aColumns: this.sources.a.columns, aName: differFrom, bName });
  }

  /**
   * Reads B's rows for the slices from `from` on, as many as have two slices'
   * worth between them. Gives the slice to read ahead from next, or 0 when
   * there is only one to read, which `fill` does itself.
   */
  private async readAhead(slices: Window[], from: number, view: View): Promise<number> {
    let to = from;
    for (let b = 0; to < slices.length && b + slices[to]!.b <= 2 * this.sliceRows; to++) b += slices[to]!.b;
    if (this.whole || to - from < 2) return 0;
    await this.db.rows(readAheadSql(this.match, this.sources, slices[from]!.lo, slices[to - 1]!.hi, this.where(view)));
    return to;
  }

  private async fill(lo: number, hi: number, view: View, limit = 0, also = '', ahead = false): Promise<void> {
    if (this.whole) return;
    const where = [this.where(view), also].filter(Boolean).join(' AND ');
    const [range] = await this.db.rows(takeSliceSql(lo, hi, where, limit));
    await this.db.rows(readSliceSql(this.match, this.sources, range as Range, ahead));
  }

  /** Runs steps that share the slice tables one after the other. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const run = this.last.then(() => {
      if (this.closed) throw new StaleResult('The files or settings changed.');
      return work();
    });
    this.last = run.catch(() => {});
    return run;
  }
}
