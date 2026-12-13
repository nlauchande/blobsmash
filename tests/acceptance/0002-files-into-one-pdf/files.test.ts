// Acceptance tests for change 0002: Files into one PDF. Rows 13 to 15 of spec.md.
import { describe, expect, it } from 'vitest';
import { isLowResolution, naturalCompare, numberingGaps } from '../../../src/files';

it('natural order', () => {
  expect(['Scan 10.jpg', 'Scan 2.jpg', 'scan 1.jpg'].sort(naturalCompare)).toEqual([
    'scan 1.jpg',
    'Scan 2.jpg',
    'Scan 10.jpg',
  ]);
});

describe('numbering gaps', () => {
  const scans = Array.from({ length: 11 }, (_, i) => `Scan ${i + 1}.jpg`).filter((n) => n !== 'Scan 9.jpg');

  it('finds the missing number between its neighbours', () => {
    expect(numberingGaps(scans)).toEqual([{ after: 'Scan 8.jpg', before: 'Scan 10.jpg', missing: [9] }]);
  });

  it('does not care about list order or leading zeros', () => {
    expect(numberingGaps(['Page 03.png', 'Page 01.png', 'Page 05.png'])).toEqual([
      { after: 'Page 01.png', before: 'Page 03.png', missing: [2] },
      { after: 'Page 03.png', before: 'Page 05.png', missing: [4] },
    ]);
  });

  it('keeps series apart and ignores names without numbers', () => {
    expect(numberingGaps(['Scan 3.jpg', 'Page 5.jpg', 'Passport.pdf', 'Scan 4.jpg'])).toEqual([]);
  });

  it('does not check a series of one', () => {
    expect(numberingGaps(['Scan 7.jpg'])).toEqual([]);
  });
});

it('low quality', () => {
  expect(isLowResolution(1000, 800)).toBe(true);
  expect(isLowResolution(2480, 3508)).toBe(false);
  expect(isLowResolution(3508, 2480)).toBe(false);
  expect(isLowResolution(1300, 1700)).toBe(true); // long side under 1754
});
