// Acceptance tests for change 0023, rows 1 to 3: what is sent to the visit counter, and when nothing is.
import { describe, expect, it } from 'vitest';
import { COUNTER, countUrl, mayCount } from '../../../src/count';

const PAGES = ['home', 'filter', 'match', 'learn', 'odd', 'combine'] as const;
const RESULTS = ['result-filter', 'result-match', 'result-learn', 'result-odd', 'result-combine'] as const;
const sent = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe('what is sent', () => {
  it.each(PAGES)('page %s: its name and nothing else', (name) => {
    const url = countUrl(name, '');
    expect(url.startsWith(`${COUNTER}?`)).toBe(true);
    expect(sent(url)).toEqual({ p: name });
  });

  it.each(RESULTS)('%s: its name, marked as an event, without the referring site', (name) => {
    expect(sent(countUrl(name, 'https://example.com/'))).toEqual({ p: name, e: 'true' });
  });

  it('refuses a name that is not on the list', () => {
    expect(() => countUrl('salaries-2026.csv' as never, '')).toThrow();
  });
});

describe('referring site', () => {
  it('is cut down to its host name', () => {
    expect(sent(countUrl('home', 'https://news.example.com/item?id=secret#part'))).toEqual({
      p: 'home',
      r: 'news.example.com',
    });
  });

  it.each(['https://blobsmash.com/filter.html#drop=1', 'https://www.blobsmash.com/', 'not an address', ''])(
    'is left out for %j',
    (referrer) => {
      expect(sent(countUrl('match', referrer))).toEqual({ p: 'match' });
    },
  );
});

describe('when to count', () => {
  const visit = { host: 'blobsmash.com', online: true, turnedOff: false, privacySignal: false };

  it('counts an ordinary visit to blobsmash.com', () => {
    expect(mayCount(visit)).toBe(true);
  });

  it.each([
    ['localhost', { host: 'localhost' }],
    ["someone else's copy", { host: 'someone.github.io' }],
    ['offline', { online: false }],
    ['turned off by the visitor', { turnedOff: true }],
    ['Global Privacy Control or Do Not Track', { privacySignal: true }],
  ])('counts nothing: %s', (_, change) => {
    expect(mayCount({ ...visit, ...change })).toBe(false);
  });
});
