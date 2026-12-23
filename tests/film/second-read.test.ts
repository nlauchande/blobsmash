// Files a second reader made up to get a wrong number or a false story out of the film.
// Each test failed before the fix it came with.
import { describe, expect, it } from 'vitest';
import { filmOf, modelOf, scriptOf } from './judge';
import { makePainter } from '../../src/film/paint';
import { tell } from '../../src/film/story';
import type { Film } from '../../src/film/types';
import { showShare } from '../../src/film/values';
import { csv, iso, rng } from './make';
import { Recorder } from './recorder';

const said = (text: string) => scriptOf(filmOf(text).film).join('\n');
const months = (n: number, row: (i: number) => (string | number)[][]) => Array.from({ length: n }, (_, i) => row(i).map((r) => [iso(2023, i), ...r])).flat();

describe('numbers said wrong', () => {
  it('a small rate is not rounded to nothing, and the exact value is not the rougher one', () => {
    const { film } = filmOf(csv([['Date', 'Defect rate'], ...Array.from({ length: 300 }, (_, i) => [iso(2023, 0, 1 + i), i < 150 ? 0.000342 : 0.000521])]));
    const total = film.facts.total!;
    expect(Number(total.text)).toBeCloseTo(total.value!, 5);
    expect(total.text).not.toBe('0');
    const texts = Object.values(film.facts).filter((f) => f.op.op === 'mean');
    for (const f of texts) if (f.exact) expect(Math.abs(Number(f.exact) - f.value!)).toBeLessThanOrEqual(Math.abs(Number(f.text) - f.value!));
  });
  it('nearly all is not said as all, and next to nothing is not said as nothing', () => {
    expect(showShare(0.997)).toEqual({ text: 'more than 99%', say: 'more than 99 percent', exact: '99.7%' });
    expect(showShare(0.0004).text).toBe('less than 0.1%');
    expect([showShare(1).text, showShare(0).text, showShare(0.994).text, showShare(1.31).text]).toEqual(['100%', '0%', '99%', '131%']);
  });
});

describe('cells read wrong', () => {
  it('0,325 with a decimal comma is a third, not three hundred and twenty-five', () => {
    const rows = Array.from({ length: 300 }, (_, i) => `${iso(2023, 0, 1 + i)};0,${i < 150 ? 325 : 450}`);
    const model = modelOf(['Date;Rate', ...rows].join('\n'));
    expect(model.value[0]).toBe(0.325);
    // Beside plain points it can't be read, so it is left out and not taken for thousands.
    expect(modelOf(csv([['Date', 'Rate'], ...Array.from({ length: 60 }, (_, i) => [iso(2023, 0, 1 + 7 * i), i === 9 ? '0,325' : '0.51'])])).value).not.toContain(325);
  });
});

describe('adding up what does not add up', () => {
  it.each([['ZMW', 'USD'], ['EUR', 'XYZ']])('%s and %s in a column of their own are never added together', (most, few) => {
    const rows = Array.from({ length: 400 }, (_, i) => [iso(2023, 0, 1 + i), i >= 60 && i % 4 === 0 ? few : most, i >= 60 && i % 4 === 0 ? 65_000 : 100]);
    const model = modelOf(csv([['Date', 'Currency', 'Amount'], ...rows]));
    expect(new Set(model.value)).toEqual(new Set([100]));
    expect(model.notes.join(' ')).toMatch(/in other currencies/);
  });
});

it('one stray percent sign does not turn a column of amounts into percentages', () => {
  const model = modelOf(csv([['Date', 'Sales'], ...Array.from({ length: 400 }, (_, i) => [iso(2023, 0, 1 + i), i === 30 ? '12%' : 100 + (i % 9)])]));
  expect([model.unit, model.agg]).toEqual(['', 'sum']);
  expect(model.value).not.toContain(12);
  expect(model.notes.join(' ')).toMatch(/1 row with a percentage under Sales was left out/);
});

it('1e999 is not a number to add up', () => {
  const text = csv([['Date', 'Sales'], ...Array.from({ length: 30 }, (_, i) => [iso(2023, 0, 2 + 14 * i), i === 5 ? '1e999' : 100])]);
  expect(said(text)).not.toMatch(/∞/);
  expect(modelOf(text).notes.join(' ')).toMatch(/something other than a number/);
});

it('a file with a column per month and a bottom line with no name is not counted twice', () => {
  const header = ['Branch', ...Array.from({ length: 12 }, (_, i) => iso(2023, i).slice(0, 7))];
  const line = (k: number) => Array.from({ length: 12 }, (_, i) => k * (100 + 10 * i));
  const model = modelOf(csv([header, ['North', ...line(1)], ['South', ...line(1)], ['East', ...line(1)], ['', ...line(3)]]));
  expect(Array.from(model.value).reduce((a, b) => a + b, 0)).toBe(line(3).reduce((a, b) => a + b, 0));
  expect(model.notes.join(' ')).toMatch(/12 values already hold totals/);
});

it('a brand called Total is a brand, and real total rows still go', () => {
  const brands = (i: number): (string | number)[][] => [['Shell', 100 + (i % 3)], ['BP', 90], ['Total', 95 + 15 * i], ['Engen', 80]];
  const kept = modelOf(csv([['Month', 'Brand', 'Litres'], ...months(14, brands)]));
  expect(kept.splits[0]!.names).toContain('Total');
  expect(kept.notes.join(' ')).toMatch(/“Total” under Brand isn't the others added up, so it was kept/);
  const totals = (i: number): (string | number)[][] => [['North', 'Tea', 10 + i], ['North', 'Rusks', 5], ['North', 'Total', 15 + i], ['South', 'Tea', 7], ['South', 'Rusks', 3], ['South', 'Total', 10], ['Total', '', 25 + i]];
  expect(modelOf(csv([['Month', 'Region', 'Product', 'Sales'], ...months(14, totals)])).value).toHaveLength(56);
});

it('months without a year that run from July to June stay in that order', () => {
  const names = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  for (const order of [names, [...names].reverse()]) {
    const { model, film } = filmOf(csv([['Month', 'Sales'], ...order.map((m) => [m, 100 + 10 * names.indexOf(m)])]));
    expect([model.time!.labels[0], model.time!.labels.at(-1)]).toEqual(['July', 'June']);
    expect(film.story).toBe('trend');
  }
  const jumbled = ['Mar', 'Jan', 'Feb', 'Dec', 'Jun', 'Apr', 'May', 'Aug'];
  expect(modelOf(csv([['Month', 'Sales'], ...jumbled.map((m, i) => [m, 100 + i])])).time!.labels[0]).toBe('January');
});

it('from nothing, or from a loss, the change is an amount and not a percentage', () => {
  const zero = said(csv([['Month', 'Sales'], ...months(18, (i) => [[10 * i]])]));
  expect(zero).not.toMatch(/∞|NaN/);
  expect(zero).toMatch(/at 170 in June 2024: 170 more/);
  const loss = said(csv([['Month', 'Profit'], ...months(18, (i) => [[-100 + 15 * i]])]));
  expect(loss).toMatch(/at 155 in June 2024: 255 more/);
});

it('a percentage moves by points, not by a percentage', () => {
  const { film } = filmOf(csv([['Month', 'Team', 'Pass rate'], ...months(18, (i) => [['A', `${40 + i}%`], ['B', `${58 - i}%`]])]));
  expect(film.story).toBe('crossover');
  expect(scriptOf(film).join(' ')).toMatch(/A gained 12 points in an average month, and ends at 54.5%/);
});

it('a file whose first half is all zeros is told, not refused with an error', () => {
  const rows = Array.from({ length: 120 }, (_, i) => [iso(2023, 0, 1 + i), i < 62 ? 0 : 100 + (i % 7 === 2 ? 60 : 0)]);
  expect(() => filmOf(csv([['Date', 'Sales'], ...rows]))).not.toThrow();
});

const line = (values: number[]) => csv([['Month', 'Sales'], ...values.map((v, i) => [iso(2020, i), v])]);

describe('stories the figures on screen contradict', () => {
  it('never says it falls to a figure that is higher', () => {
    // The fitted line turns, but the last month is the highest of all.
    const { film } = filmOf(line([10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62, 56, 50, 44, 38, 32, 26, 70]));
    expect(scriptOf(film).join(' ')).not.toMatch(/it falls by/);
  });
  it('a turn or a trend goes the way its first and last figures go, in 200 rough lines', () => {
    const wrong: string[] = [];
    let told = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const n = 14 + Math.floor(r() * 30);
      const k = Math.floor(n * (0.25 + r() * 0.5));
      const wobble = 0.05 + r() * 0.25;
      const { lead, film, model } = filmOf(line(Array.from({ length: n }, (_, i) => Math.round(1000 * (0.3 + (seed % 2 ? 1 - Math.abs(i - k) / n : i / n) + wobble * r.gauss())))));
      if ((lead?.kind !== 'turn' && lead?.kind !== 'trend') || model.time!.grain !== 'month' || film.scenes.some((s) => /average month from/.test(JSON.stringify(s.hero)))) continue;
      told++;
      const v = film.series as number[];
      const middle = lead.kind === 'turn' ? (film.scenes.find((s) => s.id === 'check')!.chart as { removed: number[] }).removed[0]! : 0;
      const [a, b] = [v[middle]! - v[0]!, v.at(-1)! - v[middle]!];
      if (lead.kind === 'turn' ? a * b >= 0 || a > 0 !== lead.up : b > 0 !== lead.up) wrong.push(`${seed} ${lead.kind} ${v[0]} ${v[middle]} ${v.at(-1)}`);
    }
    expect(told).toBeGreaterThan(40);
    expect(wrong).toEqual([]);
  }, 30_000);
});

it('an odd month is odd against the whole file, not only against its neighbours', () => {
  // A loss that shrinks into a profit: the first month is the end of a line, not a month apart.
  const text = csv([['Date', 'Net'], ...[-1211, -700, -737, -617, -550, -495, -318, -234, -180, -51, 53, 192, 239, 311, 467, 426, 704, 644, 900].map((v, i) => [iso(2021, 0, 1 + i), v])]);
  expect(said(text)).not.toMatch(/Most days look alike/);
  // A jump next to quiet months, in a file where later months are higher still.
  const { looked } = filmOf(csv([['Month', 'Sales'], ...months(24, (i) => [[i === 4 ? 40 : i < 9 ? 10 + (i % 2) : 100 + (i % 3)]])]));
  expect(looked.find((l) => l.kind === 'spike')?.verdict).not.toMatch(/lead|held/);
});

it('the highest month is called that only when it is', () => {
  const step = filmOf(line([98, 28, 86, 141, 125, 121, 101, 121, 115, 81, 117, 53, 48, 45, 49, 59, 47, 54, 50, 49]));
  expect(step.film.story).toBe('step');
  expect(scriptOf(step.film).join(' ')).toMatch(/Take out February 2021, the lowest since then, and/);
  const turn = filmOf(line([34, 41, 40, 37, 48, 51, 67, 69, 66, 73, 76, 81, 104, 83, 80, 98, 79, 75, 72, 64, 50, 46, 43, 17]));
  expect(scriptOf(turn.film).join(' ')).toMatch(/Take out April 2021, where it turns\. It still climbs, then falls/);
  const plain = filmOf(csv([['Month', 'Sales'], ...months(20, (i) => [[i < 11 ? 100 + (i % 2) : i === 15 ? 30 : 50 + (i % 2)]])]));
  expect(scriptOf(plain.film).join(' ')).toMatch(/Take out April 2024, the lowest, and/);
});

describe('on a phone', () => {
  const painter = makePainter();
  const texts = (film: Film, scene: string, W: number, H: number) => {
    const s = film.scenes.find((x) => x.id === scene)!;
    const canvas = new Recorder();
    painter.draw(canvas.ctx, film, s.start + s.dur * 0.7, { W, H, dark: false, reduced: true, paused: false });
    return canvas.texts.filter((t) => t.kind === 'fill');
  };
  it('a long amount beside a bar stays on the canvas', () => {
    const { film } = filmOf(csv([['Date', 'Department', 'Price'], ...Array.from({ length: 120 }, (_, i) => [iso(2023, 0, 1 + i), ['Mpumalanga and Limpopo', 'KwaZulu-Natal interior', 'Western Cape'][i % 3]!, `CHF ${(i % 3 ? 53_000_000 : 89_500_000) + i}`])]));
    expect(film.story).toBe('gap');
    for (const [W, H] of [[720, 1080], [1280, 720]] as const) for (const t of texts(film, 'turn', W, H)) expect(t.x + t.w, t.text).toBeLessThanOrEqual(W);
  });
  it('two lines that lie low keep their names apart', () => {
    const { film } = filmOf(csv([['Month', 'Branch', 'Sales'], ...months(24, (i) => ['Kwa', 'Zulu', 'Natal'].map((g) => [g, i < 12 ? 100 : 0]))]));
    for (const [W, H] of [[720, 1080], [1280, 720]] as const) {
      const [a, b] = texts(film, 'who', W, H).filter((t) => t.weight === 700);
      expect(Math.abs(a!.y - b!.y)).toBeGreaterThan(a!.size);
    }
  });
});

it('a month pasted in twice is pointed out, as the film would call it a month apart', () => {
  const r = rng(4);
  const rows = Array.from({ length: 14 }, (_, i) => Array.from({ length: 12 }, (_, k) => [iso(2023, i, 1 + 2 * k), Math.round(8000 + 800 * r()) / 100])).flat();
  const august = rows.filter((x) => String(x[0]).startsWith('2023-08'));
  expect(modelOf(csv([['Date', 'Sales'], ...rows, ...august])).notes.join(' ')).toMatch(/12 rows are exact copies of another row, nearly all of them in August 2023/);
  expect(modelOf(csv([['Date', 'Sales'], ...rows])).notes.join(' ')).not.toMatch(/exact cop/);
  // Whole numbers repeat by themselves, a little in every month.
  const votes = Array.from({ length: 300 }, (_, i) => [iso(2023, i % 14, 1 + (i % 5)), i % 3]);
  expect(modelOf(csv([['Date', 'Votes'], ...votes])).notes.join(' ')).not.toMatch(/exact cop/);
});

it('“Tell this one” tells that one, when the same kind was found in two columns', () => {
  const rows = months(24, (i) => ['North', 'South', 'East'].flatMap((g) => ['Tea', 'Rusks', 'Jam'].map((p) => [g, p, g === 'North' && p === 'Tea' ? 100 + 25 * i : 100 + ((i * 7 + p.length) % 5)])));
  const { model, looked, lead } = filmOf(csv([['Month', 'Region', 'Product', 'Sales'], ...rows]));
  const other = looked.find((l) => l.verdict === 'held' && l.kind === lead!.kind)!;
  expect(other.label).toMatch(/\(Product\)|\(Region\)/);
  const again = tell(model, 'made-up.csv', other.id);
  expect(again.looked.find((l) => l.verdict === 'lead')!.label).toBe(other.label);
});
