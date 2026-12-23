/**
 * The director: takes the strongest finding that held up and writes a film
 * around it. An opening that says what the file is, the ordinary part, the turn,
 * who is behind it, the check, and what to look at next.
 *
 * Every number and name on screen is a fact from the fact book. The sentences
 * here may hold no numbers of their own and may never say why (facts.ts throws).
 */
import { countOf, FactBook, speechOf, toSegments } from './facts';
import { search, seriesOf, turnAt, windowOf, type Finding, type Kind, type Search } from './findings';
import type { Model } from './model';
import type { Chart, Film, FilmGroup, Line, Looked, Scene, Segment } from './types';
import { cleanLabel, MONTH_NAMES, WEEKDAY_NAMES, fromDay, periodName, prettyName } from './values';

const DOTS = 320;
const HEADCOUNT = /\b(?:members|users|subscribers|followers|staff|employees|residents|students|active)\b/i;
/** The last line of every story: what a film like this can't know. */
const LAST = `The rows show what changed. They can't show why.`;
const MOST_GROUPS = 5;

type Of<K extends Kind> = Extract<Finding, { kind: K }>;

interface Beat {
  id: string;
  hero?: { fact?: string; text?: string; note: string };
  lines: string[];
  chart: Chart;
  flood?: boolean;
}

export function titleOf(fileName: string): string {
  const base = prettyName(fileName.replace(/\.[^.]+$/, '').replace(/-+/g, ' '), 34);
  return base.charAt(0).toUpperCase() + base.slice(1);
}

class Director {
  readonly book: FactBook;
  readonly series: (number | null)[];
  readonly n: number;
  readonly grain: string;
  private readonly rowsIn: number[][];
  /** The groups in the film, the leading one first. */
  split = -1;
  cast: number[] = [];
  /** -1 in a dot or group list stands for all the small groups together. */
  hasRest = false;

  constructor(
    readonly model: Model,
    readonly title: string,
    readonly seasonal: boolean,
  ) {
    this.book = new FactBook(model);
    this.series = seriesOf(model);
    this.n = this.series.length;
    this.grain = model.time?.grain ?? 'row';
    this.rowsIn = Array.from({ length: this.n }, () => []);
    model.period.forEach((p, r) => this.rowsIn[p]!.push(r));
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  get all(): number[] {
    return Array.from(this.model.value, (_, r) => r);
  }
  span(from: number, to: number, skip?: number): number[] {
    const out: number[] = [];
    for (let p = Math.max(0, from); p <= Math.min(this.n - 1, to); p++) if (p !== skip) for (const r of this.rowsIn[p]!) out.push(r);
    return out;
  }
  inGroup(rows: number[], split: number, group: number, not = false): number[] {
    const { of } = this.model.splits[split]!;
    return rows.filter((r) => (of[r] === group) !== not);
  }

  // ── Facts ─────────────────────────────────────────────────────────────────

  /** What one figure is, in words: "Sales added up over 40 rows". */
  private did(rows: number[], where: string): string {
    const { agg, measure, noun } = this.model;
    const over = countOf(rows.length, noun);
    if (agg === 'count') return `${over} counted${where}.`;
    return agg === 'mean' ? `The average of ${measure.name} over ${over}${where}.` : `${measure.name} added up over ${over}${where}.`;
  }
  label(id: string, text: string, rows: ArrayLike<number>, how: string) {
    return this.book.add(id, { op: 'label' }, rows, how, text);
  }
  period(i: number): string {
    const { time, noun } = this.model;
    return this.label(`p${i}`, time!.labels[i]!, this.rowsIn[i]!, `From the ${time!.name} column. ${countOf(this.rowsIn[i]!.length, noun)} fall in it.`);
  }
  group(split: number, g: number): string {
    const s = this.model.splits[split]!;
    const rows = this.inGroup(this.all, split, g);
    return this.label(`g${split}_${g}`, s.names[g]!, rows, `A name in the ${s.name} column, on ${countOf(rows.length, this.model.noun)}.`);
  }
  column(split: number): string {
    const s = this.model.splits[split]!;
    return this.label(`c${split}`, s.name, this.all, 'The name of a column in the file.');
  }
  /** The measure in one period, for everyone or one group (or everyone else). */
  at(i: number, who?: { split: number; group: number; not?: boolean }): string {
    const rows = who ? this.inGroup(this.rowsIn[i]!, who.split, who.group, who.not) : this.rowsIn[i]!;
    const id = `v${i}${this.tag(who)}`;
    return this.book.add(id, { op: this.op1 }, rows, this.did(rows, ` in ${this.model.time!.labels[i]}${this.whose(who)}`));
  }
  private get op1(): 'sum' | 'mean' {
    return this.model.agg === 'mean' ? 'mean' : 'sum';
  }
  private tag = (who?: { split: number; group: number; not?: boolean }) => (who ? `_${who.not ? 'not' : 'g'}${who.split}_${who.group}` : '');
  private whose = (who?: { split: number; group: number; not?: boolean }) => {
    if (!who) return '';
    const s = this.model.splits[who.split]!;
    return ` where ${s.name} is ${who.not ? 'not ' : ''}${s.names[who.group]}`;
  };
  /** An average period between two points, for everyone or one group. */
  average(from: number, to: number, who?: { split: number; group: number; not?: boolean }, skip?: number): string {
    let rows = this.span(from, to, skip);
    // Periods count when the file has any rows for them, even if this group has none.
    const periods = new Set(rows.map((r) => this.model.period[r]!)).size;
    if (who) rows = this.inGroup(rows, who.split, who.group, who.not);
    const id = `a${from}_${to}${this.tag(who)}${skip === undefined ? '' : `_x${skip}`}`;
    const { labels } = this.model.time!;
    const where = ` from ${labels[from]} to ${labels[to]}${this.whose(who)}${skip === undefined ? '' : `, leaving out ${labels[skip]}`}`;
    if (this.model.agg === 'mean') return this.book.add(id, { op: 'mean' }, rows, this.did(rows, where));
    return this.book.add(id, { op: 'per', n: periods }, rows, `${this.did(rows, where).slice(0, -1)}, then divided by ${countOf(periods, this.grain)}.`);
  }
  private both = (a: string, b: string) => [...new Set([...this.book.rowsOf(a), ...this.book.rowsOf(b)])];
  change(a: string, b: string): string {
    const f = this.book.facts;
    // A percentage of nothing, or of a loss, has no meaning, so say the amount instead.
    if (f[a]!.value! <= 0 || f[b]!.value! < 0) return this.diff(a, b);
    return this.book.add(`chg_${a}_${b}`, { op: 'change', a, b }, this.both(a, b), `From ${f[a]!.exact ?? f[a]!.text} to ${f[b]!.exact ?? f[b]!.text}, as a percentage of the first.`);
  }
  diff(a: string, b: string): string {
    const f = this.book.facts;
    return this.book.add(`dif_${a}_${b}`, { op: 'diff', a, b }, this.both(a, b), `The gap between ${f[a]!.exact ?? f[a]!.text} and ${f[b]!.exact ?? f[b]!.text}.`);
  }
  tally(id: string, periods: number[], how: string): string {
    return this.book.add(id, { op: 'distinct', by: 'period' }, periods.flatMap((p) => this.rowsIn[p]!), how);
  }
  text = (id: string) => this.book.facts[id]!.text;
  value = (id: string) => this.book.valueOf(id);

  // ── The cast ──────────────────────────────────────────────────────────────

  /** Chooses which groups appear by name. The rest are drawn as one. */
  setCast(split: number, stars: number[]) {
    if (this.split >= 0 || split < 0) return;
    this.split = split;
    const { names } = this.model.splits[split]!;
    const others = names.map((_, g) => g).filter((g) => !stars.includes(g));
    const room = Math.max(1, MOST_GROUPS - stars.length + (names.length <= MOST_GROUPS + 1 ? 1 : 0));
    this.cast = [...stars, ...others.slice(0, room)];
    const { of } = this.model.splits[split]!;
    this.hasRest = names.length > this.cast.length || of.some((g) => g < 0);
  }
  /** Place of a group in the film's own list. */
  seat = (g: number) => this.cast.indexOf(g);

  // ── Scenes shared by most stories ─────────────────────────────────────────

  opening(): Beat {
    const { model, book, all } = this;
    const title = this.label('title', this.title, all, 'The name of the file.');
    const rows = book.add('rows', { op: 'count' }, all, `Every ${model.noun} the film uses, after leaving out the ones listed under “What was done with the file”.`);
    const word = model.noun;
    const lines: string[] = [];
    const [from, to] = model.time ? this.ends() : ['', ''];
    if (model.time) lines.push(`This is {${title}}: {${rows}} ${word}s, from {${from}} to {${to}}.`);
    else lines.push(`This is {${title}}: {${rows}} ${word}s.`);
    const name = this.label('measure', model.measure.name, all, 'The name of the column the film follows.');
    // People counted again each month don't add up over time.
    const headcount = model.time && HEADCOUNT.test(model.measure.name);
    if (model.agg === 'sum' && headcount) lines.push(`An average ${this.grain} has {${this.average(0, this.n - 1)}} under {${name}}.`);
    else if (model.agg === 'sum') lines.push(`The {${name}} column adds up to {${book.add('total', { op: 'sum' }, all, this.did(all, ''))}}.`);
    else if (model.agg === 'mean') lines.push(`The {${name}} column averages {${book.add('total', { op: 'mean' }, all, this.did(all, ''))}}.`);
    const dots = this.dotCount();
    if (this.stacked() && model.agg === 'sum') {
      lines.push(`Each dot stands for about {${book.add('dot', { op: 'per', n: dots }, all, `The whole amount shared out over ${dots} dots.`)}}.`);
    } else if (all.length <= dots) lines.push(`Each dot is one ${word}.`);
    else lines.push(`Each dot stands for about {${book.add('dot', { op: 'countPer', n: dots }, all, `All the ${word}s shared out over ${dots} dots.`)}} ${word}s.`);
    return { id: 'opening', hero: { fact: title, note: model.time ? `{${from}} to {${to}}` : `{${rows}} ${word}s` }, lines, chart: { type: 'field' } };
  }

  /** The first and last date of the film: real days for weeks, and the period's name otherwise. */
  private ends(): [string, string] {
    const { day, time } = this.model;
    if (time!.grain !== 'week' || !day) return [this.period(0), this.period(this.n - 1)];
    const at = (d: number) => this.all.filter((r) => day[r] === d);
    const [lo, hi] = [day.reduce((m, d) => Math.min(m, d)), day.reduce((m, d) => Math.max(m, d))];
    const make = (id: string, d: number, which: string) => this.label(id, periodName(d, 'day'), at(d), `The ${which} date in the ${time!.name} column.`);
    return [make('from', lo, 'first'), make('to', hi, 'last')];
  }

  /** Which group moved the most between two stretches, looked at in every column that splits the rows. */
  who(a: [number, number], b: [number, number], up: boolean): Beat {
    const { model } = this;
    const verb = up ? 'rose' : 'fell';
    if (model.agg !== 'mean') {
      const [A, B] = [this.average(...a), this.average(...b)];
      const whole = this.value(B) - this.value(A);
      let best: { split: number; group: number; share: number; followed: number } | undefined;
      model.splits.forEach((s, split) => {
        const moves = s.names.map((_, group) => {
          const who = { split, group };
          return this.mean(a, who) - this.mean(b, who);
        });
        moves.forEach((m, group) => {
          const share = -m / whole;
          const followed = moves.filter((o) => Math.sign(-o) === Math.sign(whole)).length;
          if (!best || share > best.share) best = { split, group, share, followed };
        });
      });
      if (best && Math.sign(whole) === (up ? 1 : -1)) {
        const { split, group, share } = best;
        const s = model.splits[split]!;
        this.setCast(split, [group]);
        const seat = this.split === split ? this.seat(group) : -1;
        const who = { split, group };
        const [ga, gb] = [this.average(...a, who), this.average(...b, who)];
        const g = this.group(split, group);
        const col = this.column(split);
        const chart: Chart = seat >= 0 ? { type: 'lines', a: seat, b: 'rest', names: [g, ''], ...(b[0] > 0 && b[0] < this.n - 1 && { mark: b[0] }) } : { type: 'time', marks: [] };
        const only = s.names.length === 1;
        // A split into two halves would "make up" half of anything, so ask for more than its turn.
        const alone = a[0] === a[1] && b[0] === b[1];
        const path = alone ? `from {${ga}} to {${gb}}` : b[0] === b[1] ? `from an average {${ga}} to {${gb}}` : `from {${ga}} to {${gb}} in an average ${this.grain}`;
        if (!only && share >= Math.max(0.4, 1.5 / s.names.length)) {
          const part = this.book.add(`share_${ga}_${gb}`, { op: 'shareOfChange', a: ga, b: gb, c: A, d: B }, [...new Set([...this.book.rowsOf(A), ...this.book.rowsOf(B)])], `${s.names[group]} moved from ${this.text(ga)} to ${this.text(gb)}, set against the whole moving from ${this.text(A)} to ${this.text(B)}.`);
          const size = share > 1.02
            ? `Alone it ${verb} by {${this.diff(ga, gb)}}, more than the whole.`
            : `It makes up {${part}} of the ${up ? 'rise' : 'fall'}.`;
          return {
            id: 'who',
            hero: { fact: g, note: share > 1.02 ? `{${ga}} to {${gb}}` : `{${part}} of the ${up ? 'rise' : 'fall'}` },
            lines: [`Now split it by {${col}}.`, `{${g}} moved the most, ${path}.`, size],
            chart,
          };
        }
        const moved = this.book.add(`moved${split}`, { op: 'distinct', by: 'group', split }, this.all.filter((r) => {
          const own = s.of[r]!;
          return own >= 0 && Math.sign(this.mean(b, { split, group: own }) - this.mean(a, { split, group: own })) === Math.sign(whole);
        }), `Groups under ${s.name} that ${verb} between the same two stretches.`);
        const groups = this.book.add(`groups${split}`, { op: 'distinct', by: 'group', split }, this.all.filter((r) => s.of[r]! >= 0), `Different names in the ${s.name} column.`);
        const every = this.value(moved) === this.value(groups);
        return {
          id: 'who',
          hero: every ? { text: 'All of them', note: `{${groups}} under {${col}}, and each one ${verb}` } : { fact: moved, note: `of {${groups}} under {${col}} ${verb}` },
          lines: [`Now split it by {${col}}.`, every ? `It isn't one of them. All {${groups}} ${verb}.` : `No single one stands out: {${moved}} of {${groups}} ${verb}.`, `{${g}} moved the most, ${path}.`],
          chart,
        };
      }
    }
    return this.extremes();
  }
  private readonly means = new Map<string, number>();
  /** Quick averages for comparing groups; anything said out loud goes through the fact book. */
  private mean([from, to]: [number, number], who: { split: number; group: number }): number {
    const key = `${from}_${to}_${who.split}_${who.group}`;
    let value = this.means.get(key);
    if (value === undefined) {
      const { of } = this.model.splits[who.split]!;
      let sum = 0;
      const seen = new Set<number>();
      for (const r of this.span(from, to)) {
        seen.add(this.model.period[r]!);
        if (of[r] === who.group) sum += this.model.value[r]!;
      }
      this.means.set(key, (value = sum / Math.max(1, seen.size)));
    }
    return value;
  }

  best(from = 0, to = this.n - 1, low = false, skip?: number): number {
    let at = -1;
    for (let i = from; i <= to; i++) {
      const v = this.series[i];
      if (v === null || v === undefined || i === skip) continue;
      if (at < 0 || (low ? v < this.series[at]! : v > this.series[at]!)) at = i;
    }
    return at;
  }

  extremes(): Beat {
    const [hi, lo] = [this.best(), this.best(0, this.n - 1, true)];
    return {
      id: 'who',
      hero: { fact: this.at(hi), note: `the highest, in {${this.period(hi)}}` },
      lines: [`The highest ${this.grain} is {${this.period(hi)}}, at {${this.at(hi)}}.`, `The lowest is {${this.period(lo)}}, at {${this.at(lo)}}.`],
      chart: { type: 'time', marks: [{ i: hi, label: this.period(hi), value: this.at(hi) }, { i: lo, label: this.period(lo), value: this.at(lo) }] },
    };
  }

  /** Leave each period out in turn. */
  heldLine(held: number[]): string {
    const tried = this.tally('tried', this.series.flatMap((v, i) => (v === null ? [] : [i])), `Every ${this.grain} with rows was left out in turn.`);
    const kept = this.tally('held', held, `The ${this.grain}s that can be left out without the shape changing.`);
    return held.length === this.value(tried)
      ? `Leave out any ${this.grain} at all, and the shape is still there.`
      : `Leave out each ${this.grain} in turn, and it holds {${kept}} times out of {${tried}}.`;
  }

  next(focus: { period?: number; split?: number; group?: number; row?: number }, ask: string): Beat {
    const { model, book } = this;
    const lines: string[] = [];
    let hero: Beat['hero'];
    const where: string[] = [];
    let rows = this.all;
    if (focus.period !== undefined) rows = this.rowsIn[focus.period]!;
    if (focus.split !== undefined) rows = this.inGroup(rows, focus.split, focus.group!);
    if (rows.length === 0 && focus.period !== undefined) rows = this.rowsIn[focus.period]!;
    else if (focus.split !== undefined) where.push(`{${this.group(focus.split, focus.group!)}}`);
    if (focus.period !== undefined) where.push(`{${this.period(focus.period)}}`);
    if (focus.row !== undefined) {
      const row = book.add('row', { op: 'rowNumber' }, [focus.row], `Its place in the file, counting the column names as row 1.`);
      hero = { text: 'Look here next', note: `row {${row}} of the file` };
      lines.push(`Start with row {${row}} of the file.`);
    } else {
      const count = book.add('next', { op: 'count' }, rows, `${countOf(rows.length, model.noun)} to open and read.`);
      hero = { text: 'Look here next', note: where.length ? where.join(', ') : `{${count}} ${model.noun}s` };
      lines.push(where.length ? `Look next at ${where.join(' in ')}: {${count}} ${model.noun}${rows.length === 1 ? '' : 's'} to read.` : `Look next at the {${count}} ${model.noun}s themselves.`);
    }
    lines.push(ask, LAST);
    return { id: 'next', hero, lines, chart: focus.period !== undefined ? { type: 'time', marks: [{ i: focus.period, label: this.period(focus.period) }], hot: [focus.period, focus.period] } : this.split >= 0 && focus.group !== undefined && this.seat(focus.group) >= 0 ? { type: 'piles', hero: this.seat(focus.group) } : { type: 'field' } };
  }

  /** How big each group in the cast is over a stretch at the end, in an average period. */
  endSizes([from, to]: [number, number]): number[] {
    return this.groups().map(({ values }) => Math.max(0, values.slice(from, to + 1).reduce<number>((s, v) => s + (v ?? 0), 0) / (to - from + 1)));
  }

  // ── Drawing data ──────────────────────────────────────────────────────────

  stacked(): boolean {
    return this.model.agg !== 'mean' && this.model.value.every((v) => v >= 0);
  }
  dotCount(): number {
    return this.model.agg === 'sum' && this.stacked() ? DOTS : Math.min(DOTS, this.model.value.length);
  }

  /** Shares the dots out over periods and groups by size, so every column and pile is to scale. */
  dots(): [number, number][] {
    const seats = Math.max(1, this.cast.length + (this.hasRest ? 1 : 0));
    const of = this.split >= 0 ? this.model.splits[this.split]!.of : undefined;
    const cells = new Float64Array(this.n * seats);
    const byValue = this.stacked() && this.model.agg === 'sum';
    this.model.value.forEach((v, r) => {
      const seat = of ? this.seat(of[r]!) : 0;
      cells[this.model.period[r]! * seats + (seat < 0 ? seats - 1 : seat)]! += byValue ? v : 1;
    });
    const total = cells.reduce((s, v) => s + v, 0);
    const count = this.dotCount();
    const want = Array.from(cells, (v, i) => ({ i, whole: Math.floor((v / total) * count), part: ((v / total) * count) % 1 }));
    let left = count - want.reduce((s, w) => s + w.whole, 0);
    for (const w of [...want].sort((a, b) => b.part - a.part)) {
      if (left <= 0) break;
      w.whole++;
      left--;
    }
    return want.flatMap(({ i, whole }) => Array.from({ length: whole }, (): [number, number] => [Math.floor(i / seats), i % seats]));
  }

  groups(): FilmGroup[] {
    if (this.split < 0) return [];
    const { split, model } = this;
    const s = model.splits[split]!;
    const make = (name: string, rows: number[]): FilmGroup => {
      const own = new Set(rows);
      const values = model.time ? seriesOf(model, (r) => own.has(r)).map((v, i) => (v === null && model.agg !== 'mean' && this.series[i] !== null ? 0 : v)) : [];
      const sum = rows.reduce((t, r) => t + model.value[r]!, 0);
      return { name, values, total: model.agg === 'mean' ? sum / rows.length : sum };
    };
    const out = this.cast.map((g) => make(s.names[g]!, this.inGroup(this.all, split, g)));
    if (this.hasRest) out.push(make('Everything else', this.all.filter((r) => this.seat(s.of[r]!) < 0)));
    return out;
  }
}

// ── One script per kind of story ────────────────────────────────────────────

/** The stretch that stands for a point in time: one period, or a year of them when there is a season. */
function stretch(d: Director, at: number, side: 'start' | 'around' | 'end'): [number, number] {
  if (!d.seasonal) return [at, at];
  const w = windowOf(d.model, true);
  const from = side === 'start' ? 0 : side === 'end' ? d.n - w : Math.max(0, Math.min(d.n - w, at - (w >> 1)));
  return [from, from + w - 1];
}
const level = (d: Director, [a, b]: [number, number]) => (a === b ? d.at(a) : d.average(a, b));
const whenOf = (d: Director, [a, b]: [number, number]) => (a === b ? `in {${d.period(a)}}` : `in an average ${d.grain} from {${d.period(a)}} to {${d.period(b)}}`);

function shapeStory(d: Director, f: Of<'turn'> | Of<'bend'> | Of<'step'> | Of<'trend'>): Beat[] {
  const last = d.n - 1;
  const up = f.up;
  if (f.kind === 'trend') {
    const [a, b] = [stretch(d, 0, 'start'), stretch(d, last, 'end')];
    const [va, vb] = [level(d, a), level(d, b)];
    const rose = d.value(vb) > d.value(va);
    const chg = d.change(va, vb);
    const edge = d.best(0, last, !rose);
    return [
      { id: 'pattern', hero: { fact: va, note: whenOf(d, a) }, lines: [`It starts at {${va}} ${whenOf(d, a)}.`, `Watch where it goes.`], chart: { type: 'time', marks: [{ i: a[0], label: d.period(a[0]), value: va }], drawOn: true, until: Math.round(last / 3) } },
      { id: 'turn', flood: true, hero: { fact: chg, note: `${rose ? 'up' : 'down'} by {${d.period(b[1])}}` }, lines: [`It keeps ${rose ? 'climbing' : 'falling'}.`, `By the end it is at {${vb}} ${whenOf(d, b)}: {${chg}} ${rose ? 'more' : 'less'}.`, `There is no single jump. It builds ${d.grain} by ${d.grain}.`], chart: { type: 'time', marks: [{ i: a[0], value: va }, { i: b[1], label: d.period(b[1]), value: vb }] } },
      d.who(a, b, rose),
      { id: 'check', hero: { text: 'Does it hold?', note: `without {${d.period(edge)}}` }, lines: [`Could it rest on a single ${d.grain}?`, `Take out {${d.period(edge)}}, the ${rose ? 'highest' : 'lowest'}. The line still ${rose ? 'climbs' : 'falls'}.`, d.heldLine(f.held)], chart: { type: 'time', marks: [], removed: [edge] } },
      d.next({ period: last }, `Then ask whether it is still ${rose ? 'climbing' : 'falling'} today.`),
    ];
  }
  if (f.kind === 'step' || f.kind === 'bend') {
    const pk = f.at;
    const flatFirst = f.kind === 'step' || f.flatFirst;
    if (flatFirst) {
      const before = d.average(0, pk - 1);
      const tail = stretch(d, last, 'end');
      const after = f.kind === 'step' ? d.average(pk, last) : level(d, tail);
      const chg = d.change(before, after);
      const odd = d.best(pk, last, !up);
      const most = `the ${up ? 'highest' : 'lowest'}${d.series[odd] === d.series[d.best(0, last, !up)] ? '' : ' since then'}`;
      const levels = [{ from: 0, to: pk - 1, y: d.value(before), fact: before }];
      const left = f.kind === 'step' ? d.average(pk, last, undefined, odd) : after;
      return [
        { id: 'pattern', hero: { fact: before, note: `an average ${d.grain}, up to {${d.period(pk - 1)}}` }, lines: [`For a while, it holds steady.`, `From {${d.period(0)}} to {${d.period(pk - 1)}}, an average ${d.grain} comes to {${before}}.`], chart: { type: 'time', marks: [], levels, drawOn: true, until: pk - 1 } },
        {
          id: 'turn',
          flood: true,
          hero: { fact: chg, note: `${up ? 'up' : 'down'} from {${d.period(pk)}}` },
          lines:
            f.kind === 'step'
              ? [`Then comes {${d.period(pk)}}.`, `It ${up ? 'jumps' : 'drops'}, and stays there.`, `From then on, an average ${d.grain} comes to {${after}}. That is {${chg}} ${up ? 'more' : 'less'}.`]
              : [`Then, around {${d.period(pk)}}, it starts to ${up ? 'climb' : 'fall'}.`, `At the end it is at {${after}} ${whenOf(d, tail)}. That is {${chg}} ${up ? 'more' : 'less'}.`],
          chart: { type: 'time', marks: [{ i: pk, label: d.period(pk) }], hot: [pk, last], levels: f.kind === 'step' ? [...levels, { from: pk, to: last, y: d.value(after), fact: after }] : levels },
        },
        d.who([0, pk - 1], f.kind === 'step' ? [pk, last] : tail, up),
        {
          id: 'check',
          hero: { text: 'Does it hold?', note: `without {${d.period(odd)}}` },
          lines: [`Could it rest on a single ${d.grain}?`, f.kind === 'step' ? `Take out {${d.period(odd)}}, ${most}, and the new average is still {${left}}.` : `Take out {${d.period(odd)}}, ${most}. The bend is still there.`, d.heldLine(f.held)],
          chart: { type: 'time', marks: [], removed: [odd], levels: f.kind === 'step' ? [...levels, { from: pk, to: last, y: d.value(left), fact: left }] : levels },
        },
        d.next({ period: pk }, `Then ask what was different from the ${d.grain} before.`),
      ];
    }
    // It moved, then stopped.
    const a = stretch(d, 0, 'start');
    const va = level(d, a);
    const flat = d.average(pk, last);
    const chg = d.change(va, flat);
    const odd = d.best(0, Math.max(0, pk - 1), !up);
    return [
      { id: 'pattern', hero: { fact: va, note: whenOf(d, a) }, lines: [`It starts at {${va}} ${whenOf(d, a)}.`, `Then it ${up ? 'climbs' : 'falls'}, ${d.grain} after ${d.grain}.`], chart: { type: 'time', marks: [{ i: 0, label: d.period(0), value: va }], drawOn: true, until: pk } },
      { id: 'turn', flood: true, hero: { fact: flat, note: `an average ${d.grain} since {${d.period(pk)}}` }, lines: [`Around {${d.period(pk)}}, the ${up ? 'climb' : 'fall'} stops.`, `From there to {${d.period(last)}}, an average ${d.grain} comes to {${flat}}.`, `That is {${chg}} ${up ? 'more' : 'less'} than the start, and going nowhere.`], chart: { type: 'time', marks: [{ i: pk, label: d.period(pk) }], hot: [pk, last], levels: [{ from: pk, to: last, y: d.value(flat), fact: flat }] } },
      d.who(a, [pk, last], up),
      { id: 'check', hero: { text: 'Does it hold?', note: `without {${d.period(odd)}}` }, lines: [`Could it rest on a single ${d.grain}?`, d.heldLine(f.held)], chart: { type: 'time', marks: [], removed: [odd], levels: [{ from: pk, to: last, y: d.value(flat), fact: flat }] } },
      d.next({ period: pk }, `Then ask what was still ${up ? 'growing' : 'shrinking'} before it and not after.`),
    ];
  }
  // A real change of direction.
  const peak = d.seasonal ? f.at : turnAt(d.series, f.at, up);
  const [a, m, b] = [stretch(d, 0, 'start'), stretch(d, peak, 'around'), stretch(d, last, 'end')];
  const [va, vm, vb] = [level(d, a), level(d, m), level(d, b)];
  const chg = d.change(vm, vb);
  const point = d.series[peak] === d.series[d.best(0, last, !up)] ? `the ${up ? 'high' : 'low'} point` : 'where it turns';
  const [went, goes] = up ? ['climbed', 'falls'] : ['fallen', 'climbs'];
  return [
    { id: 'pattern', hero: { fact: vm, note: whenOf(d, m) }, lines: [`It starts at {${va}} ${whenOf(d, a)}.`, `By {${d.period(m[1])}}, it has ${went} to {${vm}}.`], chart: { type: 'time', marks: [{ i: a[0], label: d.period(a[0]), value: va }, { i: peak, label: d.period(peak), value: vm }], drawOn: true, until: peak } },
    { id: 'turn', flood: true, hero: { fact: chg, note: `${up ? 'down' : 'up'} by {${d.period(b[1])}}` }, lines: [`Then it turns.`, `From {${d.period(m[1])}} to {${d.period(b[1])}}, it ${goes} by {${chg}}.`, `It ends at {${vb}}.`], chart: { type: 'time', marks: [{ i: peak, label: d.period(peak), value: vm }, { i: last, label: d.period(last), value: vb }], hot: [peak, last] } },
    d.who(m, b, !up),
    { id: 'check', hero: { text: 'Does it hold?', note: `without {${d.period(peak)}}` }, lines: [`Could it rest on a single ${d.grain}?`, `Take out {${d.period(peak)}}, ${point}. It still ${up ? 'climbs, then falls' : 'falls, then climbs'}.`, d.heldLine(f.held)], chart: { type: 'time', marks: [], removed: [peak] } },
    d.next({ period: peak }, `Then read the ${d.grain} after it, and ask what was different.`),
  ];
}

function spikeStory(d: Director, f: Of<'spike'>): Beat[] {
  const { model, book } = d;
  const at = f.at;
  const usual = d.all.filter((r) => model.period[r] !== at);
  const typical = book.add('typical', { op: 'medianPeriod' }, usual, `The middle ${d.grain} when every ${d.grain} but ${model.time!.labels[at]} is put in order of size.`);
  const v = d.at(at);
  const times = book.add('times', { op: 'times', a: v, b: typical }, d.all, `${d.text(v)} divided by ${d.text(typical)}.`);
  const chg = d.change(typical, v);
  const big = f.up && d.value(typical) > 0 && d.value(times) >= 1.8;
  const [lo, hi] = [d.best(0, d.n - 1, true, at), d.best(0, d.n - 1, false, at)];
  const compare = big ? `That is {${times}} a typical ${d.grain}.` : `That is {${chg}} ${f.up ? 'above' : 'below'} a typical ${d.grain}.`;
  const from = Math.max(0, at - 3);
  const before: [number, number] = at > 0 ? [from, at - 1] : [1, Math.min(d.n - 1, 3)];
  const turn: Beat = { id: 'turn', flood: true, hero: { fact: big ? times : chg, note: big ? `a typical ${d.grain}, in {${d.period(at)}}` : `${f.up ? 'above' : 'below'} a typical ${d.grain}` }, lines: [`Then there is {${d.period(at)}}.`, `It comes to {${v}}.`, compare], chart: { type: 'time', marks: [{ i: at, label: d.period(at), value: v }], hot: [at, at] } };
  let who: Beat;
  if (f.topRow !== undefined) {
    const one = book.add('toprow', { op: 'sum' }, [f.topRow], `${model.measure.name} on a single row.`);
    const part = book.add('toprow_share', { op: 'share', a: one, b: v }, book.rowsOf(v), `${d.text(one)} as a part of the whole ${d.grain}, ${d.text(v)}.`);
    const row = book.add('row', { op: 'rowNumber' }, [f.topRow], `Its place in the file, counting the column names as row 1.`);
    who = { id: 'who', hero: { fact: part, note: `of {${d.period(at)}} is row {${row}}` }, lines: [`So who is behind it?`, `Not a busy ${d.grain}. A single row.`, `Row {${row}} alone holds {${one}}, or {${part}} of it.`], chart: { type: 'time', marks: [{ i: at, label: d.period(at) }], hot: [at, at] } };
  } else who = d.who(before, [at, at], f.up);
  const sides = [at - 1, at + 1].filter((i) => i >= 0 && i < d.n && d.series[i] !== null);
  return [
    { id: 'pattern', hero: { fact: typical, note: `a typical ${d.grain}` }, lines: [`Most ${d.grain}s look alike.`, `A typical ${d.grain} comes to {${typical}}.`], chart: { type: 'time', marks: [], levels: [{ from: 0, to: at >= 4 ? at - 1 : d.n - 1, y: d.value(typical), fact: typical }], drawOn: true, ...(at >= 4 && { until: at - 1 }) } },
    turn,
    who,
    { id: 'check', hero: { text: 'Is it alone?', note: `without {${d.period(at)}}` }, lines: [`Is it alone, or part of a run?`, `Take it out, and every other ${d.grain} sits between {${d.at(lo)}} and {${d.at(hi)}}.`, sides.length > 1 ? `Right before it, {${d.at(sides[0]!)}}. Right after, {${d.at(sides[1]!)}}.` : `It is at the edge of the file, so the next ${d.grain} will settle it.`], chart: { type: 'time', marks: [], removed: [at], levels: [{ from: 0, to: d.n - 1, y: d.value(typical), fact: typical }] } },
    f.topRow !== undefined ? d.next({ row: f.topRow, period: at }, `First ask whether it is real, or a slip of the keyboard.`) : d.next({ period: at }, `First ask whether it is real, or counted wrong.`),
  ];
}

function driverStory(d: Director, f: Of<'driver'>): Beat[] {
  const w = f.window;
  const last = d.n - 1;
  const [a, b]: [number, number][] = [[0, w - 1], [last - w + 1, last]];
  const who = { split: f.split, group: f.group };
  d.setCast(f.split, [f.group]);
  const g = d.group(f.split, f.group);
  const [A, B] = [d.average(...a!), d.average(...b!)];
  const [ga, gb] = [d.average(...a!, who), d.average(...b!, who)];
  const [ra, rb] = [d.average(...a!, { ...who, not: true }), d.average(...b!, { ...who, not: true })];
  const rose = f.up;
  const [whole, own] = [d.diff(A, B), d.diff(ga, gb)];
  const chg = d.change(A, B);
  const share = d.book.add('share', { op: 'shareOfChange', a: ga, b: gb, c: A, d: B }, d.book.rowsOf(whole), `${d.model.splits[f.split]!.names[f.group]} moved by ${d.text(own)}; the whole moved by ${d.text(whole)}.`);
  const ownSeries = d.model.time ? seriesOf(d.model, (r) => d.model.splits[f.split]!.of[r] === f.group) : [];
  let odd = b![0];
  for (let i = b![0]; i <= last; i++) if ((ownSeries[i] ?? 0) > (ownSeries[odd] ?? 0) === rose) odd = i;
  const without = d.average(...b!, who, odd);
  const restMove = (d.value(rb) - d.value(ra)) / Math.max(1e-9, Math.abs(d.value(ra)));
  const others = Math.abs(restMove) < 0.04 ? 'Everything else hardly moved' : f.restOpposite ? 'Everything else went the other way' : `Everything else ${restMove > 0 ? 'rose' : 'fell'} by less`;
  const dir = rose ? 'climbs' : 'falls';
  return [
    { id: 'pattern', hero: { fact: chg, note: `${rose ? 'up' : 'down'}, start to end` }, lines: [`The total ${dir}.`, `Early on, an average ${d.grain} comes to {${A}}. At the end, {${B}}.`], chart: { type: 'time', marks: [], levels: [{ from: a![0], to: a![1], y: d.value(A), fact: A }, { from: b![0], to: b![1], y: d.value(B), fact: B }], drawOn: true } },
    { id: 'turn', flood: true, hero: { fact: g, note: `{${ga}} to {${gb}}` }, lines: [`But it isn't everyone. Split it by {${d.column(f.split)}}.`, `{${g}} went from {${ga}} to {${gb}}.`, `${others}: {${ra}}, then {${rb}}.`], chart: { type: 'lines', a: 0, b: 'rest', names: [g, ''] } },
    {
      id: 'who',
      hero: d.value(share) <= 1.02 ? { fact: share, note: `of the ${rose ? 'rise' : 'fall'} is {${g}}` } : { fact: own, note: `{${g}} alone, against {${whole}} in total` },
      lines:
        d.value(share) <= 1.02
          ? [`An average ${d.grain} ${rose ? 'gained' : 'lost'} {${whole}} in all.`, `{${g}} makes up {${share}} of that.`]
          : [`An average ${d.grain} ${rose ? 'gained' : 'lost'} {${whole}} in all.`, `{${g}} alone ${rose ? 'gained' : 'lost'} {${own}}. Without it, the total would have ${rose ? 'fallen' : 'risen'}.`],
      chart: { type: 'time', marks: [], hero: 0 },
    },
    { id: 'check', hero: { text: 'Does it hold?', note: `without {${d.period(odd)}}` }, lines: [`Could it rest on a single ${d.grain}?`, `Take out {${d.period(odd)}}, the ${rose ? 'best' : 'worst'} one for {${g}}.`, `At the end it still averages {${without}}, against {${ga}} at the start.`], chart: { type: 'time', marks: [], hero: 0, removed: [odd] } },
    d.next({ period: last, split: f.split, group: f.group }, rose ? 'Then ask how long the total can lean on it.' : 'Then ask how long the total can take it.'),
  ];
}

function offsetStory(d: Director, f: Of<'offset'>): Beat[] {
  const w = f.window;
  const last = d.n - 1;
  const [a, b]: [number, number][] = [[0, w - 1], [last - w + 1, last]];
  d.setCast(f.split, [f.riser, f.faller]);
  const [r, l] = [d.group(f.split, f.riser), d.group(f.split, f.faller)];
  const [A, B] = [d.average(...a!), d.average(...b!)];
  const pick = (group: number) => [d.average(...a!, { split: f.split, group }), d.average(...b!, { split: f.split, group })] as const;
  const [[ra, rb], [la, lb]] = [pick(f.riser), pick(f.faller)];
  const [gain, loss] = [d.diff(ra, rb), d.diff(la, lb)];
  return [
    { id: 'pattern', hero: { fact: B, note: `an average ${d.grain} at the end` }, lines: [`At first glance, nothing much happens.`, `An average ${d.grain} comes to {${A}} at the start and {${B}} at the end.`], chart: { type: 'time', marks: [], levels: [{ from: a![0], to: a![1], y: d.value(A), fact: A }, { from: b![0], to: b![1], y: d.value(B), fact: B }], drawOn: true } },
    { id: 'turn', flood: true, hero: { fact: gain, note: `gained by {${r}} in an average ${d.grain}` }, lines: [`Underneath, a lot does. Split it by {${d.column(f.split)}}.`, `{${r}} climbs from {${ra}} to {${rb}}.`, `{${l}} falls from {${la}} to {${lb}}.`], chart: { type: 'lines', a: 0, b: 1, names: [r, l] } },
    { id: 'who', hero: { fact: loss, note: `lost by {${l}} in an average ${d.grain}` }, lines: [`They nearly cancel out.`, `{${r}} gains {${gain}} in an average ${d.grain}. {${l}} loses {${loss}}.`, `The total hides both.`], chart: { type: 'piles', hero: 0, value: rb, sizes: d.endSizes(b!) } },
    crossCheck(d, f.split, f.riser, a!, b!, ra, rb),
    d.next({ period: last, split: f.split, group: f.faller }, `Then ask what the total looks like when the climb stops.`),
  ];
}

function crossCheck(d: Director, split: number, group: number, _a: [number, number], b: [number, number], start: string, _end: string): Beat {
  const g = d.group(split, group);
  const { of } = d.model.splits[split]!;
  const own = seriesOf(d.model, (r) => of[r] === group);
  let odd = b[0];
  for (let i = b[0]; i <= b[1]; i++) if ((own[i] ?? -Infinity) > (own[odd] ?? -Infinity)) odd = i;
  const without = d.average(...b, { split, group }, odd);
  return { id: 'check', hero: { text: 'Does it hold?', note: `without {${d.period(odd)}}` }, lines: [`Could it rest on a single ${d.grain}?`, `Take out {${d.period(odd)}}, the best one for {${g}}.`, `It still averages {${without}} at the end, against {${start}} at the start.`], chart: { type: 'time', marks: [], removed: [odd], hero: 0 } };
}

function crossoverStory(d: Director, f: Of<'crossover'>): Beat[] {
  const w = f.window;
  const last = d.n - 1;
  const [a, b]: [number, number][] = [[0, w - 1], [last - w + 1, last]];
  d.setCast(f.split, [f.riser, f.leader]);
  const [r, l] = [d.group(f.split, f.riser), d.group(f.split, f.leader)];
  const pick = (group: number) => [d.average(...a!, { split: f.split, group }), d.average(...b!, { split: f.split, group })] as const;
  const [[ra, rb], [la, lb]] = [pick(f.riser), pick(f.leader)];
  const since = d.tally('since', Array.from({ length: d.n - f.at }, (_, k) => f.at + k), `Every ${d.grain} from ${d.model.time!.labels[f.at]} on.`);
  const ahead = d.tally('ahead', f.held, `The ${d.grain}s since then in which ${d.text(r)} is above ${d.text(l)}.`);
  const [dr, dl] = [d.diff(ra, rb), d.diff(la, lb)];
  const fell = d.value(lb) < d.value(la);
  const rose = d.value(rb) > d.value(ra);
  return [
    { id: 'pattern', hero: { fact: l, note: `{${la}} in an average ${d.grain}` }, lines: [`Split it by {${d.column(f.split)}}, and at first {${l}} leads.`, `Early on it averages {${la}} a ${d.grain}. {${r}} averages {${ra}}.`], chart: { type: 'lines', a: 0, b: 1, names: [r, l], until: f.at - 1 } },
    { id: 'turn', flood: true, hero: { fact: r, note: `in front since {${d.period(f.at)}}` }, lines: [`Then, in {${d.period(f.at)}}, {${r}} goes past.`, `At the end it averages {${rb}}, and {${l}} averages {${lb}}.`], chart: { type: 'lines', a: 0, b: 1, names: [r, l], mark: f.at } },
    { id: 'who', hero: { fact: dr, note: `${rose ? 'gained' : 'lost'} by {${r}} in an average ${d.grain}` }, lines: [`Which of them moved?`, `{${r}} ${rose ? 'gained' : 'lost'} {${dr}} in an average ${d.grain}, and ends at {${rb}}.`, `{${l}} ${fell ? 'lost' : 'gained'} {${dl}}.`], chart: { type: 'piles', hero: 0, value: rb, sizes: d.endSizes(b!) } },
    { id: 'check', hero: { fact: ahead, note: `of {${since}} ${d.grain}s since, still in front` }, lines: [`Did it stay in front?`, `{${r}} is ahead in {${ahead}} of the {${since}} ${d.grain}s from {${d.period(f.at)}} on.`], chart: { type: 'lines', a: 0, b: 1, names: [r, l], mark: f.at } },
    { ...d.next({ period: f.at, split: f.split, group: f.leader }, `Then ask what {${l}} looked like in the ${d.grain}s just before.`), chart: { type: 'lines', a: 0, b: 1, names: [r, l], mark: f.at } },
  ];
}

/** What the dots stand for: the amount, or the rows when amounts can't be stacked. */
const sizeOf = (d: Director, rows: number[]) => (d.stacked() ? rows.reduce((s, r) => s + d.model.value[r]!, 0) : rows.length);

function seasonStory(d: Director, f: Of<'season'>): Beat[] {
  const { model } = d;
  const quarter = model.time!.grain === 'quarter';
  const slotOf = (p: number) => {
    const m = fromDay(model.time!.starts[p]!).getUTCMonth();
    return quarter ? Math.floor(m / 3) : m;
  };
  const name = (k: number) => (quarter ? `Q${k + 1}` : MONTH_NAMES[k]!);
  const low = f.index.indexOf(Math.min(...f.index));
  const slot = (k: number) => {
    const ps = d.series.flatMap((v, p) => (v !== null && slotOf(p) === k ? [p] : []));
    const rows = ps.flatMap((p) => d.span(p, p));
    return { ps, rows, label: d.label(`s${k}`, name(k), rows, `Every ${name(k)} in the file, ${countOf(rows.length, model.noun)}.`) };
  };
  const typical = (id: string, ps: number[], what: string) => {
    const rows = ps.flatMap((p) => d.span(p, p));
    return model.agg === 'mean' ? d.book.add(id, { op: 'mean' }, rows, `The average over ${what}.`) : d.book.add(id, { op: 'per', n: ps.length }, rows, `Added up over ${what}, then divided by ${ps.length}.`);
  };
  const [top, bottom] = [slot(f.peak), slot(low)];
  const others = d.series.flatMap((v, p) => (v !== null && slotOf(p) !== f.peak ? [p] : []));
  const vTop = typical('top', top.ps, `${countOf(top.ps.length, name(f.peak))}`);
  const vRest = typical('rest', others, 'every other one');
  const vLow = typical('low', bottom.ps, `${countOf(bottom.ps.length, name(low))}`);
  const chg = d.change(vRest, vTop);
  // Raw figures, not the smoothed ones the search used, so anyone can check them.
  const topYears = f.years.filter((yr) => {
    const inYear = d.series.flatMap((v, p) => (v !== null && fromDay(model.time!.starts[p]!).getUTCFullYear() === yr ? [p] : []));
    return slotOf(inYear.reduce((m, p) => (d.series[p]! > d.series[m]! ? p : m), inYear[0]!)) === f.peak;
  });
  const inYears = (years: number[]) => d.all.filter((r) => years.includes(fromDay(model.time!.starts[model.period[r]!]!).getUTCFullYear()));
  const full = d.book.add('years', { op: 'distinct', by: 'year' }, inYears(f.years), 'Full years in the file.');
  const yes = d.book.add('topyears', { op: 'distinct', by: 'year' }, inYears(topYears), `Full years whose highest ${d.grain} is ${name(f.peak)}.`);
  const best = top.ps.reduce((m, p) => (d.series[p]! > d.series[m]! ? p : m), top.ps[0]!);
  const left = typical('top_left', top.ps.filter((p) => p !== best), `every ${name(f.peak)} but the biggest`);
  const chart: Chart = { type: 'season', peak: f.peak, values: f.index, weights: f.index.map((_, k) => sizeOf(d, d.all.filter((r) => slotOf(model.period[r]!) === k))), labels: f.index.map((_, k) => (quarter ? name(k) : name(k).slice(0, 3))), peakFact: top.label };
  return [
    { id: 'pattern', hero: { fact: d.at(d.best()), note: `the highest, in {${d.period(d.best())}}` }, lines: [`It goes up and down, over and over.`, `The highest ${d.grain} is {${d.period(d.best())}}, at {${d.at(d.best())}}. The lowest is {${d.period(d.best(0, d.n - 1, true))}}, at {${d.at(d.best(0, d.n - 1, true))}}.`], chart: { type: 'time', marks: top.ps.map((i) => ({ i })), drawOn: true } },
    { id: 'turn', flood: true, hero: { fact: top.label, note: `{${chg}} above the other ${d.grain}s` }, lines: [`Now fold the years on top of each other.`, `The same ${d.grain} keeps coming out on top: {${top.label}}.`, `It averages {${vTop}}. The others average {${vRest}}.`], chart },
    { id: 'who', hero: { fact: bottom.label, note: `the quiet one, at {${vLow}}` }, lines: [`There is a quiet side too.`, `{${bottom.label}} averages {${vLow}}.`], chart: { ...chart, peak: low, peakFact: bottom.label } },
    { id: 'check', hero: topYears.length ? { fact: yes, note: `of {${full}} full years` } : { text: 'Does it hold?', note: `without {${d.period(best)}}` }, lines: [`Could it be a single good year?`, ...(topYears.length ? [`{${top.label}} is the highest ${d.grain} in {${yes}} of {${full}} full years.`] : []), `Take out the biggest, {${d.period(best)}}, and it still averages {${left}}.`], chart: { type: 'time', marks: top.ps.filter((p) => p !== best).map((i) => ({ i })), removed: [best] } },
    d.next({ period: top.ps[top.ps.length - 1]! }, `Then compare it with the {${top.label}} before it, not with the ${d.grain} before.`),
  ];
}

function weekdayStory(d: Director, f: Of<'weekday'>): Beat[] {
  const { model } = d;
  const day = model.day!;
  const wd = (r: number) => (fromDay(day[r]!).getUTCDay() + 6) % 7;
  const seen = f.index.map((v, k) => ({ v, k })).filter(({ v }) => v > 0);
  // The other end of the week, for the scene after the turn.
  const other = seen.reduce((m, x) => ((f.up ? x.v < m.v : x.v > m.v) ? x : m)).k;
  const typical = (id: string, rows: number[], what: string) => {
    const days = new Set(rows.map((r) => day[r]!)).size;
    return model.agg === 'mean' ? d.book.add(id, { op: 'mean' }, rows, `The average over ${what}.`) : d.book.add(id, { op: 'per', n: days }, rows, `Added up over ${what}, then divided by ${countOf(days, 'day')}.`);
  };
  const on = (k: number) => d.all.filter((r) => wd(r) === k);
  const label = (k: number) => d.label(`w${k}`, WEEKDAY_NAMES[k]!, on(k), `Every ${WEEKDAY_NAMES[k]} in the file.`);
  const [odd, end] = [label(f.day), label(other)];
  const vOdd = typical('odd', on(f.day), `every ${WEEKDAY_NAMES[f.day]}`);
  const vRest = typical('rest', d.all.filter((r) => wd(r) !== f.day), 'every other day');
  const vEnd = typical('end', on(other), `every ${WEEKDAY_NAMES[other]}`);
  const chg = d.change(vRest, vOdd);
  const days = [...new Set(day)].sort((x, y) => x - y);
  const middle = days[days.length >> 1]!;
  const parts = [typical('early', on(f.day).filter((r) => day[r]! < middle), `the ${WEEKDAY_NAMES[f.day]}s in the first part of the file`), typical('late', on(f.day).filter((r) => day[r]! >= middle), `the ${WEEKDAY_NAMES[f.day]}s in the last part of the file`)];
  const chart: Chart = { type: 'season', peak: f.day, values: f.index, weights: f.index.map((_, k) => sizeOf(d, on(k))), labels: WEEKDAY_NAMES.map((x) => x.slice(0, 3)), peakFact: odd };
  const avg = d.average(0, d.n - 1);
  const count = d.book.add('next', { op: 'count' }, on(f.day), `Every ${model.noun} dated on a ${WEEKDAY_NAMES[f.day]}.`);
  const [word, side] = f.up ? ['above', 'busiest'] : ['below', 'quietest'];
  return [
    { id: 'pattern', hero: { fact: avg, note: `an average ${d.grain}` }, lines: [`${d.grain === 'day' ? 'Day by day' : `Seen ${d.grain} by ${d.grain}`}, it looks like noise.`, `An average ${d.grain} comes to {${avg}}.`], chart: { type: 'time', marks: [], levels: [{ from: 0, to: d.n - 1, y: d.value(avg), fact: avg }], drawOn: true } },
    { id: 'turn', flood: true, hero: { fact: odd, note: `{${chg}} ${word} the other days` }, lines: [`Now stack the days of the week.`, `{${odd}} ${f.up ? 'stands above' : 'sits below'} the rest.`, `It averages {${vOdd}}. The other days average {${vRest}}.`], chart },
    { id: 'who', hero: { fact: end, note: `at {${vEnd}}` }, lines: [`At the other end of the scale is {${end}}.`, `It averages {${vEnd}}.`], chart: { ...chart, peak: other, peakFact: end } },
    { id: 'check', hero: { text: 'Does it hold?', note: `early and late in the file` }, lines: [`Could it be a few odd days?`, `Early in the file, an average {${odd}} comes to {${parts[0]}}. Late in the file, {${parts[1]}}.`, `It is the ${side} day both times.`], chart },
    { id: 'next', hero: { text: 'Look here next', note: `{${odd}}, {${count}} ${model.noun}s` }, lines: [`Look next at {${odd}} on its own: {${count}} ${model.noun}s to read.`, `Then ask what the other days ${f.up ? 'are missing' : 'have that it lacks'}.`, LAST], chart },
  ];
}

function dominantStory(d: Director, f: Of<'dominant'>): Beat[] {
  const { model, book } = d;
  const s = model.splits[f.split]!;
  d.setCast(f.split, [f.group]);
  const known = d.all.filter((r) => s.of[r]! >= 0);
  const g = d.group(f.split, f.group);
  const col = d.column(f.split);
  const count = book.add('groups', { op: 'distinct', by: 'group', split: f.split }, known, `Different names in the ${s.name} column.`);
  const sumOf = (id: string, rows: number[], what: string) => book.add(id, { op: 'sum' }, rows, `${model.agg === 'count' ? 'Rows' : model.measure.name} added up where ${what}.`);
  const own = d.inGroup(d.all, f.split, f.group);
  const all = sumOf('known', known, `${s.name} is filled in`);
  const mine = sumOf('mine', own, `${s.name} is ${s.names[f.group]}`);
  const share = book.add('share', { op: 'share', a: mine, b: all }, known, `${d.text(mine)} out of ${d.text(all)}.`);
  const next = s.names.map((_, k) => k).filter((k) => k !== f.group).map((k) => ({ k, v: d.inGroup(d.all, f.split, k).reduce((t, r) => t + model.value[r]!, 0) })).sort((a, b) => b.v - a.v)[0]!.k;
  const n = d.group(f.split, next);
  const second = sumOf('second', d.inGroup(d.all, f.split, next), `${s.name} is ${s.names[next]}`);
  const share2 = book.add('share2', { op: 'share', a: second, b: all }, known, `${d.text(second)} out of ${d.text(all)}.`);
  const times = book.add('times', { op: 'times', a: mine, b: second }, [...book.rowsOf(mine), ...book.rowsOf(second)], `${d.text(mine)} divided by ${d.text(second)}.`);
  const top = own.reduce((m, r) => (model.value[r]! > model.value[m]! ? r : m), own[0]!);
  const big = book.add('big', { op: 'sum' }, [top], `The biggest single row for ${s.names[f.group]}.`);
  const less = sumOf('mine_less', own.filter((r) => r !== top), `${s.name} is ${s.names[f.group]}, leaving out its biggest row`);
  const lessAll = sumOf('known_less', known.filter((r) => r !== top), `${s.name} is filled in, leaving out that row`);
  const left = book.add('left', { op: 'share', a: less, b: lessAll }, known.filter((r) => r !== top), `${d.text(less)} out of ${d.text(lessAll)}.`);
  const seatNext = Math.max(0, d.seat(next));
  return [
    { id: 'pattern', hero: { fact: count, note: `under {${col}}` }, lines: [`The {${col}} column holds {${count}} different names.`, `Shared out evenly, none of them would stand out.`], chart: { type: 'field' } },
    { id: 'turn', flood: true, hero: { fact: share, note: `is {${g}}` }, lines: [`They don't.`, `{${g}} holds {${share}} of it: {${mine}} out of {${all}}.`], chart: { type: 'piles', hero: 0, value: share } },
    { id: 'who', hero: { fact: times, note: `the next one, {${n}}` }, lines: [`Next comes {${n}}, with {${share2}}.`, `So {${g}} is {${times}} the size of the runner-up.`], chart: { type: 'piles', hero: seatNext, value: share2 } },
    { id: 'check', hero: { fact: left, note: `is still {${g}} without its biggest row` }, lines: [`Could it rest on a single big row?`, model.agg === 'count' ? `No. These are rows, and each counts the same.` : `Its biggest is {${big}}. Take that out, and {${g}} still holds {${left}}.`], chart: { type: 'piles', hero: 0, value: left } },
    d.next({ split: f.split, group: f.group }, `Then ask what happens to the rest of the file if {${g}} has a bad ${model.time ? d.grain : 'year'}.`),
  ];
}

function gapStory(d: Director, f: Of<'gap'>): Beat[] {
  const { model, book } = d;
  const s = model.splits[f.split]!;
  d.setCast(f.split, [f.group]);
  const known = d.all.filter((r) => s.of[r]! >= 0);
  const [own, rest] = [d.inGroup(known, f.split, f.group), d.inGroup(known, f.split, f.group, true)];
  const g = d.group(f.split, f.group);
  const col = d.column(f.split);
  const name = s.names[f.group];
  const avg = (id: string, rows: number[], what: string) => book.add(id, { op: 'mean' }, rows, `The average of ${model.measure.name} over ${countOf(rows.length, model.noun)} where ${what}.`);
  const mid = (id: string, rows: number[], what: string) => book.add(id, { op: 'median' }, rows, `The middle value of ${model.measure.name} where ${what}.`);
  const [a, b, all] = [avg('own', own, `${s.name} is ${name}`), avg('others', rest, `${s.name} is not ${name}`), avg('known', known, `${s.name} is filled in`)];
  const [ma, mb] = [mid('own_mid', own, `${s.name} is ${name}`), mid('others_mid', rest, `${s.name} is not ${name}`)];
  const chg = d.change(b, a);
  const word = f.up ? 'above' : 'below';
  const count = book.add('groups', { op: 'distinct', by: 'group', split: f.split }, known, `Different names in the ${s.name} column.`);
  const n = book.add('own_rows', { op: 'count' }, own, `Rows where ${s.name} is ${name}.`);
  return [
    { id: 'pattern', hero: { fact: all, note: `on average` }, lines: [`On average, it sits at {${all}}.`, `The {${col}} column splits it into {${count}} groups.`], chart: { type: 'field' } },
    { id: 'turn', flood: true, hero: { fact: chg, note: `${word} the rest: {${g}}` }, lines: [`One of them stands apart: {${g}}.`, `It averages {${a}}. All the others average {${b}}.`, `That is {${chg}} ${word}.`], chart: { type: 'piles', hero: 0, value: a } },
    { id: 'who', hero: { fact: n, note: `${model.noun}s for {${g}}` }, lines: [`This isn't a handful of rows.`, `{${g}} has {${n}} of them.`], chart: { type: 'piles', hero: 0, value: a } },
    { id: 'check', hero: { fact: ma, note: `the middle value for {${g}}` }, lines: [`Could a few extreme rows do this?`, `Averages can be fooled that way. Middle values can't.`, `The middle value is {${ma}} for {${g}}, and {${mb}} for the rest.`], chart: { type: 'piles', hero: 0, value: ma } },
    d.next({ split: f.split, group: f.group }, `Then set them beside the same number from anywhere else.`),
  ];
}

function noStory(d: Director, looked: Looked[]): Beat[] {
  const { model } = d;
  const items = looked.filter((l) => l.verdict !== 'not-possible').slice(0, 6).map((l) => ({ text: l.label, found: false }));
  const beats: Beat[] = [];
  if (model.time) {
    const [hi, lo] = [d.best(), d.best(0, d.n - 1, true)];
    const avg = d.average(0, d.n - 1);
    beats.push({ id: 'pattern', hero: { fact: avg, note: `an average ${d.grain}` }, lines: [`It moves between {${d.at(lo)}} and {${d.at(hi)}}.`, `An average ${d.grain} comes to {${avg}}.`], chart: { type: 'time', marks: [{ i: hi, label: d.period(hi), value: d.at(hi) }, { i: lo, label: d.period(lo), value: d.at(lo) }], drawOn: true } });
  } else if (model.splits.length) {
    d.setCast(0, [0]);
    const s = model.splits[0]!;
    const count = d.book.add('groups', { op: 'distinct', by: 'group', split: 0 }, d.all.filter((r) => s.of[r]! >= 0), `Different names in the ${s.name} column.`);
    beats.push({ id: 'pattern', hero: { fact: count, note: `under {${d.column(0)}}` }, lines: [`The {${d.column(0)}} column splits it into {${count}} groups.`, `None of them stands clearly apart.`], chart: { type: 'piles', hero: -1 } });
  }
  if (items.length) beats.push({ id: 'turn', hero: { text: 'Nothing held up', note: 'after looking for all of these' }, lines: [`Here is what was looked for.`, `Nothing was big enough and steady enough to tell.`], chart: { type: 'checklist', items } });
  const missing = !model.time ? 'a date column' : !model.splits.length ? 'a column to split the rows by' : 'a longer stretch of time';
  beats.push({
    id: 'next',
    hero: { text: 'No story here', note: 'and that is worth knowing' },
    lines: [`So there is no story in this file, and it would be wrong to make one up.`, `If you expected one, ${missing} might bring it out.`],
    chart: model.time ? { type: 'time', marks: [] } : { type: 'field' },
  });
  return beats;
}

// ── Choosing, timing and packing ────────────────────────────────────────────

const LABELS: Record<Kind, string> = {
  turn: 'A change of direction',
  bend: 'A line that starts or stops moving',
  step: 'A sudden new level',
  trend: 'A steady climb or fall',
  spike: 'One period far from the others',
  driver: 'One group behind the change',
  offset: 'Groups that cancel each other out',
  crossover: 'Groups trading places at the top',
  season: 'A season that comes back each year',
  weekday: 'A day of the week that stands out',
  dominant: 'One group holding most of it',
  gap: 'One group far from the average',
};
/** Kinds worth listing as looked for, even when there was no trace of them. */
const ALWAYS: Kind[] = ['turn', 'step', 'spike', 'trend', 'season', 'driver', 'crossover', 'dominant'];

/** A finding has to be this strong to carry a film; a weaker one is only listed. */
const ENOUGH = 0.25;

const idOf = (f: Finding): string => ('split' in f ? `${f.kind} ${f.split}` : f.kind);

export function lookedFor(model: Model, { findings, impossible }: Search, lead?: Finding): Looked[] {
  const out: Looked[] = [];
  const nameOf = (f: Finding) => {
    if (!('split' in f)) return LABELS[f.kind];
    const s = model.splits[f.split]!;
    return `${LABELS[f.kind]} (${s.name})`;
  };
  for (const f of findings) out.push({ id: idOf(f), kind: f.kind, label: nameOf(f), verdict: f === lead ? 'lead' : f.passed && f.score >= ENOUGH ? 'held' : 'weak', why: f.passed && f.score < ENOUGH ? 'It holds up, but it is too small to carry a film.' : f.why });
  for (const { kind, why } of impossible) out.push({ id: kind, kind, label: LABELS[kind], verdict: 'not-possible', why });
  for (const kind of ALWAYS) {
    if (out.some((l) => l.kind === kind)) continue;
    if (kind === 'dominant' && model.agg === 'mean') continue;
    if (kind === 'driver' && model.agg === 'mean') continue;
    out.push({ id: kind, kind, label: LABELS[kind], verdict: 'weak', why: 'No sign of it.' });
  }
  const rank = { lead: 0, held: 1, weak: 2, 'not-possible': 3 };
  return out.sort((a, b) => rank[a.verdict] - rank[b.verdict]);
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Turns beats into timed scenes, about a minute in all. */
function schedule(beats: Beat[], book: FactBook): { scenes: Scene[]; dur: number } {
  const LEAD = 1.2;
  const TAIL = 0.6;
  const drafts = beats.map((beat) => {
    const lines = beat.lines.map((l) => toSegments(l, book.facts));
    return { beat, lines, durs: lines.map((l) => Math.max(2, wordsIn(speechOf(l, book.facts)) / 2.9 + 0.5)) };
  });
  const spoken = drafts.reduce((s, d) => s + d.durs.reduce((a, b) => a + b, 0), 0);
  const fixed = drafts.length * (LEAD + TAIL);
  // Six scenes should land near a minute; a shorter film may stay short.
  const least = beats.length >= 6 ? 54 : 0;
  const stretchBy = Math.min(1.35, Math.max(least > 0 ? (least - fixed) / spoken : 1, spoken + fixed > 64 ? Math.max(0.85, (64 - fixed) / spoken) : 1));
  let start = 0;
  const scenes = drafts.map(({ beat, lines, durs }): Scene => {
    let at = LEAD;
    const timed = lines.map((segments, i): Line => {
      const line = { segments, at: round(at), dur: round(durs[i]! * stretchBy) };
      at += durs[i]! * stretchBy;
      return line;
    });
    const hero = beat.hero && { ...(beat.hero.fact !== undefined && { fact: beat.hero.fact }), ...(beat.hero.text !== undefined && { text: beat.hero.text }), note: toSegments(beat.hero.note, book.facts) };
    const scene: Scene = { id: beat.id, start: round(start), dur: round(at + TAIL), lines: timed, chart: beat.chart, ...(hero && { hero }), ...(beat.flood && { flood: true }) };
    start += scene.dur;
    return scene;
  });
  return { scenes, dur: round(start) };
}
const round = (x: number) => Math.round(x * 100) / 100;

export interface Told {
  film: Film;
  looked: Looked[];
  book: FactBook;
  lead?: Finding;
}

/** Picks the lead finding (or the one asked for) and tells it. */
export function tell(model: Model, fileName: string, want?: string): Told {
  const found = search(model);
  const strong = found.findings.filter((f) => f.passed && f.score >= ENOUGH);
  const lead = (want ? (strong.find((f) => idOf(f) === want) ?? strong.find((f) => f.kind === want)) : undefined) ?? strong[0];
  const looked = lookedFor(model, found, lead);
  const seasonal = found.findings.some((f) => f.kind === 'season' && f.passed);
  const d = new Director(model, titleOf(fileName), seasonal);

  let beats: Beat[];
  switch (lead?.kind) {
    case undefined:
      beats = noStory(d, looked);
      break;
    case 'turn':
    case 'bend':
    case 'step':
    case 'trend':
      beats = shapeStory(d, lead as Of<'turn'>);
      break;
    case 'spike':
      beats = spikeStory(d, lead);
      break;
    case 'driver':
      beats = driverStory(d, lead);
      break;
    case 'offset':
      beats = offsetStory(d, lead);
      break;
    case 'crossover':
      beats = crossoverStory(d, lead);
      break;
    case 'season':
      beats = seasonStory(d, lead);
      break;
    case 'weekday':
      beats = weekdayStory(d, lead);
      break;
    case 'dominant':
      beats = dominantStory(d, lead);
      break;
    case 'gap':
      beats = gapStory(d, lead);
      break;
  }
  beats.unshift(d.opening());
  const { scenes, dur } = schedule(beats, d.book);

  // Only what the film says goes with it.
  const used = new Set<string>();
  const use = (segments: Segment[]) => segments.forEach((s) => 'f' in s && used.add(s.f));
  for (const scene of scenes) {
    scene.lines.forEach((l) => use(l.segments));
    if (scene.hero) {
      if (scene.hero.fact) used.add(scene.hero.fact);
      use(scene.hero.note);
    }
    const c = scene.chart;
    if (c.type === 'time') {
      c.marks.forEach((m) => [m.label, m.value].forEach((id) => id && used.add(id)));
      c.levels?.forEach((l) => used.add(l.fact));
    }
    if (c.type === 'lines') c.names.forEach((id) => id && used.add(id));
    if (c.type === 'piles' && c.value) used.add(c.value);
    if (c.type === 'season') used.add(c.peakFact);
  }
  const { time } = model;
  const film: Film = {
    title: titleOf(fileName),
    story: lead?.kind ?? 'none',
    dur,
    scenes,
    facts: Object.fromEntries(Object.entries(d.book.facts).filter(([id]) => used.has(id))),
    series: time ? d.series : [],
    periodLabels: time ? time.short.map((s) => cleanLabel(s)) : [],
    groups: d.groups(),
    dots: d.dots(),
    stacked: d.stacked(),
  };
  return { film, looked, book: d.book, ...(lead && { lead }) };
}
