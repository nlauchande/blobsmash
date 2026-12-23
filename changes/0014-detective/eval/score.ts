/** Runs the detective on made-up folders and compares what it says with the known answers. */
import { answer, investigateJoins, recount, type FileCase } from '../../../src/detective/investigate';
import type { Separator } from '../../../src/detective/values';
import { openBench } from '../../../tests/acceptance/0014-detective/node';
import { DEV, DEV_SEEDS } from './dev';
import { HELDOUT, HELDOUT_SEEDS } from './heldout';
import { fileText, Rng, type Cell, type Dirt, type FileTruth, type FolderTruth, type Kind } from './kit';

export interface CellScore {
  /** Cells planted with dirt, and how many ended up right. */
  planted: number;
  fixed: number;
  /** Cells whose text changed, and what became of them. */
  changed: number;
  right: number;
  /** Same value written another accepted way (such as a consistent 31/01/2025 → 2025-01-31). */
  restyled: number;
  /** Tidied, but a slip is still in it. */
  partly: number;
  /** Now says something else than the truth. */
  wrong: number;
  byDirt: Record<string, { planted: number; fixed: number }>;
  rowsPlanted: number;
  rowsRemoved: number;
  rowsRemovedRight: number;
}

export interface FolderScore {
  id: string;
  template: string;
  seed: number;
  files: number;
  /** Files whose header or rows were read wrongly; their cells count as not fixed. */
  misread: string[];
  subjects: { file: string; truth: string | null; said: string | null; sure: boolean }[];
  kinds: { file: string; column: string; truth: Kind; said: string }[];
  asOpened: CellScore;
  everythingOn: CellScore;
  wrongCells: { file: string; column: string; shown: string; got: string; truth: string; mode: string }[];
  /** Some planted cells still not right with everything on. */
  notFixed: { file: string; column: string; shown: string; got: string; truth: string }[];
  questions: { asked: number; needed: number };
  joins: { truth: number; found: number; suggested: number; right: number; typeRight: number; fine: number; missed: string[]; wrong: string[] };
  ms: number;
}

const empty = (): CellScore => ({ planted: 0, fixed: 0, changed: 0, right: 0, restyled: 0, partly: 0, wrong: 0, byDirt: {}, rowsPlanted: 0, rowsRemoved: 0, rowsRemovedRight: 0 });
const tidy = (v: string) => v.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '');

function same(kind: Kind, got: string, cell: Cell): boolean {
  if (got === cell.clean || got === cell.alt) return true;
  return (kind === 'money' || kind === 'number') && cell.clean !== '' && /^-?\d+(\.\d+)?$/.test(got) && Number(got) === Number(cell.clean);
}

async function scoreCells(sql: (q: string) => Promise<Record<string, unknown>[]>, c: FileCase, t: FileTruth, score: CellScore, mode: string, wrong: FolderScore['wrongCells'], missed?: FolderScore['notFixed']) {
  const rows = await sql(`SELECT * FROM f${c.n} ORDER BY r`);
  const left = new Set(rows.map((x) => Number(x.r)));
  t.rows.forEach((row, i) => {
    const gone = !left.has(i + 1);
    if (row.what !== 'row') score.rowsPlanted++;
    if (gone) {
      score.rowsRemoved++;
      if (row.what !== 'row') score.rowsRemovedRight++;
    }
  });
  for (const out of rows) {
    const row = t.rows[Number(out.r) - 1]!;
    if (row.what !== 'row' && row.what !== 'duplicate') continue;
    row.cells.forEach((cell, j) => {
      const kind = t.columns[j]!.kind;
      const got = out[`c${j}`] == null ? '' : String(out[`c${j}`]);
      const right = same(kind, got, cell);
      if (cell.dirt) {
        const by = (score.byDirt[cell.dirt as Dirt] ??= { planted: 0, fixed: 0 });
        score.planted++;
        by.planted++;
        if (right) score.fixed++, by.fixed++;
        else if (missed && missed.length < 100) missed.push({ file: t.path, column: t.columns[j]!.name, shown: cell.shown, got, truth: cell.clean });
      }
      if (got === cell.shown) return;
      score.changed++;
      if (right && cell.dirt) score.right++;
      else if (right) score.restyled++;
      else if (got === tidy(cell.shown)) score.partly++;
      else {
        score.wrong++;
        if (wrong.length < 400) wrong.push({ file: t.path, column: t.columns[j]!.name, shown: cell.shown, got, truth: cell.clean, mode });
      }
    });
  }
}

/** Answers the detective's questions the way the file's owner would. */
function truthfulAnswer(t: FileTruth, column: number, separator: Separator): 'day' | 'month' | 'leave' {
  const pattern = new RegExp(`^(\\d{1,2})[${separator === '-' ? '\\-' : separator}](\\d{1,2})[${separator === '-' ? '\\-' : separator}]\\d{4}$`);
  let [day, month] = [0, 0];
  for (const row of t.rows) {
    const cell = row.cells[column]!;
    const m = pattern.exec(tidy(cell.shown));
    const iso = cell.alt ?? cell.clean;
    if (!m || !/^\d{4}-/.test(iso) || m[1] === m[2]) continue;
    if (Number(iso.slice(8)) === Number(m[1])) day++;
    else month++;
  }
  return day && month ? 'leave' : day ? 'day' : month ? 'month' : 'leave';
}

export async function scoreFolder(truth: FolderTruth): Promise<FolderScore> {
  const started = performance.now();
  const bench = await openBench();
  const out: FolderScore = {
    id: truth.id, template: truth.template, seed: truth.seed, files: truth.files.length, misread: [], subjects: [], kinds: [],
    asOpened: empty(), everythingOn: empty(), wrongCells: [], notFixed: [], questions: { asked: 0, needed: 0 },
    joins: { truth: 0, found: 0, suggested: 0, right: 0, typeRight: 0, fine: 0, missed: [], wrong: [] }, ms: 0,
  };
  const cases: FileCase[] = [];
  for (const t of truth.files) cases.push(await bench.add(t.path, fileText(t)));
  const joins = await investigateJoins(bench.sql, cases);

  for (const [i, t] of truth.files.entries()) {
    const c = cases[i]!;
    const readRight = c.rows === t.rows.length && c.columns.length === t.columns.length && c.columns.every((x, j) => x.name === t.columns[j]!.name);
    out.subjects.push({ file: t.path, truth: t.subject, said: c.guess.subject ?? null, sure: c.guess.sure });
    t.columns.forEach((col, j) => out.kinds.push({ file: t.path, column: col.name, truth: col.kind, said: c.columns[j]?.kind ?? 'missing' }));
    if (!readRight) {
      out.misread.push(t.path);
      const planted = t.rows.flatMap((r) => r.cells).filter((x) => x.dirt).length;
      out.asOpened.planted += planted;
      out.everythingOn.planted += planted;
      continue;
    }
    await scoreCells(bench.sql, c, t, out.asOpened, 'as opened', out.wrongCells);
    for (const q of c.questions) {
      const dates = q.id.startsWith('date-');
      if (!dates || c.steps.find((s) => s.id === q.stepId)?.on) out.questions.asked++;
      if (dates && truthfulAnswer(t, q.column, q.id.slice(-1) as Separator) !== 'leave') out.questions.needed++;
      if (dates) answer(c, q.id, truthfulAnswer(t, q.column, q.id.slice(-1) as Separator));
      else answer(c, q.id, 'thousands');
    }
    for (const s of c.steps) s.on = true;
    await recount(bench.sql, c);
    await scoreCells(bench.sql, c, t, out.everythingOn, 'everything on', out.wrongCells, out.notFixed);
  }

  const at = (ref: string) => {
    const i = truth.files.findIndex((f) => f.path === ref);
    return i >= 0 ? i : ref === 'orders' ? truth.files.findIndex((f) => f.subject === 'orders') : 0;
  };
  const known = truth.joins.map((j) => {
    const [fa, fb] = [at(j.a[0]), at(j.b[0])];
    const col = (f: number, name: string) => truth.files[f]!.columns.findIndex((c) => c.name === name);
    const ends = [`${fa + 1}.${col(fa, j.a[1])}`, `${fb + 1}.${col(fb, j.b[1])}`];
    if (ends.some((e) => e.endsWith('.-1'))) throw new Error(`${truth.id}: no such column in ${JSON.stringify(j)}`);
    return { ...j, key: [...ends].sort().join('-'), one: ends[0]!, found: false };
  });
  const label = (j: { a: { file: number; column: number }; b: { file: number; column: number }; type: string }) => {
    const say = (e: { file: number; column: number }) => `${truth.files[e.file - 1]!.path}:${truth.files[e.file - 1]!.columns[e.column]?.name}`;
    return `${say(j.a)} = ${say(j.b)} (${j.type})`;
  };
  out.joins.truth = known.filter((k) => k.grade === 'true').length;
  for (const j of joins) {
    const key = [`${j.a.file}.${j.a.column}`, `${j.b.file}.${j.b.column}`].sort().join('-');
    const hit = known.find((k) => k.key === key);
    if (hit?.grade === 'fine') {
      out.joins.fine++;
      continue;
    }
    out.joins.suggested++;
    if (hit) {
      hit.found = true;
      out.joins.right++;
      if (hit.type === j.type && (j.type !== 'one-to-many' || hit.one === `${j.a.file}.${j.a.column}`)) out.joins.typeRight++;
    } else out.joins.wrong.push(label(j));
  }
  out.joins.found = out.joins.right;
  out.joins.missed = known.filter((k) => k.grade === 'true' && !k.found).map((k) => `${k.a.join(':')} = ${k.b.join(':')}`);
  bench.close();
  out.ms = Math.round(performance.now() - started);
  return out;
}

export function folders(which: 'dev' | 'heldout'): FolderTruth[] {
  const [templates, seeds] = which === 'dev' ? [DEV, DEV_SEEDS] : [HELDOUT, HELDOUT_SEEDS];
  return Object.entries(templates).flatMap(([name, make], t) =>
    seeds.map((seed) => (make as (r: Rng, id: string, seed: number) => FolderTruth)(new Rng(seed * 100 + t), `${name}-${seed}`, seed)),
  );
}

export async function scoreAll(which: 'dev' | 'heldout', only?: string): Promise<FolderScore[]> {
  const out: FolderScore[] = [];
  for (const f of folders(which)) if (!only || new RegExp(only).test(f.id)) out.push(await scoreFolder(f));
  return out;
}
