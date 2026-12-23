/**
 * Tools for building made-up messy folders where the right answer is known: a seeded random
 * generator, a table builder that keeps the clean value behind every cell, and the "dirt" it
 * plants. It imports nothing from src/, so the answers can't lean on the rules being measured.
 */
export type Kind =
  | 'id' | 'date' | 'money' | 'number' | 'email' | 'phone' | 'country' | 'category' | 'name' | 'yes/no' | 'text';

export type Dirt = 'trim' | 'blank' | 'date' | 'number' | 'spelling' | 'typo';

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = (seed * 2654435761) >>> 0;
    for (let i = 0; i < 5; i++) this.next();
  }
  /** mulberry32 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)]!;
  }
  /** Earlier items come up more often. */
  skew<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() ** 1.8 * list.length)]!;
  }
  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
  sample<T>(list: readonly T[], n: number): T[] {
    return this.shuffle(list).slice(0, n);
  }
}

export interface Cell {
  /** What a careful person would want in the cell. */
  clean: string;
  /** Another way of writing the very same value, which is not wrong either (ISO date, plain number). */
  alt?: string;
  shown: string;
  dirt?: Dirt;
}

export interface ColumnTruth {
  name: string;
  kind: Kind;
}

export interface RowTruth {
  what: 'row' | 'duplicate' | 'total' | 'blank' | 'header';
  cells: Cell[];
}

export interface FileTruth {
  path: string;
  /** null: not a table Blobsmash could name; saying "not sure" is the right answer. */
  subject: string | null;
  columns: ColumnTruth[];
  rows: RowTruth[];
  /** Lines above the header, such as a report title. */
  preamble: string[];
  delimiter: string;
}

export interface JoinTruth {
  a: [file: string, column: string];
  b: [file: string, column: string];
  type: 'one-to-one' | 'one-to-many' | 'many-to-many';
  /**
   * 'true' must be found. 'fine' is neither rewarded nor punished: the same people under a second
   * key, or two files that share a parent also in the folder.
   */
  grade: 'true' | 'fine';
}

export interface FolderTruth {
  id: string;
  template: string;
  seed: number;
  files: FileTruth[];
  joins: JoinTruth[];
  /** What was put there to tempt a wrong join, in words. */
  traps: string[];
}

export interface ColSpec {
  name: string;
  kind: Kind;
  make: (row: number) => string;
  /** Share of rows left empty. */
  empty?: number;
  /** Never dirty this column (join columns stay joinable; decoys stay as they are). */
  keep?: boolean;
}

/** How dirty a folder is, and in what way. */
export interface Mess {
  rate: number;
  blanks: readonly string[];
  /** Ways of writing a date; each date column in a folder mixes `dateMix` of them. */
  dates: readonly DateStyle[];
  dateMix: number;
  numbers: readonly NumberStyle[];
  spelling: number;
  typos: number;
  duplicates: number;
  totals: number;
  preamble: number;
  headerAgain: number;
  /** Dates written the same, non-ISO way throughout: not dirt, must not be broken. */
  uniform?: DateStyle;
}

export type DateStyle = 'iso' | 'd/m/y' | 'm/d/y' | 'd.m.y' | 'd-m-y' | 'y/m/d' | 'd mon y' | 'mon d, y' | 'd-mon-yy' | 'weekday' | 'iso-time';
export type NumberStyle = 'plain' | 'R 1 234.50' | '$1,234.50' | '1.234,50' | '1234,50' | '€ 1.234,50' | '1 234,50 €' | '(1,234.50)' | 'USD 1,234.50' | '1,234.50 ZAR' | "1'234.50" | '£1234.50' | '1234.50 kr';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (n: number | string) => String(n).padStart(2, '0');

export function showDate(iso: string, style: DateStyle): string {
  const [y, m, d] = iso.split('-') as [string, string, string];
  const mon = MONTHS[Number(m) - 1]!;
  switch (style) {
    case 'iso': return iso;
    case 'iso-time': return `${iso} 00:00:00`;
    case 'd/m/y': return `${d}/${m}/${y}`;
    case 'm/d/y': return `${m}/${d}/${y}`;
    case 'd.m.y': return `${d}.${m}.${y}`;
    case 'd-m-y': return `${d}-${m}-${y}`;
    case 'y/m/d': return `${y}/${m}/${d}`;
    case 'd mon y': return `${Number(d)} ${mon.slice(0, 3)} ${y}`;
    case 'mon d, y': return `${mon} ${Number(d)}, ${y}`;
    case 'd-mon-yy': return `${two(d)}-${mon.slice(0, 3)}-${y.slice(2)}`;
    case 'weekday': return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${iso}T00:00:00Z`).getUTCDay()]}, ${Number(d)} ${mon} ${y}`;
  }
}

function grouped(whole: string, sep: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function showNumber(plain: string, style: NumberStyle): string {
  const neg = plain.startsWith('-');
  const [w, f = '00'] = plain.replace('-', '').split('.') as [string, string?];
  const sign = neg ? '-' : '';
  switch (style) {
    case 'plain': return plain;
    case 'R 1 234.50': return `R ${sign}${grouped(w, ' ')}.${f}`;
    case '$1,234.50': return `${sign}$${grouped(w, ',')}.${f}`;
    case '1.234,50': return `${sign}${grouped(w, '.')},${f}`;
    case '1234,50': return `${sign}${w},${f}`;
    case '€ 1.234,50': return `€ ${sign}${grouped(w, '.')},${f}`;
    case '1 234,50 €': return `${sign}${grouped(w, ' ')},${f} €`;
    case '(1,234.50)': return neg ? `(${grouped(w, ',')}.${f})` : `${grouped(w, ',')}.${f}`;
    case 'USD 1,234.50': return `USD ${sign}${grouped(w, ',')}.${f}`;
    case '1,234.50 ZAR': return `${sign}${grouped(w, ',')}.${f} ZAR`;
    case "1'234.50": return `${sign}${grouped(w, "'")}.${f}`;
    case '£1234.50': return `${sign}£${w}.${f}`;
    case '1234.50 kr': return `${sign}${w}.${f} kr`;
  }
}

function typo(r: Rng, word: string): string {
  if (word.length < 6) return word;
  const at = r.int(1, word.length - 3);
  if (r.chance(0.5)) return word.slice(0, at) + word.slice(at + 1);
  return word.slice(0, at) + word[at + 1] + word[at] + word.slice(at + 2);
}

function respell(r: Rng, word: string): string {
  const ways = [word.toUpperCase(), word.toLowerCase(), word.replace(/[ -]/g, '_'), word.replace(/[ _]/g, '-'), `${word}.`].filter((w) => w !== word);
  return ways.length ? r.pick(ways) : word;
}

/** Builds one file: clean values first, then dirt, then stray rows. */
export function table(
  r: Rng,
  mess: Mess,
  spec: { path: string; subject: string | null; rows: number; delimiter?: string; columns: ColSpec[] },
): FileTruth {
  const { columns } = spec;
  // Each column gets its own way of being messy, and some stay clean.
  const plan = columns.map((c) => {
    const dirty = !c.keep && r.chance(0.6);
    return {
      dirty,
      token: r.pick(mess.blanks),
      dates: r.sample(mess.dates, mess.dateMix),
      uniform: mess.uniform && r.chance(0.5) ? mess.uniform : undefined,
      number: r.pick(mess.numbers),
      allNumbers: r.chance(0.5),
      spell: r.chance(mess.spelling),
      typo: r.chance(mess.typos),
      trim: r.chance(0.35),
      blank: r.chance(0.5),
    };
  });
  const rows: RowTruth[] = [];
  for (let i = 0; i < spec.rows; i++) {
    const cells = columns.map((c, j): Cell => {
      const p = plan[j]!;
      const clean = c.empty && r.chance(c.empty) ? '' : c.make(i);
      const cell: Cell = { clean, shown: clean };
      if (c.kind === 'date' && clean && p.uniform && !p.dirty) {
        cell.alt = clean;
        cell.clean = cell.shown = showDate(clean, p.uniform);
        return cell;
      }
      if (!p.dirty) return cell;
      if (clean === '') {
        if (p.blank && c.kind !== 'text' && r.chance(0.8)) Object.assign(cell, { shown: p.token, dirt: 'blank' });
        return cell;
      }
      if (c.kind === 'date' && r.chance(0.6)) {
        cell.shown = showDate(clean, r.pick(p.dates));
        if (cell.shown !== clean) cell.dirt = 'date';
      } else if (c.kind === 'money' && (p.allNumbers || r.chance(0.4))) {
        cell.shown = showNumber(clean, p.number);
        if (cell.shown !== clean) cell.dirt = 'number';
      } else if ((c.kind === 'category' || c.kind === 'country') && p.spell && r.chance(mess.rate)) {
        cell.shown = respell(r, clean);
        if (cell.shown !== clean) cell.dirt = 'spelling';
      } else if ((c.kind === 'category' || c.kind === 'country') && p.typo && r.chance(mess.rate / 3)) {
        cell.shown = typo(r, clean);
        if (cell.shown !== clean) cell.dirt = 'typo';
      }
      if (p.trim && r.chance(mess.rate)) {
        cell.shown = r.pick([` ${cell.shown}`, `${cell.shown} `, `${cell.shown}\u00a0`, `  ${cell.shown} `]);
        cell.dirt ??= 'trim';
      }
      return cell;
    });
    rows.push({ what: 'row', cells });
  }
  const bare = (texts: string[]): Cell[] => texts.map((t) => ({ clean: t, shown: t }));
  if (r.chance(mess.duplicates)) {
    for (let k = r.int(1, Math.max(2, Math.round(spec.rows / 25))); k > 0; k--) {
      const from = r.int(0, rows.length - 1);
      const row = rows[from]!;
      rows.splice(r.int(from + 1, rows.length), 0, { what: 'duplicate', cells: row.cells.map((c) => ({ ...c })) });
    }
  }
  if (r.chance(mess.headerAgain)) rows.splice(r.int(5, rows.length - 1), 0, { what: 'header', cells: bare(columns.map((c) => c.name)) });
  const moneyAt = columns.findIndex((c) => c.kind === 'money');
  if (moneyAt > 0 && r.chance(mess.totals)) {
    const sum = rows.filter((x) => x.what === 'row').reduce((s, x) => s + Number(x.cells[moneyAt]!.alt ?? x.cells[moneyAt]!.clean), 0);
    const cells = columns.map((_, j) => (j === 0 ? r.pick(['Total', 'TOTAL', 'Grand total']) : j === moneyAt ? sum.toFixed(2) : ''));
    rows.push({ what: 'total', cells: bare(cells) });
  }
  const preamble = r.chance(mess.preamble)
    ? r.sample([`${spec.path.replace(/\..*$/, '')} report`, 'Exported 14 March 2025 09:12', 'CONFIDENTIAL', 'Filters: none', 'Prepared by the office'], r.int(1, 3))
    : [];
  return { path: spec.path, subject: spec.subject, columns: columns.map(({ name, kind }) => ({ name, kind })), rows, preamble, delimiter: spec.delimiter ?? ',' };
}

const quote = (v: string, d: string) => (v.includes(d) || /["\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The file as a person would have it. */
export function fileText(f: FileTruth): string {
  const line = (cells: string[]) => cells.map((v) => quote(v, f.delimiter)).join(f.delimiter);
  return [
    ...f.preamble.map((p) => quote(p, f.delimiter)),
    ...(f.preamble.length ? [''] : []),
    line(f.columns.map((c) => c.name)),
    ...f.rows.map((r) => line(r.cells.map((c) => c.shown))),
  ].join('\n') + '\n';
}

// ── Values every template needs ──────────────────────────────────────────────

export function isoDate(r: Rng, from: string, to: string): string {
  const [a, b] = [Date.parse(from), Date.parse(to)];
  return new Date(a + Math.floor(r.next() * (b - a) / 86_400_000) * 86_400_000).toISOString().slice(0, 10);
}
export const amount = (r: Rng, lo: number, hi: number) => (lo + r.next() ** 2 * (hi - lo)).toFixed(2);
export const slug = (s: string) => s.normalize('NFD').replace(/[^a-zA-Z]+/g, '').toLowerCase();
export function uuid(r: Rng): string {
  const h = Array.from({ length: 32 }, () => '0123456789abcdef'[r.int(0, 15)]).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}
/** n different values. */
export function distinct(n: number, make: (i: number) => string): string[] {
  const seen = new Set<string>();
  for (let i = 0; seen.size < n && i < n * 50; i++) seen.add(make(i));
  return [...seen];
}
