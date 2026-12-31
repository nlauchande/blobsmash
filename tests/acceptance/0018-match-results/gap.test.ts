// Acceptance tests for change 0018, row 3 and the edge cases: the gap, its main cause and its parts.
import { describe, expect, it } from 'vitest';
import { explainGap } from '../../../src/match/gap';

/** The sample bank statement (A) and ERP file (B). Parts are A minus B. */
const sample = {
  a: 6789226.69,
  b: 7041264.52,
  parts: { amount: 4050.5, other: 0, only_a: 15796.33, only_b: -279928.1, duplicate: 8043.44, agree: 0 },
};

describe('explainGap', () => {
  it('3. says which file is lower, by how much, and why', () => {
    const { lower, amount, cause } = explainGap(sample);
    expect(lower).toBe('a');
    expect(amount).toBeCloseTo(252037.83, 2);
    expect(cause).toBe('only_b');
  });

  it('3. lists the parts that are not zero, largest first, and they add up to the gap', () => {
    const { parts } = explainGap(sample);
    expect(parts.map((p) => p.group)).toEqual(['only_b', 'only_a', 'duplicate', 'amount']);
    expect(parts.reduce((sum, p) => sum + p.amount, 0)).toBeCloseTo(sample.a - sample.b, 2);
  });

  it('the main cause pulls the same way as the gap, even when another part is larger', () => {
    const { lower, cause } = explainGap({ a: 130, b: 100, parts: { amount: 50, only_a: 40, only_b: -60 } });
    expect(lower).toBe('b');
    expect(cause).toBe('amount');
  });

  it('totals that agree have no lower file and no cause, but keep parts that cancel out', () => {
    const { lower, amount, cause, parts } = explainGap({ a: 100, b: 100, parts: { only_a: 20, only_b: -20 } });
    expect([lower, cause]).toEqual([undefined, undefined]);
    expect(amount).toBeCloseTo(0, 6);
    expect(parts).toHaveLength(2);
  });
});
