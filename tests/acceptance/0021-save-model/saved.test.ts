// Acceptance tests for change 0021: a model saved to a file and opened again. Rows 1 to 6 of spec.md.
import { describe, expect, it } from 'vitest';
import type { Frame } from '../../../src/learn/frame';
import { ModelFileError, pack, unpack, type SavedModel } from '../../../src/learn/saved';
import { predict, train } from '../../../src/learn/train';
import type { Task } from '../../../src/learn/limits';
import type { Reading } from '../../../src/learn/sql';
import { category, loans, numbers } from '../0011-local-ml/helpers';

const without = (frame: Frame, name: string): Frame => ({ rows: frame.rows, columns: frame.columns.filter((c) => c.name !== name) });

function saved(frame: Frame, target: string, task: Task): SavedModel {
  const { model, report, trainRows } = train(frame, target, task);
  const inputs = without(frame, target).columns.map((c) => ({ name: c.name, reading: c.kind as Reading }));
  return { model, target, inputs, report, trainRows, trainedOn: '2027-01-01', file: 'loans.csv' };
}

/** A day column, blanks and a straight trend, so the encoders' every branch is saved. */
function sales(rows: number): Frame {
  const day = Array.from({ length: rows }, (_, i) => 1_767_225_600 + i * 86_400);
  return {
    rows,
    columns: [numbers('sold', day.map((_, i) => 50 + i * 0.5 + (i % 7) * 3)), numbers('day', day, 'date'), numbers('price', day.map((_, i) => (i % 9 ? i % 5 : NaN))), category('shop', day.map((_, i) => (i % 11 ? `Shop ${i % 3}` : null)))],
  };
}

/** Changes the file as someone with a text editor could. */
function edited(text: string, change: (file: any) => void): string {
  const file = JSON.parse(text);
  change(file);
  return JSON.stringify(file);
}

describe('a saved model', () => {
  it.each([
    ['two answers', loans(1200), 'outcome', 'classification'],
    ['three answers', loans(900), 'town', 'classification'],
    ['a straight line', line(), 'y', 'regression'],
    ['numbers, with dates and blanks', sales(600), 'sold', 'regression'],
  ] as const)('%s: gives exactly the same guesses once opened', (_, frame, target, task) => {
    const before = saved(frame, target, task);
    const after = unpack(pack(before));
    const other = without(frame, target);
    expect(predict(after.model, other)).toEqual(predict(before.model, other));
    expect(after).toMatchObject({ target, inputs: before.inputs, trainRows: before.trainRows, trainedOn: '2027-01-01', file: 'loans.csv' });
  }, 60_000);

  it('both kinds of model can be saved', () => {
    const kinds = new Set([saved(line(), 'y', 'regression'), saved(steps(), 'y', 'regression')].map((s) => unpack(pack(s)).model.kind));
    expect(kinds).toEqual(new Set(['trees', 'linear']));
  }, 60_000);

  it('keeps the score, but not the real answers of the test rows', () => {
    const amounts = saved(sales(600), 'sold', 'regression');
    if (amounts.report.task !== 'regression') throw new Error('wrong report');
    expect(amounts.report.sample.length).toBeGreaterThan(0);
    const opened = unpack(pack(amounts));
    expect(opened.score).toMatchObject({ task: 'regression', mae: amounts.report.mae, testRows: amounts.report.testRows });
    expect(pack(amounts)).not.toMatch(/"sample"|"confusion"/);
  }, 60_000);

  it('says which columns have values from the data in the file', () => {
    expect(unpack(pack(saved(loans(1200), 'outcome', 'classification'))).holds).toEqual([
      { column: 'outcome', values: ['default', 'paid'] },
      { column: 'town', values: expect.arrayContaining(['Cape Town', 'Durban', 'Paarl']) },
    ]);
  }, 60_000);
});

describe('files that are not a model', () => {
  it('say so in words, and a newer version asks for a reload', () => {
    for (const text of ['', 'a,b\n1,2', '[]', '{"a":1}', 'null']) expect(() => unpack(text), text).toThrow(ModelFileError);
    const text = pack(saved(loans(400), 'outcome', 'classification'));
    expect(() => unpack(text.slice(0, -20))).toThrow(ModelFileError);
    expect(() => unpack(edited(text, (f) => (f.version += 1)))).toThrow(/newer/);
  }, 60_000);

  it('a damaged or hostile file is refused, and never hangs', () => {
    const text = pack(saved(steps(), 'y', 'regression'));
    expect(JSON.parse(text).model.kind).toBe('trees');
    const breaks: [string, (tree: any, file: any) => void][] = [
      ['a tree that loops', (t) => (t.left[0] = 0)],
      ['a column that is not there', (t) => (t.feature[0] = 99)],
      ['a branch that is not there', (t) => (t.right[0] = 9999)],
      ['a value that is not a number', (t) => (t.value[t.value.length - 1] = 'x')],
      ['a list cut short', (t) => t.cut.pop()],
      ['no inputs', (_, f) => (f.inputs = [])],
    ];
    for (const [name, change] of breaks) expect(() => unpack(edited(text, (f) => change(f.model.trees.trees[0], f))), name).toThrow(ModelFileError);
  }, 60_000);
});

/** Steps that a straight line can't follow, so trees win. */
function steps(): Frame {
  const x = Array.from({ length: 1000 }, (_, i) => (i * 37) % 100);
  return { rows: 1000, columns: [numbers('y', x.map((v) => (Math.floor(v / 10) % 2 ? 100 : 0) + (v % 3))), numbers('x', x)] };
}

/** A straight trend with a category and a blank now and then, so the straight-line model wins. */
function line(): Frame {
  const x = Array.from({ length: 300 }, (_, i) => (i * 7.3) % 50);
  const kind = x.map((_, i) => (i % 3 ? 'a' : 'b'));
  return { rows: 300, columns: [numbers('y', x.map((v, i) => 3 * v + (kind[i] === 'a' ? 20 : 0) + Math.sin(i * 12.9) * 4)), numbers('x', x), category('kind', kind), numbers('gap', x.map((_, i) => (i % 10 ? i % 4 : NaN)))] };
}
