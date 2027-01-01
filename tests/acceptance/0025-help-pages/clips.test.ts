// Acceptance tests for change 0025: the clips. Row 6 of spec.md.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
// Loaded by path, so the type check passes before the change is built.
const TOOL = '../../../tools/help';
const PAGE_OF: Record<string, string> = {
  'find-rows': 'help-find-rows.html',
  'add-details': 'help-match-two-files.html',
  'compare-two-lists': 'help-match-two-files.html',
  reconcile: 'help-match-two-files.html',
  'combine-files': 'help-combine-files.html',
  'predict-a-column': 'help-predict-a-column.html',
  'find-odd-rows': 'help-find-odd-rows.html',
};

describe('clips', () => {
  it.each(Object.keys(PAGE_OF))('%s: 1 MB or less, with a still picture', (name) => {
    const clip = join(ROOT, 'public', 'help', `${name}.mp4`);
    expect(existsSync(clip)).toBe(true);
    expect(statSync(clip).size).toBeLessThanOrEqual(1024 ** 2);
    expect(existsSync(join(ROOT, 'public', 'help', `${name}.jpg`))).toBe(true);
  });

  it('pages load nothing of a clip until someone presses play', async () => {
    const { helpPages } = (await import(/* @vite-ignore */ TOOL)) as { helpPages: (dir: string) => { file: string; html: string }[] };
    const pages = await helpPages(join(ROOT, 'docs', 'help'));
    for (const [name, file] of Object.entries(PAGE_OF)) {
      const html = pages.find((p) => p.file === file)!.html;
      const video = [...html.matchAll(/<video\b[\s\S]*?<\/video>/g)].map((m) => m[0]).find((v) => v.includes(`./help/${name}.mp4`)) ?? '';
      expect(video).toContain('preload="none"');
      expect(video).toContain(`poster="./help/${name}.jpg"`);
      expect(video).toMatch(/<video\b[^>]*\bcontrols\b/);
      expect(video).not.toMatch(/\b(autoplay|loop)\b/);
    }
  });
});
