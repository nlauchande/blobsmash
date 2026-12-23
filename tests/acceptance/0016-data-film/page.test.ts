// Acceptance tests for change 0016: the page, privacy and working offline. Rows 9 to 12 of spec.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickVoice } from '../../../src/film/voice';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const page = read('film.html');
const vite = read('vite.config.ts');
const code = readdirSync(join(ROOT, 'src', 'film')).filter((f) => f.endsWith('.ts')).map((f) => [f, read('src', 'film', f)] as const);

describe('the page', () => {
  it('is built with the others, has a sample button, and takes CSV and Excel', () => {
    expect(vite).toMatch(/film: join\(import\.meta\.dirname, 'film\.html'\)/);
    expect(page).toMatch(/<script type="module" src="\/src\/film\/main\.ts"><\/script>/);
    expect(page).toMatch(/<button[^>]*id="sample"[^>]*>Try the sample<\/button>/);
    expect(page).toMatch(/<a class="back" href="\.\/">/);
    const accept = /<input[^>]*type="file"[^>]*accept="([^"]+)"/.exec(page)?.[1] ?? '';
    for (const ext of ['.csv', '.tsv', '.txt', '.xlsx', '.xlsm']) expect(accept.split(',')).toContain(ext);
  });
  it('has play, start over, a place bar, a voice switch and every element the code asks for', () => {
    const ids = new Set([...page.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const wanted = [...read('src', 'film', 'main.ts').matchAll(/\$(?:<[^>]+>)?\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(wanted.length).toBeGreaterThan(25);
    expect(wanted.filter((id) => !ids.has(id))).toEqual([]);
  });
  it('is not on the home page yet', () => expect(read('index.html')).not.toMatch(/film\.html/));
});

describe('nothing leaves the browser', () => {
  it('keeps the page policy as it was', () => {
    expect(vite).toMatch(/"connect-src 'self'"/);
    expect(vite).toMatch(/"script-src 'self' 'wasm-unsafe-eval'"/);
    expect(vite).toMatch(/"default-src 'self'"/);
  });
  it('has no network calls, no addresses and no way to run text from a file', () => {
    for (const [name, text] of code) {
      expect(text, name).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|https?:\/\/|innerHTML|insertAdjacentHTML|\beval\(|new Function/);
    }
  });
  it('reads files in a worker, not on the page', () => {
    expect(read('src', 'film', 'client.ts')).toMatch(/new Worker\(new URL\('\.\/worker\.ts', import\.meta\.url\)/);
    expect(read('src', 'film', 'main.ts')).not.toMatch(/buildModel|readGrid|tell\(/);
  });
  it('only ever uses a voice that runs on this device', () => {
    const cloud = { name: 'Cloud', lang: 'en-GB', localService: false, default: true };
    const local = { name: 'Local', lang: 'en_ZA', localService: true };
    expect(pickVoice([cloud], 'en-GB')).toBeUndefined();
    expect(pickVoice([cloud, local], 'en-GB')).toBe(local);
    expect(pickVoice([{ name: 'Local', lang: 'fr-FR', localService: true }], 'fr-FR')).toBeUndefined();
    expect(pickVoice([])).toBeUndefined();
  });
});
