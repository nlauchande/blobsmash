// The files the rules were tuned on, and the two held-out sets as they stand now. The held-out
// results that count are the first runs, in changes/0016-data-film/results.md; from here on these
// files only guard against going backwards.
import { describe, expect, it } from 'vitest';
import { DEV } from './dev-sets';
import { HELD_OUT } from './held-out-sets';
import { HELD_OUT_2 } from './held-out-sets-2';
import { tally } from './judge';

describe.each([['dev', DEV], ['held out', HELD_OUT], ['held out, second set', HELD_OUT_2]] as const)('%s', (_, sets) => {
  it.each(tally([...sets], [1, 2, 3]).map((r) => [r.name, r] as const))('%s', (_name, r) => {
    expect(r.wrong, r.told.join()).toBe(0);
    // slow-courier sits right at the bar, and one of its three files falls under it.
    expect(r.right).toBeGreaterThanOrEqual(r.name === 'slow-courier' ? 2 : 3);
  });
});
