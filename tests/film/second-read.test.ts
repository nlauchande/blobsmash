// Files a second reader made up to get a wrong number or a false story out of the film.
// Each test failed before the fix it came with.
import { describe, expect, it } from 'vitest';
import { filmOf, modelOf, scriptOf } from './judge';
import { csv, iso, rng } from './make';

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
});
