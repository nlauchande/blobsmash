// Acceptance tests for change 0025: getting to the help pages. Row 5 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const GUIDE_OF = {
  'filter.html': 'help-find-rows.html',
  'match.html': 'help-match-two-files.html',
  'learn.html': 'help-predict-a-column.html',
  'odd.html': 'help-find-odd-rows.html',
  'combine.html': 'help-combine-files.html',
};

describe('links to help', () => {
  it.each(['index.html', ...Object.keys(GUIDE_OF)])('%s has Help in its header', (name) => {
    const header = /<header class="top">([\s\S]*?)<\/header>/.exec(readFileSync(join(ROOT, name), 'utf8'))?.[1] ?? '';
    expect(header).toMatch(/<a\b[^>]*href="\.\/help\.html"[^>]*>\s*Help\s*<\/a>/);
  });

  it.each(Object.entries(GUIDE_OF))('%s links to its own guide, in a new tab', (name, guide) => {
    const html = readFileSync(join(ROOT, name), 'utf8');
    const link = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]).find((a) => a.includes(`href="./${guide}"`)) ?? '';
    expect(link).toContain('How to use this tool');
    expect(link).toContain('target="_blank"');
  });
});
