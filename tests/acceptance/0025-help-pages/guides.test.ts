// Acceptance tests for change 0025: the guides as pages. Rows 1 to 4 of spec.md.
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Page {
  file: string;
  title: string;
  html: string;
}

const ROOT = join(import.meta.dirname, '..', '..', '..');
const GUIDES = join(ROOT, 'docs', 'help');
// Loaded by path, so the type check passes before the change is built.
const TOOL = '../../../tools/help';
const helpPages = async (dir: string): Promise<Page[]> => ((await import(/* @vite-ignore */ TOOL)) as { helpPages: (dir: string) => Page[] }).helpPages(dir);

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'help-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe('guides as pages', () => {
  it('pages: one for each guide, with its own title', async () => {
    const pages = await helpPages(GUIDES);
    const guides = readdirSync(GUIDES).filter((name) => name.endsWith('.md'));
    const wanted = guides.map((name) => (name === 'README.md' ? 'help.html' : `help-${name.replace(/\.md$/, '.html')}`));
    expect(pages.map((p) => p.file).sort()).toEqual(wanted.sort());
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
    for (const page of pages) expect(page.html.match(/<h1\b/g)).toHaveLength(1);
  });

  it('links: to pages of this site, never to Markdown files or the full address', async () => {
    const pages = await helpPages(GUIDES);
    for (const { html } of pages) {
      const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((m) => m[1]!);
      expect(links.filter((l) => !/^https?:/.test(l) && /\.md\b/.test(l))).toEqual([]);
      expect(links.filter((l) => /^https?:\/\/blobsmash\.com/.test(l))).toEqual([]);
    }
    const start = pages.find((p) => p.file === 'help.html')!.html;
    expect(start).toContain('href="./help-match-two-files.html#compare-two-lists"');
    expect(start).toContain('href="./filter.html"');
  });

  it('broken links: a missing guide, file or heading stops the build and is named', async () => {
    for (const link of ['gone.md', 'samples/gone.csv', 'README.md#gone', '#gone']) {
      await expect(helpPages(folder({ 'README.md': `# Start\n\n[x](${link})\n` }))).rejects.toThrow(/gone/);
    }
  });

  it('HTML in a guide is shown as text', async () => {
    const [page] = await helpPages(folder({ 'README.md': '# Start\n\n<script>alert(1)</script>\n\nSome <b onclick="x()">bold</b> text\n' }));
    expect(page!.html).not.toMatch(/<script>alert|<b onclick/);
    expect(page!.html).toContain('&lt;script&gt;');
  });
});
