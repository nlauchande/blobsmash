// Acceptance tests for change 0011: training, testing and predicting. Rows 1 to 8 of spec.md.
import { describe, expect, it } from 'vitest';
import { BinEncoder, LinearEncoder } from '../../../src/learn/encode';
import { frameFromCsv, knownAs, take, takeRows, type Frame } from '../../../src/learn/frame';
import { classificationReport, regressionReport } from '../../../src/learn/metrics';
import { seeded } from '../../../src/learn/random';
import { holdOut } from '../../../src/learn/split';
import { predict, train, TrainError } from '../../../src/learn/train';
import { category, loans, numbers } from './helpers';

const upTo = (n: number) => Int32Array.from({ length: n }, (_, i) => i);
const without = (frame: Frame, name: string): Frame => ({ rows: frame.rows, columns: frame.columns.filter((c) => c.name !== name) });

describe('split', () => {
  it('is seeded, keeps the mix of answers, and never shares a row', () => {
    const strata = Int32Array.from({ length: 1000 }, (_, i) => (i % 10 === 0 ? 1 : 0));
    const split = holdOut(strata, upTo(1000), 0.2, 42);
    expect(holdOut(strata, upTo(1000), 0.2, 42)).toEqual(split);
    expect(holdOut(strata, upTo(1000), 0.2, 43).test).not.toEqual(split.test);
    expect(split.test).toHaveLength(200);
    expect([...split.test].filter((r) => strata[r] === 1)).toHaveLength(20);
    expect(new Set([...split.train, ...split.test]).size).toBe(1000);
  });
});

describe('training', () => {
  it('classification: beats always guessing the most common, and finds the columns that matter', () => {
    const result = train(loans(1500), 'outcome', 'classification');
    if (result.report.task !== 'classification') throw new Error('wrong report');
    expect(result.report.testRows + result.trainRows).toBe(1500);
    expect(result.report.accuracy).toBeGreaterThan(0.85);
    expect(result.report.accuracy).toBeGreaterThan(result.report.baseline.accuracy + 0.1);
    expect(result.importance.slice(0, 2).map((i) => i.column).sort()).toEqual(['income', 'town']);
    expect(result.leaks).toEqual([]);
  }, 60_000);

  it('several answers, and numbers: both beat the simple guess', () => {
    const random = seeded(5);
    const x = Array.from({ length: 900 }, () => random() * 3);
    const several = train({ rows: 900, columns: [category('size', x.map((v) => ['S', 'M', 'L'][Math.floor(v)]!)), numbers('x', x), numbers('n', x.map(() => random()))] }, 'size', 'classification');
    expect(several.report).toMatchObject({ task: 'classification' });
    if (several.report.task === 'classification') expect(several.report.accuracy).toBeGreaterThan(0.95);
    const amount = train({ rows: 900, columns: [numbers('price', x.map((v) => 100 * v + random() * 10)), numbers('x', x)] }, 'price', 'regression');
    if (amount.report.task !== 'regression') throw new Error('wrong report');
    expect(amount.report.r2).toBeGreaterThan(0.98);
    expect(amount.report.mae).toBeLessThan(amount.report.baseline.mae / 5);
  }, 60_000);

  it('gives the same result every time', () => {
    const [a, b] = [train(loans(400), 'outcome', 'classification'), train(loans(400), 'outcome', 'classification')];
    expect(b.report).toEqual(a.report);
    expect(b.importance).toEqual(a.importance);
  }, 60_000);

  it('random answers are not reported as learnable', () => {
    const random = seeded(9);
    const rows = 1000;
    const result = train({ rows, columns: [category('coin', Array.from({ length: rows }, () => (random() < 0.5 ? 'heads' : 'tails'))), ...Array.from({ length: 5 }, (_, c) => numbers(`n${c}`, Array.from({ length: rows }, () => random())))] }, 'coin', 'classification');
    // Anything leaking from the test rows would push this well above a half.
    if (result.report.task === 'classification') expect(result.report.accuracy).toBeLessThan(0.6);
  }, 60_000);

  it('says why it cannot train: too few rows, one answer, too many answers', () => {
    expect(() => train(loans(20), 'outcome', 'classification')).toThrow(TrainError);
    const x = numbers('x', Array.from({ length: 200 }, (_, i) => i));
    expect(() => train({ rows: 200, columns: [category('y', Array.from({ length: 200 }, () => 'a')), x] }, 'y', 'classification')).toThrow(/nothing to predict/);
    expect(() => train({ rows: 200, columns: [category('y', Array.from({ length: 200 }, (_, i) => `v${i}`)), x] }, 'y', 'classification')).toThrow(/too many/);
  });
});

describe('no leakage', () => {
  it('encoders are fitted on the rows given to them only', () => {
    const all: Frame = { rows: 6, columns: [numbers('n', [1, 2, 3, 4, 1000, 2000]), category('c', ['a', 'b', 'a', 'b', 'z', 'z'])] };
    const fitted = takeRows(all, upTo(4));
    const bins = BinEncoder.fit(fitted);
    const [n, c] = bins.features;
    if (n!.categorical || !c!.categorical) throw new Error('wrong features');
    expect(Math.max(...n!.cuts)).toBeLessThan(4);
    expect([...c!.known.keys()].sort()).toEqual(['a', 'b']);
    const linear = LinearEncoder.fit(fitted);
    const scaled = linear.features[0]!;
    if (scaled.categorical) throw new Error('wrong feature');
    expect(scaled.mean).toBe(2.5);
  });

  it('flags a column that gives the answer away, and exact copies in both parts', () => {
    const table = loans(1000);
    const answer = table.columns[0]!;
    if (answer.kind !== 'category') throw new Error('wrong column');
    table.columns.push(category('refund_date', Array.from(answer.codes, (code) => (answer.levels[code] === 'paid' ? null : '2026-01-01'))));
    const leaky = train(table, 'outcome', 'classification');
    expect(leaky.leaks.map((l) => l.column)).toEqual(['refund_date']);
    expect(leaky.twins).toBe(0);
    const once = loans(300);
    const twice: Frame = { rows: 600, columns: once.columns.map((c) => take(c, Int32Array.from({ length: 600 }, (_, i) => i % 300))) };
    expect(train(twice, 'outcome', 'classification').twins).toBeGreaterThan(0.6);
  }, 60_000);
});

describe('predicting', () => {
  it('copes with blanks and values it never saw, for both kinds of model', () => {
    const table = loans(1200);
    const income = table.columns[1]!;
    if (income.kind === 'category') throw new Error('wrong column');
    for (let i = 0; i < 1200; i += 9) income.values[i] = NaN;
    const { model } = train(table, 'outcome', 'classification');
    const fresh: Frame = { rows: 3, columns: [numbers('income', [NaN, 9500, 1200]), category('town', [null, 'Atlantis', 'Durban']), numbers('noise', [NaN, 0.5, 0.5])] };
    const guess = predict(model, fresh);
    if (guess.task !== 'classification') throw new Error('wrong guess');
    expect([...guess.codes].map((c) => model.labels[c]).slice(1)).toEqual(['paid', 'default']);
    for (const p of guess.chances) expect(p).toBeGreaterThanOrEqual(0.5);

    const random = seeded(3);
    const x = Array.from({ length: 60 }, () => random() * 10);
    const line = train({ rows: 60, columns: [numbers('y', x.map((v) => 3 * v + 2)), numbers('x', x)] }, 'y', 'regression');
    expect(line.model.kind).toBe('linear');
    const values = predict(line.model, { rows: 2, columns: [numbers('x', [4, NaN])] });
    if (values.task !== 'regression') throw new Error('wrong guess');
    expect(values.values[0]).toBeCloseTo(14, 0);
    expect(Number.isFinite(values.values[1])).toBe(true);
  }, 60_000);

  it('uses dates: a December effect is learned from the date alone', () => {
    const days = Array.from({ length: 1460 }, (_, i) => Date.UTC(2022, 0, 1 + i) / 1000);
    const sales = days.map((d) => (new Date(d * 1000).getUTCMonth() === 11 ? 900 : 100));
    const { model, report } = train({ rows: 1460, columns: [numbers('sales', sales), numbers('day', days, 'date')] }, 'sales', 'regression');
    if (report.task === 'regression') expect(report.r2).toBeGreaterThan(0.95);
    const later = predict(model, { rows: 2, columns: [numbers('day', [Date.UTC(2027, 11, 10) / 1000, Date.UTC(2027, 5, 10) / 1000], 'date')] });
    if (later.task === 'regression') expect(later.values[0]! - later.values[1]!).toBeGreaterThan(500);
  }, 60_000);

  it('reads the CSV DuckDB writes: quotes, line breaks, blanks', () => {
    const csv = 'c0,c1,c2\n"a, ""b""\nc",1.5,\n,,x\n"d",-2e3,"y"\n';
    const frame = frameFromCsv(csv, [{ name: 'q', kind: 'category' }, { name: 'n', kind: 'number' }, { name: 'z', kind: 'category' }]);
    expect(frame.rows).toBe(3);
    expect(frame.columns[0]).toMatchObject({ levels: ['a, "b"\nc', 'd'], codes: Int32Array.of(0, -1, 1) });
    expect(frame.columns[1]).toMatchObject({ values: Float64Array.of(1.5, NaN, -2000) });
    expect(frame.columns[2]).toMatchObject({ levels: ['x', 'y'], codes: Int32Array.of(-1, 0, 1) });
    expect(without(frame, 'n').columns).toHaveLength(2);
    expect(knownAs('false', new Set(['F', 'M']))).toBe('F');
    expect(knownAs('false', new Set(['a']))).toBe('false');
  });
});

describe('scores', () => {
  it('match their textbook definitions, with the simple guess beside them', () => {
    // 6 real a, 4 real b; guessed: a a a a b b | b b b a
    const report = classificationReport([0, 0, 0, 0, 0, 0, 1, 1, 1, 1], [0, 0, 0, 0, 1, 1, 1, 1, 1, 0], ['a', 'b'], 0);
    expect(report.accuracy).toBeCloseTo(0.7);
    expect(report.confusion).toEqual([[4, 2], [1, 3]]);
    expect(report.classes[0]).toMatchObject({ rightWhenGuessed: 0.8, found: 4 / 6 });
    expect(report.f1).toBeCloseTo((8 / 11 + 6 / 9) / 2);
    expect(report.baseline).toMatchObject({ label: 'a', accuracy: 0.6 });
    expect(report.baseline.f1).toBeCloseTo((12 / 16) / 2);
    expect(report.accuracyRange[0]).toBeCloseTo(0.3968, 3);
    const numbersReport = regressionReport(Float64Array.of(1, 2, 3, 4), Float64Array.of(1, 2, 3, 6), Float64Array.of(1, 2, 9));
    expect(numbersReport.mae).toBe(0.5);
    expect(numbersReport.r2).toBeCloseTo(0.2);
    expect(numbersReport.baseline).toMatchObject({ value: 2, mae: 1 });
  });
});
