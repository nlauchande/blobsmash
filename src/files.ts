/**
 * Helpers for the list of files to combine into a PDF: the order a batch is
 * added in, gaps in numbered names, and images too small to print well.
 * Pure functions, so they are easy to test and cheap to run on every render.
 */

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Natural name order, case ignored: "Scan 2" comes before "Scan 10". */
export const naturalCompare = (a: string, b: string): number => collator.compare(a, b);

export interface NumberingGap {
  /** The file just before the gap. */
  after: string;
  /** The file just after it. */
  before: string;
  /** The numbers missing between them, in order. */
  missing: number[];
}

/**
 * Missing numbers in numbered names, such as no "Scan 9" between "Scan 8" and
 * "Scan 10". Names are one series when the text before and after their last
 * number, without the extension, is the same (case ignored). Leading zeros
 * don't matter, and a series of one isn't checked.
 */
export function numberingGaps(names: readonly string[]): NumberingGap[] {
  const series = new Map<string, Map<number, string>>();
  for (const name of names) {
    const stem = name.replace(/\.[^.]*$/, '');
    const match = /^(.*?)(\d+)(\D*)$/.exec(stem);
    if (!match) continue;
    const key = `${match[1]!.toLowerCase()}\u0000${match[3]!.toLowerCase()}`;
    const numbers = series.get(key) ?? new Map<number, string>();
    const number = Number(match[2]);
    if (!numbers.has(number)) numbers.set(number, name);
    series.set(key, numbers);
  }

  const gaps: NumberingGap[] = [];
  for (const numbers of series.values()) {
    const sorted = [...numbers.keys()].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      const low = sorted[i - 1]!;
      const high = sorted[i]!;
      if (high - low < 2) continue;
      gaps.push({
        after: numbers.get(low)!,
        before: numbers.get(high)!,
        missing: Array.from({ length: high - low - 1 }, (_, k) => low + k + 1),
      });
    }
  }
  return gaps;
}

/** A4 at 150 pixels per inch: 8.27 × 11.69 inches. */
const MIN_SHORT_SIDE = 1240;
const MIN_LONG_SIDE = 1754;

/** Whether an image would print on A4 at under 150 pixels per inch. */
export function isLowResolution(width: number, height: number): boolean {
  return Math.min(width, height) < MIN_SHORT_SIDE || Math.max(width, height) < MIN_LONG_SIDE;
}
