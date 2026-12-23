// Acceptance tests for change 0016: every number comes from rows. Rows 1 to 4 of spec.md.
import { describe, expect, it } from 'vitest';
import { Desk } from '../../../src/film/desk';
import { slipIn, toSegments } from '../../../src/film/facts';
import { parseCsv } from '../../../src/table/csv';
import { DEV } from '../../film/dev-sets';
import { HELD_OUT_2 } from '../../film/held-out-sets-2';
import { filmOf } from '../../film/judge';
import type { Fact } from '../../../src/film/types';

const FILMS = [...DEV, ...HELD_OUT_2].map((set) => ({ name: set.name, text: set.make(2) }));
const amount = (cell: string) => Number(cell.replace(/[^\d.-]/g, ''));

describe('facts', () => {
  it.each(FILMS)('$name: every number can be worked out again from the rows it names', ({ name, text }) => {
    const { film, model, book } = filmOf(text, `${name}.csv`);
    const lines = parseCsv(text, ',');
    const column = model.measure.column;
    // Straight from the file's own text, by row number, without the code that made the fact.
    const again = (id: string): number => {
      const { op } = book.facts[id] as Fact;
      const rows = Array.from(book.rowsOf(id), (r) => lines[model.line[r]!]!);
      const values = () => rows.map((r) => (column < 0 ? 1 : amount(r[column]!)));
      const sum = () => values().reduce((a, b) => a + b, 0);
      switch (op.op) {
        case 'count': return rows.length;
        case 'sum': return sum();
        case 'mean': return sum() / rows.length;
        case 'per': return sum() / op.n;
        case 'countPer': return rows.length / op.n;
        case 'share': case 'times': return again(op.a) / again(op.b);
        case 'change': return (again(op.b) - again(op.a)) / Math.abs(again(op.a));
        case 'diff': return again(op.b) - again(op.a);
        case 'shareOfChange': return (again(op.b) - again(op.a)) / (again(op.d) - again(op.c));
        case 'rowNumber': return model.line[book.rowsOf(id)[0]!]! + 1;
        case 'median': {
          const s = values().sort((a, b) => a - b);
          return s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
        }
        default: return NaN; // medianPeriod and distinct are covered below; labels hold no number
      }
    };
    let checked = 0;
    for (const fact of Object.values(film.facts)) {
      expect(fact.rowCount, fact.id).toBeGreaterThan(0);
      expect(fact.how.length).toBeGreaterThan(10);
      const value = again(fact.id);
      if (Number.isNaN(value)) continue;
      checked++;
      expect(Math.abs(value - fact.value!), `${fact.id}: ${fact.how}`).toBeLessThanOrEqual(Math.abs(value) * 1e-9 + 1e-9);
    }
    expect(checked).toBeGreaterThan(2);
  });

  it.each(FILMS)('$name: the rows are the ones the explanation says', ({ name, text }) => {
    const { film, model, book } = filmOf(text, `${name}.csv`);
    const lines = parseCsv(text, ',');
    let checked = 0;
    for (const fact of Object.values(film.facts)) {
      const said = / where (.+?) is (not )?(.+?)(?:,|\.$|, then)/.exec(fact.how);
      if (!said || ['filled in'].includes(said[3]!)) continue;
      const split = model.splits.find((s) => s.name === said[1])!;
      const column = model.header.findIndex((h) => h.replace(/_/g, ' ') === split.name);
      const cells = new Set(Array.from(book.rowsOf(fact.id), (r) => lines[model.line[r]!]![column]!));
      if (said[2]) expect([...cells], fact.how).not.toContain(said[3]);
      else expect([...cells], fact.how).toEqual([said[3]]);
      checked++;
    }
    if (['driver', 'crossover', 'offset', 'dominant', 'gap'].includes(film.story)) expect(checked).toBeGreaterThan(0);
  });

  it('counts "in 3 of 3 years" and "10 of 10 months" from the rows too', () => {
    const { film, book, model } = filmOf(DEV.find((s) => s.name === 'new-leader')!.make(1));
    for (const id of ['since', 'ahead']) {
      const months = new Set(Array.from(book.rowsOf(id), (r) => parseCsv(DEV.find((s) => s.name === 'new-leader')!.make(1))[model.line[r]!]![0]));
      expect(film.facts[id]!.value).toBe(months.size);
    }
  });

  it('shows the rows themselves, with their row numbers, and saves them unchanged', () => {
    const text = DEV.find((s) => s.name === 'one-wild-row')!.make(1);
    const desk = new Desk();
    const result = desk.open('x.csv', new TextEncoder().encode(text));
    if (typeof result === 'string') throw new Error(result);
    const { rows } = desk.rows('row');
    expect(rows).toHaveLength(1);
    const line = text.split('\n')[rows[0]!.row - 1]!;
    expect(line.split(',')).toEqual(rows[0]!.cells);
    expect(String(rows[0]!.row)).toBe(result.film.facts.row!.text);
    expect(desk.csv('row').trim().split('\r\n')[1]).toBe(`${rows[0]!.row},${line}`);
  });
});

describe('the words', () => {
  it.each(FILMS)('$name: no number outside a fact, and never why', ({ name, text }) => {
    const { film } = filmOf(text, `${name}.csv`);
    for (const scene of film.scenes) {
      const said = [...scene.lines.flatMap((l) => l.segments), ...(scene.hero?.note ?? [])];
      for (const s of said) if ('t' in s) expect(slipIn(s.t)).toBeUndefined();
      if (scene.hero?.text) expect(slipIn(scene.hero.text)).toBeUndefined();
    }
  });
  it('refuses to build a line with a bare number, a claim about why, or a fact that does not exist', () => {
    expect(() => toSegments('It fell by 40%.', {})).toThrow(/may not say/);
    expect(() => toSegments('It doubled.', {})).toThrow(/may not say/);
    expect(() => toSegments('It fell because of rain.', {})).toThrow(/may not say/);
    expect(() => toSegments('It fell by {nothing}.', {})).toThrow(/No fact/);
  });
});
