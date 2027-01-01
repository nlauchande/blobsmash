// Acceptance tests for change 0020, rows 1 to 4: colours, heading font, theme colours and the home page.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');
const css = read('src', 'style.css');
const [light = '', dark = ''] = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => m[1]!);
const colour = (block: string, name: string) => {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, 'i').exec(block)?.[1];
  if (!hex) throw new Error(`--${name} is not a six-digit hex colour`);
  return hex.toLowerCase();
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('colours', () => {
  it('light mode has the new background', () => {
    expect(colour(light, 'paper')).toBe('#f3f3f9');
  });

  describe.each([
    ['light', light],
    ['dark', dark],
  ])('%s', (_, block) => {
    it.each([
      ...['ink', 'muted', 'danger', 'success'].flatMap((text) => [[text, 'paper'], [text, 'surface']]),
      ['accent-ink', 'accent'],
      ['on-indigo', 'indigo'],
      ['on-both', 'both'],
      ['danger', 'danger-tint'],
    ])('--%s can be read on --%s', (text, behind) => {
      expect(contrast(colour(block, text!), colour(block, behind!))).toBeGreaterThanOrEqual(4.5);
    });

    it.each(['paper', 'surface'])('control borders and the keyboard focus can be seen on --%s', (behind) => {
      expect(contrast(colour(block, 'control'), colour(block, behind))).toBeGreaterThanOrEqual(3);
      expect(contrast(colour(block, 'indigo'), colour(block, behind))).toBeGreaterThanOrEqual(3);
    });
  });
});

describe('heading font', () => {
  it('is a small WOFF2 file of this site, with its licence', () => {
    const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    expect(faces).toHaveLength(1);
    expect(faces[0]).toMatch(/font-family:\s*['"]?Gabarito/);
    const url = /url\(['"]?(\.[^'")]+\.woff2)['"]?\)/.exec(faces[0]!)?.[1];
    expect(url).toBeDefined();
    const path = join(ROOT, 'src', url!);
    const bytes = readFileSync(path);
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(bytes.length).toBeLessThan(40 * 1024);
    const licence = readdirSync(dirname(path)).find((name) => /^(OFL|LICEN[CS]E)/i.test(name));
    expect(licence).toBeDefined();
    expect(readFileSync(join(dirname(path), licence!), 'utf8')).toMatch(/SIL Open Font License/i);
  });
});

describe('theme colours', () => {
  const pages = readdirSync(ROOT).filter((name) => name.endsWith('.html'));

  it.each(pages)('%s: the browser bar has the colour of the page', (name) => {
    const theme = (scheme: string) =>
      new RegExp(`<meta name="theme-color" content="([^"]+)" media="\\(prefers-color-scheme: ${scheme}\\)"`).exec(read(name))?.[1];
    expect(theme('light')).toBe(colour(light, 'paper'));
    expect(theme('dark')).toBe(colour(dark, 'paper'));
  });

  it('so has the installed app', () => {
    const manifest = JSON.parse(read('public', 'manifest.webmanifest'));
    expect(manifest.background_color).toBe(colour(light, 'paper'));
    expect(manifest.theme_color).toBe(colour(light, 'paper'));
  });
});

describe('home page', () => {
  const home = read('index.html');
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  it('makes one claim people can test, and says when it holds', () => {
    const how = /<section class="how"[^>]*>([\s\S]*?)<\/section>/.exec(home)?.[1] ?? '';
    expect(text(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(how)?.[1] ?? '')).toBe('Turn off your wifi. It still works.');
    expect(text(how)).toContain('There is no server to receive your files.');
    expect(text(how)).toContain('works offline once you have used it');
    expect(how).not.toMatch(/how__card/);
  });

  it('has a picture for each task, drawn on the page and hidden from screen readers', () => {
    const nav = /<nav class="tasks" aria-label="Tasks">([\s\S]*?)<\/nav>/.exec(home)?.[1] ?? '';
    const pictures = nav.match(/<svg class="tasks__picture"[^>]*>/g) ?? [];
    // Four since 0011 added Predict a column (edit approved by Natu, 2027-01-01).
    // Five since 0022 added Find odd rows (edit approved by Natu with 0022, 2027-01-01).
    expect(pictures).toHaveLength(5);
    for (const picture of pictures) expect(picture).toMatch(/aria-hidden="true"/);
  });
});
