// Acceptance tests for change 0004: the demo as an intro thumbnail and overlay. Rows 1 to 8 of spec.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isReturning } from '../../../src/ui/demo';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const css = readFileSync(join(ROOT, 'src', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Width and height from a baseline or progressive JPEG's SOF marker. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes[at + 1]!;
    const length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  throw new Error('no SOF marker');
}

/** The body of the top-level CSS rule whose selector list includes `selector`, or ''. */
const rule = (selector: string) => {
  for (const [, selectors, body] of css.matchAll(/(?:^|\n)([^{}@/][^{}]*?)\s*\{([^}]*)\}/g)) {
    if (selectors!.split(',').some((part) => part.trim() === selector)) return body!;
  }
  return '';
};

describe('demo thumbnail and overlay', () => {
  it('thumbnail file: a small 480×270 JPEG', () => {
    const path = join(ROOT, 'public', 'demo', 'thumb.jpg');
    const bytes = readFileSync(path);
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(statSync(path).size).toBeLessThan(40 * 1024);
    expect(jpegSize(bytes)).toEqual({ width: 480, height: 270 });
  });

  it('intro thumbnail: a link to #demo with the image and label; the old text link is gone', () => {
    const intro = html.match(/<section class="intro">[\s\S]*?<\/section>/)?.[0] ?? '';
    const link = intro.match(/<a class="demo-thumb" href="#demo"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
    expect(link).not.toBe('');
    const img = link.match(/<img\b[^>]*>/)?.[0] ?? '';
    expect(img).toMatch(/src="\.\/demo\/thumb\.jpg"/);
    expect(img).toMatch(/alt="[^"]+"/);
    expect(img).toMatch(/width="\d+"/);
    expect(img).toMatch(/height="\d+"/);
    expect(link.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toContain('Watch the demo · 0:51');
    expect(html).not.toContain('Watch the 51-second demo');
  });

  it('overlay markup: a labelled modal dialog with a close link around the 0003 video', () => {
    const section = html.match(/<section class="demo" id="demo"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    const open = section.match(/<section[^>]*>/)?.[0] ?? '';
    expect(open).toMatch(/role="dialog"/);
    expect(open).toMatch(/aria-modal="true"/);
    expect(open).toMatch(/aria-labelledby="demo-title"/);
    expect(section).toMatch(/<h2 id="demo-title"[^>]*>See it in action<\/h2>/);
    expect(section).toMatch(/<a class="demo__close" href="#" aria-label="[^"]+"/);
    expect(section).toMatch(/<video\b[^>]*preload="none"/);
    expect(section).toMatch(/src="\.\/demo\/blobsmash-demo\.mp4"/);
  });

  it('overlay styles: hidden by default, shown when targeted or opened', () => {
    expect(rule('.demo')).toMatch(/display:\s*none/);
    for (const shown of [rule('.demo:target'), rule('.demo--open')]) {
      expect(shown).toMatch(/display:\s*grid/);
      expect(shown).toMatch(/position:\s*fixed/);
    }
  });

  it('wiring: main.ts starts the overlay code, and the page has no inline script', () => {
    const main = readFileSync(join(ROOT, 'src', 'main.ts'), 'utf8');
    expect(main).toMatch(/from '\.\/ui\/demo'/);
    expect(main).toMatch(/setUpDemo\(\)/);
    for (const tag of html.match(/<script\b[^>]*>/g) ?? []) expect(tag).toMatch(/\ssrc=/);
  });

  it('precache: the thumbnail is kept, the video is not', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-thumb-'));
    try {
      for (const file of ['index.html', 'demo/thumb.jpg', 'demo/blobsmash-demo.mp4']) {
        mkdirSync(join(dir, file, '..'), { recursive: true });
        writeFileSync(join(dir, file), 'x');
      }
      const { files } = precacheManifest(dir);
      expect(files).toContain('./demo/thumb.jpg');
      expect(files).not.toContain('./demo/blobsmash-demo.mp4');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returning visitors: installed or already served by the service worker', () => {
    const env = (standalone: boolean, controlled: boolean, iosStandalone?: boolean) => ({
      matchMedia: (query: string) => ({ matches: standalone && query === '(display-mode: standalone)' }),
      navigator: {
        standalone: iosStandalone,
        serviceWorker: controlled ? { controller: {} } : { controller: null },
      },
    });
    expect(isReturning(env(false, false))).toBe(false);
    expect(isReturning(env(true, false))).toBe(true);
    expect(isReturning(env(false, true))).toBe(true);
    expect(isReturning(env(false, false, true))).toBe(true);
    expect(isReturning({ matchMedia: () => ({ matches: false }), navigator: {} })).toBe(false);
  });

  it('compact styles: the compact thumbnail hides its image', () => {
    expect(rule('.demo-thumb--compact img')).toMatch(/display:\s*none/);
  });
});
