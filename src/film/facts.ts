/**
 * The fact book. The film can only say what is in here, and nothing gets in
 * except by being worked out from named rows: `add` takes the rows and the sum
 * to do, never a finished number.
 */
import { mean, median } from './findings';
import type { Model } from './model';
import type { Fact, Op, Segment } from './types';
import { fromDay, showNumber, showShare } from './values';

const digits = (n: number) => n.toLocaleString('en');
export const countOf = (n: number, noun: string) => `${digits(n)} ${noun}${n === 1 ? '' : 's'}`;

/** "2 to 40, 44, 51 to 60 and 12 more": row numbers short enough to read. */
export function rowRanges(lines: ArrayLike<number>, most = 6): string {
  const sorted = Array.from(lines).sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (const n of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && n <= last[1] + 1) last[1] = Math.max(n, last[1]);
    else ranges.push([n, n]);
  }
  const shown = ranges.slice(0, most).map(([a, b]) => (a === b ? digits(a) : `${digits(a)} to ${digits(b)}`));
  const left = ranges.slice(most).reduce((sum, [a, b]) => sum + b - a + 1, 0);
  return shown.join(', ') + (left ? ` and ${digits(left)} more` : '');
}

export class FactBook {
  readonly facts: Record<string, Fact> = {};
  private readonly rows = new Map<string, Int32Array>();

  constructor(readonly model: Model) {}

  /** Model rows behind a fact. */
  rowsOf = (id: string): Int32Array => this.rows.get(id) ?? new Int32Array(0);
  valueOf = (id: string): number => this.facts[id]!.value!;

  /** Works a fact out from its rows and files it under `id`. */
  add(id: string, op: Op, rows: ArrayLike<number>, how: string, label?: string): string {
    if (this.facts[id]) return id;
    const own = Int32Array.from(rows);
    this.rows.set(id, own);
    const value = op.op === 'label' ? undefined : this.work(op, own);
    const shown = op.op === 'label' ? { text: label ?? '', say: label ?? '' } : this.show(op, value!);
    this.facts[id] = {
      id,
      op,
      ...(value !== undefined && { value }),
      ...shown,
      how,
      rowCount: own.length,
      rowNumbers: rowRanges(own.map((r) => this.model.line[r]! + 1)),
    };
    return id;
  }

  /** The sums themselves. */
  private work(op: Op, rows: Int32Array): number {
    const { model } = this;
    const values = () => Array.from(rows, (r) => model.value[r]!);
    const total = () => values().reduce((s, v) => s + v, 0);
    switch (op.op) {
      case 'count':
        return rows.length;
      case 'sum':
        return total();
      case 'mean':
        return mean(values());
      case 'median':
        return median(values());
      case 'per':
        return total() / op.n;
      case 'countPer':
        return rows.length / op.n;
      case 'medianPeriod': {
        const by = new Map<number, number[]>();
        for (const r of rows) {
          const own = by.get(model.period[r]!);
          if (own) own.push(model.value[r]!);
          else by.set(model.period[r]!, [model.value[r]!]);
        }
        return median([...by.values()].map((vs) => (model.agg === 'mean' ? mean(vs) : vs.reduce((s, v) => s + v, 0))));
      }
      case 'distinct': {
        const key = (r: number) =>
          op.by === 'group' ? model.splits[op.split!]!.of[r]! : op.by === 'period' ? model.period[r]! : fromDay(model.time!.starts[model.period[r]!]!).getUTCFullYear();
        return new Set(Array.from(rows, key)).size;
      }
      case 'share':
      case 'times':
        return this.valueOf(op.a) / this.valueOf(op.b);
      case 'change':
        return (this.valueOf(op.b) - this.valueOf(op.a)) / Math.abs(this.valueOf(op.a));
      case 'diff':
        return this.valueOf(op.b) - this.valueOf(op.a);
      case 'shareOfChange':
        return (this.valueOf(op.b) - this.valueOf(op.a)) / (this.valueOf(op.d) - this.valueOf(op.c));
      case 'rowNumber':
        return model.line[rows[0]!]! + 1;
      case 'label':
        return NaN;
    }
  }

  private show(op: Op, value: number): { text: string; say: string; exact?: string } {
    switch (op.op) {
      case 'count':
      case 'distinct':
      case 'rowNumber':
        return showNumber(value).exact ? { text: digits(value), say: digits(value) } : showNumber(value);
      case 'countPer':
        return showNumber(value);
      case 'times': {
        const { text, exact } = showNumber(Number(value.toPrecision(2)));
        const more = showNumber(value).text;
        return { text: `${text} times`, say: `${text} times`, ...((exact ?? more) !== text && { exact: `${more} times` }) };
      }
      case 'share':
      case 'shareOfChange':
        return showShare(value);
      case 'change':
        return showShare(Math.abs(value));
      case 'diff': {
        // From 40% to 45% is 5 points, not 5%.
        if (this.model.unit !== '%') return showNumber(Math.abs(value), this.model.unit);
        const { text, exact } = showNumber(Math.abs(value));
        return { text: `${text} points`, say: `${text} points`, ...(exact && { exact: `${exact} points` }) };
      }
      default:
        return showNumber(value, this.model.unit);
    }
  }
}

// ── Lines ───────────────────────────────────────────────────────────────────

/** "It starts at {v0} in {p0}." as words and facts. A missing fact is a bug, so it throws. */
export function toSegments(template: string, facts: Record<string, Fact>): Segment[] {
  const out: Segment[] = [];
  for (const piece of template.split(/(\{[^}]*\})/)) {
    if (piece === '') continue;
    if (!piece.startsWith('{')) {
      const slip = slipIn(piece);
      if (slip) throw new Error(`A line may not say “${slip}” by itself: ${template}`);
      out.push({ t: piece });
      continue;
    }
    const id = piece.slice(1, -1);
    if (!facts[id]) throw new Error(`No fact called ${id} for: ${template}`);
    out.push({ f: id });
  }
  return out;
}

const NUMBER_WORDS = /\d|%|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|hundred|thousand|million|billion|half|halves|twice|double|doubled|triple|percent|third|thirds)\b/i;
const CAUSE_WORDS = /\b(?:because|due to|caused?|causes|thanks to|leads? to|led to|as a result|therefore|driven by|explains?|reason)\b/i;

/** The first word a template may not hold: a number with no fact behind it, or a claim about why. */
export const slipIn = (text: string): string | undefined => (NUMBER_WORDS.exec(text) ?? CAUSE_WORDS.exec(text))?.[0];

export const textOf = (segments: Segment[], facts: Record<string, Fact>): string => segments.map((s) => ('t' in s ? s.t : facts[s.f]!.text)).join('');
export const speechOf = (segments: Segment[], facts: Record<string, Fact>): string => segments.map((s) => ('t' in s ? s.t : facts[s.f]!.say)).join('');
