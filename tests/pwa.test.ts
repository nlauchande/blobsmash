import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { precacheManifest } from '../tools/pwa';

describe('precacheManifest', () => {
  let dir: string;
  const write = (path: string, content: string) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  const build = () => {
    dir = mkdtempSync(join(tmpdir(), 'blobsmash-'));
    write('index.html', '<!doctype html>');
    write('assets/index-abc.js', 'console.log(1)');
    write('pdfjs/cmaps/UniJIS-UTF16-H.bcmap', 'x');
    write('pdfjs/.version', '6.5.438');
    write('sw.js', 'old worker');
  };
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('lists every built file as a relative URL, with the page as ./', () => {
    build();
    expect(precacheManifest(dir).files).toEqual([
      './assets/index-abc.js',
      './',
      './pdfjs/cmaps/UniJIS-UTF16-H.bcmap',
    ]);
  });

  it('leaves out the worker itself and dotfiles', () => {
    build();
    const { files } = precacheManifest(dir);
    expect(files).not.toContain('./sw.js');
    expect(files.some((file) => file.includes('.version'))).toBe(false);
  });

  it('leaves out videos, which stream on demand', () => {
    build();
    write('demo/blobsmash-demo.mp4', 'video');
    write('demo/poster.jpg', 'poster');
    const { files } = precacheManifest(dir);
    expect(files).not.toContain('./demo/blobsmash-demo.mp4');
    expect(files).toContain('./demo/poster.jpg');
  });

  it('changes version when a file or the worker code changes', () => {
    build();
    const first = precacheManifest(dir, 'worker v1').version;
    expect(precacheManifest(dir, 'worker v1').version).toBe(first);
    expect(precacheManifest(dir, 'worker v2').version).not.toBe(first);
    write('assets/index-abc.js', 'console.log(2)');
    expect(precacheManifest(dir, 'worker v1').version).not.toBe(first);
  });
});

describe('optional pages', () => {
  it('lists only the files no other page needs, and leaves them out of the first visit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-'));
    try {
      mkdirSync(join(dir, 'assets'));
      const files = {
        'index.html': 'src="./assets/shared-1.js"',
        'learn.html': 'src="./assets/learn-1.js" src="./assets/shared-1.js"',
        'assets/shared-1.js': '',
        'assets/learn-1.js': 'new Worker("worker-1.js")',
        'assets/worker-1.js': '',
        'assets/old-1.js': '',
      };
      for (const [path, content] of Object.entries(files)) writeFileSync(join(dir, path), content);
      const made = precacheManifest(dir);
      expect(made.optional).toEqual({ './learn.html': ['./assets/learn-1.js', './assets/worker-1.js', './learn.html'] });
      expect(made.files).toEqual(['./assets/old-1.js', './assets/shared-1.js', './']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
