// Nobody has seen these scenes in a browser. This checks what can be worked out: that words stay
// on the canvas, stay readable on a phone, and don't cover each other, at many moments of many films.
import { describe, expect, it } from 'vitest';
import { makePainter } from '../../src/film/paint';
import type { Film } from '../../src/film/types';
import { DEV } from './dev-sets';
import { HELD_OUT } from './held-out-sets';
import { HELD_OUT_2 } from './held-out-sets-2';
import { filmOf } from './judge';
import { csv } from './make';
import { Recorder, type DrawnText } from './recorder';

const painter = makePainter();
const WIDE = { W: 1280, H: 720 };
const TALL = { W: 720, H: 1080 };
const shoot = (film: Film, t: number, size = WIDE, more = {}) => {
  const canvas = new Recorder();
  painter.draw(canvas.ctx, film, t, { ...size, dark: false, reduced: false, paused: false, ...more });
  return canvas;
};
const long = 'Ünreasonably-long-names-without-any-spaces-in-them-at-all';
const LONG = csv(DEV.find((s) => s.name === 'growth-hides-a-fall')!.make(1).split('\n').filter(Boolean).map((l) => l.replace('Wholesale', long).replace('Retail', `${long} two`).replace('Amount', `${long} (USD)`).replace('Segment', long).split(',')));
const FILMS: [string, Film][] = [
  ...[...DEV, ...HELD_OUT, ...HELD_OUT_2].map((s): [string, Film] => [s.name, filmOf(s.make(1), `${s.name}.csv`).film]),
  ['long names', filmOf(LONG, `${long} ${long}.csv`).film],
];

const box = (t: DrawnText) => ({ x: t.x, y: t.y - t.size * 0.74, w: t.w, h: t.size * 0.94 });
const overlap = (a: DrawnText, b: DrawnText) => {
  const [p, q] = [box(a), box(b)];
  return Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 1.5 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 1.5;
};

describe.each([['wide', WIDE], ['tall', TALL]] as const)('%s', (_, size) => {
  it.each(FILMS)('%s: words stay on the canvas and off each other', (_name, film) => {
    const bad: string[] = [];
    for (let t = 0; t <= film.dur; t += 0.8) {
      const texts = shoot(film, t, size).texts.filter((x) => x.kind === 'fill' && x.alpha > 0.4);
      for (const x of texts) if (x.x < 0 || x.x + x.w > size.W + 0.5 || x.y - x.size * 0.74 < 0 || x.y > size.H - 4) bad.push(`${t.toFixed(1)} off: ${x.text}`);
      texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => overlap(a, b) && bad.push(`${t.toFixed(1)} over: ${a.text} | ${b.text}`)));
    }
    expect(bad).toEqual([]);
  });
});

describe('readable', () => {
  it('captions are about 15 px or more on a 320 px phone and 16 px on a 600 px page', () => {
    for (const [, film] of FILMS) {
      for (const [size, css] of [[TALL, 320 - 40], [WIDE, 600]] as const) {
        for (const scene of film.scenes) {
          for (const line of scene.lines) {
            const words = painter.wordsOf(line.segments, film.facts);
            const s = painter.stage(size.W, size.H);
            const { size: px, lines } = painter.fitLines(new Recorder().ctx, words, s.caption, s.capSize, s.capLines);
            expect((px * css) / size.W, lines.map((l) => l.pieces.map((p) => p.text).join('')).join('/')).toBeGreaterThanOrEqual(size === TALL ? 14.8 : 15.9);
          }
        }
      }
    }
  });
  it('never cuts a caption short', () => {
    for (const [name, film] of FILMS) {
      if (name === 'long names') continue;
      for (const size of [WIDE, TALL]) {
        const s = painter.stage(size.W, size.H);
        for (const line of film.scenes.flatMap((x) => x.lines)) {
          const words = painter.wordsOf(line.segments, film.facts);
          const whole = words.map((w) => w.map((p) => p.text).join('')).join('');
          const { lines } = painter.fitLines(new Recorder().ctx, words, s.caption, s.capSize, s.capLines);
          expect(lines.flatMap((l) => l.pieces.map((p) => p.text)).join('')).toBe(whole);
        }
      }
    }
  });
  it('every palette has enough contrast', () => {
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number];
      return (x + 0.05) / (y + 0.05);
    };
    for (const p of Object.values(painter.palettes)) {
      for (const ink of [p.ink, p.soft, p.hotText]) expect(ratio(ink, p.bg)).toBeGreaterThanOrEqual(4.5);
      // The strong dots against the background, and against the dimmed ones by colour and light.
      expect(ratio(p.hot, p.bg)).toBeGreaterThanOrEqual(2.7);
      expect(ratio(p.dot, p.bg)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('motion', () => {
  const { film } = filmOf(DEV[0]!.make(1));
  it('moves every dot between scenes, and none for people who asked for less motion', () => {
    const at = film.scenes[1]!.start + 0.3;
    const places = (t: number, reduced: boolean) => shoot(film, t, WIDE, { reduced }).arcs.filter((a) => a.r < 40).map((a) => `${a.x.toFixed(2)},${a.y.toFixed(2)}`);
    const settled = new Set(places(film.scenes[1]!.start + 5, true));
    const early = places(at + 0.5, true);
    expect(early.length).toBeGreaterThan(100);
    expect(early.filter((p) => !settled.has(p))).toEqual([]);
    expect(places(at, false).filter((p) => !settled.has(p)).length).toBeGreaterThan(20);
  });
  it('keeps the same dots from start to finish', () => {
    const count = film.dots.length;
    expect(count).toBe(320);
    expect(shoot(film, 5).arcs.length).toBe(count);
  });
  it('shows the last frame at the end instead of a blank one', () => {
    const texts = shoot(film, film.dur).texts.filter((t) => t.alpha > 0.9).map((t) => t.text).join(' ');
    expect(texts).toMatch(/why/);
  });
  it('marks the numbers when paused', () => {
    const lines = (paused: boolean) => shoot(film, film.scenes[2]!.start + 6, WIDE, { paused }).ops.filter((o) => o[0] === 'fillRect').length;
    expect(lines(true)).toBeGreaterThan(lines(false));
  });
  it('never shows a number that is not a fact, a date or a name', () => {
    for (const [, f] of FILMS) {
      const known = [...Object.values(f.facts).map((x) => x.text), ...f.periodLabels, ...f.groups.map((g) => g.name), f.title].join(' ');
      for (let t = 0; t < f.dur; t += 1.1) {
        for (const { text } of shoot(f, t).texts) for (const n of text.replace(/…$/, '').match(/\d[\d.,]*\d|\d/g) ?? []) expect(known, `${text} at ${t}`).toContain(n);
      }
    }
  });
});
