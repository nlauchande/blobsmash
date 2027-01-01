// Acceptance tests for change 0023, rows 4 to 6: the security policy, the privacy claims and the footers.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const text = (file: string) => read(file).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const PAGES = ['index.html', 'filter.html', 'match.html', 'learn.html', 'odd.html', 'combine.html'];
const COUNTER = /https:\/\/[a-z0-9-]+\.goatcounter\.com\/count/;

describe('security policy', () => {
  const config = read('vite.config.ts');

  it('opens connect-src to the one counter address and no other', () => {
    const [, sources = ''] = /"connect-src ([^"]*)"/.exec(config) ?? [];
    const [own, counter, ...rest] = sources.split(' ');
    expect(own).toBe("'self'");
    expect(counter).toMatch(new RegExp(`^${COUNTER.source}$`));
    expect(rest).toEqual([]);
    expect(read('src/count.ts')).toContain(`'${counter}'`);
  });

  it('still runs only code from this site, and loads images only from it', () => {
    expect(config).toContain(`"default-src 'self'"`);
    expect(config).toContain(`"script-src 'self' 'wasm-unsafe-eval'"`);
    expect(config).toContain(`"img-src 'self' blob: data:"`);
  });
});

describe('privacy claims', () => {
  it.each([...PAGES, 'README.md', 'AGENTS.md'])('%s no longer says there are no analytics', (file) => {
    expect(text(file)).not.toMatch(/no analytics|cookies or analytics/i);
  });

  it.each(['index.html', 'combine.html'])('%s says what is counted beside the claim', (file) => {
    expect(text(file)).toMatch(/no cookies\. Visits are counted, files never are\./i);
  });

  it('combine.html names the one other address', () => {
    expect(text('combine.html')).toMatch(/send a count to one address, [a-z0-9-]+\.goatcounter\.com/);
  });

  it('the README lists what is counted and no longer says no other server is contacted', () => {
    expect(read('README.md')).toMatch(/^## What is counted$/m);
    expect(text('README.md')).not.toMatch(/refuses to let the page contact any other server/);
  });
});

describe('footer', () => {
  it.each(PAGES)('%s has the line, the link and the button', (page) => {
    const [footer = ''] = /<footer[\s\S]*<\/footer>/.exec(read(page)) ?? [];
    expect(footer).toContain('Visits are counted, files never are.');
    expect(footer).toContain('#what-is-counted');
    expect(footer).toMatch(/<button[^>]*>\s*Don['’]t count me\s*<\/button>/);
  });
});
