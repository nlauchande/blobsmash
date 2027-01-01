// Acceptance tests for change 0019, rows 1 to 3: amounts that are easy to read, and numbers that are not amounts.
import { describe, expect, it } from 'vitest';
import { showNumbers } from '../../../src/filter/amounts';

const show = (...values: string[]) => showNumbers(values, 'en-US');

describe('a column of numbers on the page', () => {
  it('amounts get separators and equal decimals', () => {
    expect(show('45605.57', '40087.5', '7', '-1234567.25')).toEqual(['45,605.57', '40,087.50', '7.00', '−1,234,567.25']);
    expect(showNumbers(['45605.57'], 'de-DE')).toEqual(['45.605,57']);
  });

  it('whole numbers stay as they are, as they may be years or account numbers', () => {
    expect(show('2026', '10105', '9007199254740993')).toEqual(['2026', '10105', '9007199254740993']);
    expect(show('2026.0', '10105.0')).toEqual(['2026.0', '10105.0']);
  });

  it('blanks and odd values are kept, and no digit is lost', () => {
    expect(show('', '1234.5', 'NaN', '1e-7')).toEqual(['', '1,234.5', 'NaN', '1e-7']);
    expect(show('12345678901234567890.12', '0.123456789')).toEqual(['12,345,678,901,234,567,890.120000000', '0.123456789']);
    expect(show()).toEqual([]);
  });
});
