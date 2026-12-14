// Acceptance tests for change 0003: the demo video. Rows 1 to 7 of spec.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { precacheManifest } from '../../../tools/pwa';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DEMO = join(ROOT, 'public', 'demo');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

const toSeconds = (stamp: string) => {
  const [h, m, s] = stamp.split(':');
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
};

describe('demo video', () => {
  it('files: the video is a small MP4 and the poster a JPEG', () => {
    const video = readFileSync(join(DEMO, 'blobsmash-demo.mp4'));
    expect(statSync(join(DEMO, 'blobsmash-demo.mp4')).size).toBeLessThan(2.5 * 1024 * 1024);
    expect(video.subarray(4, 8).toString('latin1')).toBe('ftyp');
    const poster = readFileSync(join(DEMO, 'poster.jpg'));
    expect([...poster.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });

  it('captions: WebVTT with nine cues in time order inside the video', () => {
    const vtt = readFileSync(join(DEMO, 'captions.vtt'), 'utf8');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    const cues = [...vtt.matchAll(/^(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})$/gm)].map(
      (m): [number, number] => [toSeconds(m[1] ?? ''), toSeconds(m[2] ?? '')],
    );
    expect(cues).toHaveLength(9);
    let last = 0;
    for (const [start, end] of cues) {
      expect(start).toBeGreaterThanOrEqual(last);
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(51);
      last = end;
    }
  });

  // Change 0006 (edit approved by Natu, 2026-12-14): the home page is the task list and the
  // status line moved to combine.html with the tool, so only the order against the how section
  // is checked here, and the status line is checked on combine.html.
  it('placement: the demo section sits before the how section; the status line lives with Combine', () => {
    const demo = html.indexOf('<section class="demo" id="demo"');
    expect(demo).toBeGreaterThan(-1);
    expect(readFileSync(join(ROOT, 'combine.html'), 'utf8')).toMatch(/id="status"/);
    expect(demo).toBeLessThan(html.indexOf('<section class="how"'));
    expect(demo).toBeLessThan(html.indexOf('</main>'));
  });

  it('video element: plays only when asked, with poster, MP4 source and captions', () => {
    const video = html.match(/<video\b[^>]*>[\s\S]*?<\/video>/)?.[0] ?? '';
    const open = video.match(/<video\b[^>]*>/)?.[0] ?? '';
    expect(open).toMatch(/\scontrols\b/);
    expect(open).toMatch(/\spreload="none"/);
    expect(open).toMatch(/\splaysinline\b/);
    expect(open).toMatch(/\sposter="\.\/demo\/poster\.jpg"/);
    expect(open).not.toMatch(/\s(autoplay|muted|loop)\b/);
    expect(video).toMatch(/<source\s[^>]*src="\.\/demo\/blobsmash-demo\.mp4"[^>]*type="video\/mp4"/);
    expect(video).toMatch(/<track\s[^>]*kind="captions"[^>]*srclang="en"[^>]*src="\.\/demo\/captions\.vtt"/);
  });

  it('intro link: the intro points to the demo', () => {
    const intro = html.match(/<section class="intro">[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(intro).toMatch(/href="#demo"/);
  });

  it('precache: video files are left out, poster and captions kept', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-demo-'));
    try {
      for (const file of ['index.html', 'demo/blobsmash-demo.mp4', 'demo/other.webm', 'demo/poster.jpg', 'demo/captions.vtt']) {
        mkdirSync(join(dir, file, '..'), { recursive: true });
        writeFileSync(join(dir, file), 'x');
      }
      const { files } = precacheManifest(dir);
      expect(files).toContain('./demo/poster.jpg');
      expect(files).toContain('./demo/captions.vtt');
      expect(files.some((file) => /\.(mp4|webm)$/.test(file))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('CSP: unchanged, own origin only, no media-src', () => {
    const config = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(config).toContain(`"default-src 'self'"`);
    expect(config).toContain(`"connect-src 'self'"`);
    expect(config).not.toMatch(/media-src/);
  });
});
