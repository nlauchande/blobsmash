// Acceptance tests for change 0011: suggestions and warnings in plain words. Rows 9 to 12 of spec.md.
import { describe, expect, it } from 'vitest';
import { afterTraining, beforeTraining, checkFit, findColumns, missingMessage, readingOf, reasonToLeaveOut, suggestTask, verdict, whyNotPredict } from '../../../src/learn/advise';
import { classificationReport, regressionReport } from '../../../src/learn/metrics';
import { stats } from './helpers';

const whole = (name: string, over = {}) => stats({ name, type: 'BIGINT', family: 'number', whole: true, ...over });

describe('suggestions', () => {
  it('categories or numbers, with a reason, and what cannot be changed', () => {
    expect(suggestTask(stats({ name: 'churn', distinct: 2 }))).toMatchObject({ task: 'classification', onlyChoice: expect.any(String) });
    expect(suggestTask(whole('stars', { distinct: 5 }))).toMatchObject({ task: 'classification' });
    expect(suggestTask(whole('stars', { distinct: 5 }))!.onlyChoice).toBeUndefined();
    expect(suggestTask(stats({ name: 'price', type: 'DOUBLE', family: 'number', distinct: 900 }))).toMatchObject({ task: 'regression', onlyChoice: expect.stringMatching(/50/) });
    expect(whyNotPredict(stats({ name: 'day', type: 'DATE', family: 'date', distinct: 300 }))).toMatch(/dates/);
    expect(whyNotPredict(stats({ name: 'tags', type: 'VARCHAR[]' }))).toMatch(/lists/);
    expect(whyNotPredict(stats({ name: 'same', distinct: 1 }))).toMatch(/always the same/);
  });

  it('leaves out IDs, free text, constants and lists, and says why; keeps the rest', () => {
    expect(reasonToLeaveOut(whole('customer_id', { distinct: 1000, range: 90_000 }))).toMatch(/ID/);
    expect(reasonToLeaveOut(whole('CustomerID', { distinct: 400 }))).toMatch(/ID/);
    expect(reasonToLeaveOut(whole('row', { distinct: 1000, range: 999 }))).toMatch(/serial number/);
    expect(reasonToLeaveOut(stats({ name: 'comment', distinct: 800, length: 70, words: 12 }))).toMatch(/free text/);
    expect(reasonToLeaveOut(stats({ name: 'email', distinct: 990 }))).toMatch(/almost every row/);
    expect(reasonToLeaveOut(stats({ name: 'country', distinct: 1 }))).toMatch(/same value/);
    expect(reasonToLeaveOut(stats({ name: 'fax', filled: 10 }))).toMatch(/blank/);
    expect(reasonToLeaveOut(stats({ name: 'tags', type: 'VARCHAR[]' }))).toMatch(/lists/);
    for (const kept of [whole('age', { distinct: 70, range: 70 }), stats({ name: 'town', distinct: 40 }), whole('population', { distinct: 1000, range: 9e8 }), stats({ name: 'paid', distinct: 3 }), stats({ name: 'price', type: 'DOUBLE', family: 'number', distinct: 1000 })]) {
      expect(reasonToLeaveOut(kept), kept.name).toBeUndefined();
    }
    // Numbers with the odd blank space read as text; they are still numbers. Codes like 00123 are not.
    expect(readingOf(stats({ name: 'total', distinct: 900, numeric: 0.99 }))).toBe('number');
    expect(readingOf(stats({ name: 'postcode', distinct: 900, numeric: 1, leadingZeros: true }))).toBe('category');
  });
});

describe('warnings', () => {
  const words = (list: { text: string }[]) => list.map((n) => n.text).join(' ');

  it('before training: few rows, one-sided answers, many or rare answers', () => {
    expect(beforeTraining('y', 'regression', { answered: 12, rows: 500, common: [] })).toEqual([{ stop: true, text: expect.stringMatching(/Only 12 rows/) }]);
    const lopsided = words(beforeTraining('y', 'classification', { answered: 1000, rows: 1100, common: [{ label: 'no', count: 995 }, { label: 'yes', count: 5 }] }));
    expect(lopsided).toMatch(/over 99% of the rows say “no”/);
    expect(lopsided).toMatch(/“yes” appears in fewer than 10 rows/);
    expect(lopsided).toMatch(/100 rows without a value/);
    expect(words(beforeTraining('y', 'classification', { answered: 100, rows: 100, common: [{ label: 'a', count: 50 }, { label: 'b', count: 50 }] }))).toMatch(/not much to learn from/);
    const many = Array.from({ length: 20 }, (_, i) => ({ label: `v${i}`, count: 50 }));
    expect(words(beforeTraining('y', 'classification', { answered: 1000, rows: 1000, common: many }))).toMatch(/20 different values/);
    expect(beforeTraining('y', 'classification', { answered: 5000, rows: 5000, common: Array.from({ length: 60 }, (_, i) => ({ label: `v${i}`, count: 50 })) })[0]!.stop).toBe(true);
  });

  it('after training: a giveaway column, copies, dates, and no better than the simple guess', () => {
    const useless = classificationReport([0, 0, 0, 1], [0, 0, 0, 0], ['a', 'b'], 0);
    const warnings = afterTraining({ report: useless, leaks: [{ column: 'refund_date', strength: 1 }], twins: 0.2 }, 'refunded', ['day']);
    expect(warnings[0]).toMatchObject({ column: 'refund_date', text: expect.stringMatching(/gives the answer away/) });
    expect(words(warnings)).toMatch(/no better than the simple guess/);
    expect(words(warnings)).toMatch(/exact copies/);
    expect(words(warnings)).toMatch(/after the file ends/);
    const good = classificationReport([0, 0, 0, 1, 1], [0, 0, 0, 1, 0], ['a', 'b'], 0);
    expect(afterTraining({ report: good, leaks: [], twins: 0 }, 'y', [])).toEqual([]);
  });

  it('the result always stands next to the simple guess', () => {
    const report = classificationReport([0, 0, 0, 1], [0, 0, 0, 1], ['no', 'yes'], 0);
    expect(verdict(report, 'churn', String)).toEqual({ headline: 'Right 100% of the time', compared: expect.stringMatching(/never seen.*“no” would be right 75%/) });
    const amount = regressionReport(Float64Array.of(10, 20), Float64Array.of(12, 20), Float64Array.of(10, 20, 30));
    expect(verdict(amount, 'price', String)).toEqual({ headline: 'Off by 1 on average', compared: expect.stringMatching(/20, would be off by 5/) });
  });
});

describe('a second file', () => {
  it('finds columns by name, and says plainly what is missing or different', () => {
    const columns = [{ name: 'Income' }, { name: 'home town' }];
    expect(findColumns(['income', 'home_town'], columns)).toEqual({ found: columns, missing: [] });
    expect(findColumns(['income', 'age', 'sex'], columns).missing).toEqual(['age', 'sex']);
    expect(missingMessage('new.csv', ['age', 'sex'])).toBe('“new.csv” has no columns “age” and “sex”, which the model learned from. Add or rename them, or train again without them.');
    expect(checkFit([{ name: 'age', reading: 'number', filled: 100, read: 3 }])).toEqual([{ stop: true, text: expect.stringMatching(/“age” held numbers/) }]);
    const soft = checkFit([{ name: 'age', reading: 'number', filled: 100, read: 98 }, { name: 'town', reading: 'category', filled: 100, read: 100, unseen: 40 }]);
    expect(soft.some((n) => n.stop)).toBe(false);
    const many = checkFit(['a', 'b', 'c', 'd'].map((name) => ({ name, reading: 'category' as const, filled: 10, read: 10, unseen: 9 })));
    expect(many).toEqual([{ text: expect.stringMatching(/^4 columns hold values the model never saw/) }]);
    expect(soft.map((n) => n.text).join(' ')).toMatch(/2 values in “age” aren’t numbers.*40% of the rows have a value in “town”/);
  });
});
