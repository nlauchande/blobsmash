// Acceptance tests for change 0006: the task-list home page. Rows 1 to 4 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { oldKindLink } from '../../../src/home';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const home = read('index.html');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('home page', () => {
  // Change 0007 adds Match two files as the second row (edit approved by Natu with 0007's spec, 2026-12-14).
  // Change 0011 adds Predict a column as the third row (edit approved by Natu with 0011, 2027-01-01).
  // Change 0022 adds Find odd rows as the fourth (edit approved by Natu with 0022, 2027-01-01).
  it('task list: five rows in order, each a link with its name and line', () => {
    const nav = /<nav class="tasks" aria-label="Tasks">([\s\S]*?)<\/nav>/.exec(home)?.[1] ?? '';
    const rows = [...nav.matchAll(/<li>\s*(<a\b[\s\S]*?<\/a>)\s*<\/li>/g)].map((m) => m[1]!);
    expect(rows).toHaveLength(5);
    const expected = [
      ['./filter.html', 'Find rows in a big file', 'CSV, Excel, Parquet or JSON, even too big for Excel'],
      ['./match.html', 'Match two files', 'Look things up, compare two lists, or reconcile them'],
      ['./learn.html', 'Predict a column', 'Optional. Learns from your file, on your device, to fill in another'],
      ['./odd.html', 'Find odd rows', 'Optional. Learns what is usual in your file, on your device, and lists what isn’t'],
      ['./combine.html', 'Combine files into one', 'CSVs, Excel workbooks, or PDFs and images'],
    ];
    rows.forEach((row, i) => {
      const [href, name, line] = expected[i]!;
      expect(row).toMatch(new RegExp(`^<a\\b[^>]*href="${href!.replace(/\./g, '\\.')}"`));
      expect(text(row)).toContain(name!);
      expect(/<small>([\s\S]*?)<\/small>/.exec(row)?.[1]?.trim()).toBe(line);
    });
  });

  it('home loads no tool: no file input, picker or drop zone, and only src/home.ts', () => {
    expect(home).not.toMatch(/<input[^>]*type="file"/);
    expect(home).not.toMatch(/class="kind-pick"/);
    expect(home).not.toMatch(/id="drop"/);
    const scripts = [...home.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    expect(scripts).toEqual(['/src/home.ts']);
    const entry = read('src', 'home.ts');
    expect(entry).not.toMatch(/from ['"]\.\/main['"]|duckdb|\.\/filter\/|\.\/pdf\/|\.\/table\//);
  });

  it('demo stays: thumbnail in the intro, the overlay, and the how section', () => {
    const intro = home.match(/<section class="intro">[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(text(intro)).toContain('What do you need to do?');
    expect(intro).toMatch(/<a class="demo-thumb" href="#demo"/);
    const demo = home.indexOf('<section class="demo" id="demo"');
    expect(demo).toBeGreaterThan(-1);
    expect(demo).toBeLessThan(home.indexOf('<section class="how"'));
  });

  it('old links: #pdf, #csv and #excel go to Combine; other hashes do not', () => {
    expect(oldKindLink('#pdf')).toBe('./combine.html#pdf');
    expect(oldKindLink('#csv')).toBe('./combine.html#csv');
    expect(oldKindLink('#excel')).toBe('./combine.html#excel');
    for (const hash of ['', '#', '#demo', '#how', '#PDF']) expect(oldKindLink(hash)).toBeNull();
  });
});
