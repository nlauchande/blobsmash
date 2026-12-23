// Shapeless files must almost never get a story. 300 made-up ones: other grains, sizes, groups and noise.
import { expect, it } from 'vitest';
import { filmOf } from './judge';
import { csv, iso, rng } from './make';

it('tells almost no stories about pure noise', () => {
  const told: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed * 7919);
    const grain = r.pick(['day', 'week', 'month', 'year', 'none', 'many']);
    const groups = r.pick([1, 2, 4, 9]);
    const noise = r.pick([0.05, 0.15, 0.4]);
    const longTail = r() < 0.3;
    const n = grain === 'year' ? 12 : grain === 'none' ? 200 : r.pick([14, 24, 40, 60]);
    const names = Array.from({ length: groups }, (_, i) => `G${'abcdefghi'[i]}`);
    const rows: (string | number)[][] = [['Date', 'Kind', r() < 0.4 ? 'Rating' : 'Sales']];
    for (let i = 0; i < n; i++) {
      for (const g of grain === 'none' ? [r.pick(names)] : names) {
        for (let k = 0; k < (grain === 'many' ? 5 : 1); k++) {
          const date = grain === 'none' ? '' : grain === 'day' ? iso(2024, 0, 1 + i) : grain === 'week' ? iso(2024, 0, 1 + 7 * i) : grain === 'year' ? iso(2005 + i, 0) : iso(2020, i, 1 + k * 6);
          rows.push([date, groups > 1 ? g : '', (longTail ? 100 * Math.exp(noise * 1.5 * r.gauss()) : 100 * Math.max(0.01, 1 + noise * r.gauss())).toFixed(2)]);
        }
      }
    }
    const { film } = filmOf(csv(rows));
    if (film.story !== 'none') told.push(`${seed} ${grain} ${noise} ${film.story}`);
  }
  // 1 in 100 at most.
  expect(told.length, told.join('; ')).toBeLessThanOrEqual(3);
}, 60_000);
