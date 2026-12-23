// Acceptance tests for change 0012: dates are read by code, not by the model. Row 1 of spec.md.
import { describe, expect, it } from 'vitest';
import { findDates } from '../../../src/ask/dates';

const TODAY = '2026-05-14'; // a Thursday
const read = (q: string) => findDates(q, TODAY).map((d) => [d.text, d.from, d.to]);

describe('dates in a question', () => {
  it.each([
    ['sales last quarter', 'last quarter', '2026-01-01', '2026-03-31'],
    ['this week', 'this week', '2026-05-11', '2026-05-17'],
    ['last week', 'last week', '2026-05-04', '2026-05-10'],
    ['in the last 30 days', 'last 30 days', '2026-04-15', '2026-05-14'],
    ['the past 3 months', 'past 3 months', '2026-02-15', '2026-05-14'],
    ['due in the next 7 days', 'next 7 days', '2026-05-14', '2026-05-20'],
    ['last year', 'last year', '2025-01-01', '2025-12-31'],
    ['past year', 'past year', '2025-05-15', '2026-05-14'],
    ['Q4 2025', 'q4 2025', '2025-10-01', '2025-12-31'],
    ['Q3', 'q3', '2025-07-01', '2025-09-30'],
    ['February 2024', 'february 2024', '2024-02-01', '2024-02-29'],
    ['14 March 2026', '14 march 2026', '2026-03-14', '2026-03-14'],
    ['March 14th, 2026', 'march 14th, 2026', '2026-03-14', '2026-03-14'],
    ['2026-02-03', '2026-02-03', '2026-02-03', '2026-02-03'],
    ['since October', 'october', '2025-10-01', '2025-10-31'],
    ['in may', 'may', '2026-05-01', '2026-05-31'],
    ['hired before 2020', '2020', '2020-01-01', '2020-12-31'],
    ['5 days ago', '5 days ago', '2026-05-09', '2026-05-09'],
    ['yestrday', 'yesterday', '2026-05-13', '2026-05-13'],
    ['last qarter', 'last quarter', '2026-01-01', '2026-03-31'],
  ])('%s', (q, text, from, to) => {
    expect(read(q)).toEqual([[text, from, to]]);
  });

  it('leaves ordinary words and numbers alone, and flags a date that reads two ways', () => {
    expect(read('may I see orders that march past 5000?')).toEqual([]);
    expect(read('order ORD-2024 for 20250 euros')).toEqual([]);
    expect(findDates('3/4/2026', TODAY)[0]).toMatchObject({ from: '2026-04-03', ambiguous: true });
    expect(findDates('4/25/2026', TODAY)[0]).toMatchObject({ from: '2026-04-25' });
    expect(read('31 February 2026')).not.toContainEqual(expect.arrayContaining(['2026-03-03']));
  });
});
