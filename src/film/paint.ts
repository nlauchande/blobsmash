/**
 * Draws one moment of the film on a canvas.
 *
 * One cast of dots plays the whole film. Every dot is the same share of the file
 * from start to finish; between scenes they walk from a heap to a line, to
 * groups, and back. The turn of the story floods the stage from the point where
 * it happens. Numbers are never counted up or animated: a number that is shown
 * is a number from the fact book.
 *
 * makePainter() may not use anything outside itself. The standalone HTML film
 * (html.ts) carries this very function as text, so what people save is what
 * they saw. tests/film/export.test.ts runs that text on its own.
 */
import type { Chart, Fact, Film, Scene, Segment } from './types';

export type Ctx = Pick<
  CanvasRenderingContext2D,
  | 'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'arc' | 'rect' | 'clip' | 'fill' | 'stroke' | 'fillRect' | 'fillText' | 'strokeText'
  | 'measureText' | 'setLineDash' | 'globalAlpha' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineCap' | 'lineJoin' | 'font' | 'textAlign' | 'textBaseline'
>;

export interface Look {
  W: number;
  H: number;
  dark: boolean;
  /** For people who asked for less motion: things fade, nothing flies. */
  reduced: boolean;
  paused: boolean;
}
export type Painter = ReturnType<typeof makePainter>;

export function makePainter() {
  interface Palette { bg: string; ink: string; soft: string; dot: string; hot: string; hotText: string; dim: string; rule: string }
  interface Box { x: number; y: number; w: number; h: number }
  interface Dot { x: number; y: number; r: number; a: number; c: string }
  interface Stage { hero: Box; heroSize: number; noteSize: number; plot: Box; axisSize: number; caption: Box; capSize: number; capLines: number; tall: boolean }
  interface Piece { text: string; fact: boolean }

  const PALETTES: Record<'light' | 'dark' | 'floodLight' | 'floodDark', Palette> = {
    light: { bg: '#f4f1ea', ink: '#1a1822', soft: '#5c5869', dot: '#2b23c9', hot: '#ff5533', hotText: '#bf2f0f', dim: '#bdb8cf', rule: '#d3cdbf' },
    dark: { bg: '#15141b', ink: '#f1eee6', soft: '#a9a4b8', dot: '#8f88ff', hot: '#ff6a4d', hotText: '#ff8a70', dim: '#454157', rule: '#353241' },
    floodLight: { bg: '#2b23c9', ink: '#ffffff', soft: '#dcd9ff', dot: '#a9a4ff', hot: '#ffd23f', hotText: '#ffd23f', dim: '#5a53dd', rule: '#4f48d8' },
    floodDark: { bg: '#261fa8', ink: '#ffffff', soft: '#dcd9ff', dot: '#a9a4ff', hot: '#ffd23f', hotText: '#ffd23f', dim: '#5049c9', rule: '#463fbd' },
  };
  const FACE = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const MOVE = 1.1;
  const FADE = 0.35;

  const font = (size: number, weight: number) => `${weight} ${size}px ${FACE}`;
  const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const ease = (t: number) => {
    const x = clamp(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  const hexMix = (a: string, b: string, t: number): string => {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)];
    const part = (shift: number) => Math.round(lerp((x >> shift) & 255, (y >> shift) & 255, t));
    return `#${((1 << 24) | (part(16) << 16) | (part(8) << 8) | part(0)).toString(16).slice(1)}`;
  };
  /** A fixed pseudo-random number per dot, so dots scatter the same way every time. */
  const chance = (i: number, salt: number) => {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  /** Where everything goes. Two shapes: wide, and tall for phones. */
  const stage = (W: number, H: number): Stage => {
    if (W >= H) {
      const k = H / 720;
      const m = 64 * k;
      return {
        hero: { x: m, y: 40 * k, w: W - 2 * m, h: 150 * k }, heroSize: 84 * k, noteSize: 32 * k,
        plot: { x: m, y: 214 * k, w: W - 2 * m, h: 306 * k }, axisSize: 26 * k,
        caption: { x: m, y: 588 * k, w: W - 2 * m, h: 100 * k }, capSize: 36 * k, capLines: 2, tall: false,
      };
    }
    const k = W / 720;
    const m = 44 * k;
    return {
      hero: { x: m, y: 44 * k, w: W - 2 * m, h: 196 * k }, heroSize: 92 * k, noteSize: 36 * k,
      plot: { x: m, y: H - 800 * k, w: W - 2 * m, h: 460 * k }, axisSize: 28 * k,
      caption: { x: m, y: H - 262 * k, w: W - 2 * m, h: 232 * k }, capSize: 40 * k, capLines: 4, tall: true,
    };
  };

  const sceneAt = (film: Film, t: number): { index: number; u: number } => {
    let index = film.scenes.length - 1;
    while (index > 0 && t < film.scenes[index]!.start) index--;
    const scene = film.scenes[index]!;
    return { index, u: clamp(t - scene.start, 0, scene.dur) };
  };
  /** Which caption is up: each one stays until the next begins. */
  const lineAt = (scene: Scene, u: number): number => {
    let at = -1;
    scene.lines.forEach((l, i) => {
      if (u >= l.at - 0.15) at = i;
    });
    return at;
  };
  const paletteOf = (scene: Scene, dark: boolean) => PALETTES[scene.flood ? (dark ? 'floodDark' : 'floodLight') : dark ? 'dark' : 'light'];

  // ── Text ──────────────────────────────────────────────────────────────────

  /** Cuts lines into words; a word can be part plain and part fact ("2024" + "."). */
  const wordsOf = (segments: Segment[], facts: Record<string, Fact>): Piece[][] => {
    const words: Piece[][] = [[]];
    for (const s of segments) {
      const fact = 'f' in s;
      const text = fact ? facts[s.f]!.text : s.t;
      text.split(/(\s+)/).forEach((part) => {
        if (part === '') return;
        if (/^\s+$/.test(part)) words.push([]);
        else words[words.length - 1]!.push({ text: part, fact });
      });
    }
    return words.filter((w) => w.length > 0);
  };

  /** Wraps words to a width, breaking any single word that is wider than the line. */
  const wrap = (ctx: Ctx, words: Piece[][], width: number, size: number): { pieces: (Piece & { x: number })[]; w: number }[] => {
    const measure = (p: Piece) => {
      ctx.font = font(size, p.fact ? 750 : 500);
      return ctx.measureText(p.text).width;
    };
    ctx.font = font(size, 500);
    const space = ctx.measureText('n n').width - ctx.measureText('nn').width;
    const lines: { pieces: (Piece & { x: number })[]; w: number }[] = [{ pieces: [], w: 0 }];
    const fits = words.flatMap((word) => {
      if (word.reduce((s, p) => s + measure(p), 0) <= width) return [word];
      const out: Piece[][] = [[]];
      let used = 0;
      for (const p of word) {
        for (const char of p.text) {
          const w = measure({ text: char, fact: p.fact });
          if (used + w > width * 0.98) {
            out.push([]);
            used = 0;
          }
          used += w;
          const row = out[out.length - 1]!;
          const last = row[row.length - 1];
          if (last && last.fact === p.fact) last.text += char;
          else row.push({ text: char, fact: p.fact });
        }
      }
      return out;
    });
    for (const word of fits) {
      const w = word.reduce((s, p) => s + measure(p), 0);
      let line = lines[lines.length - 1]!;
      if (line.pieces.length && line.w + space + w > width) {
        line = { pieces: [], w: 0 };
        lines.push(line);
      }
      let x = line.pieces.length ? line.w + space : 0;
      for (const p of word) {
        line.pieces.push({ ...p, x });
        x += measure(p);
      }
      line.w = x;
    }
    return lines;
  };

  /** The biggest size at which the words fit; at the smallest, extra lines are cut and end in "…". */
  const fitLines = (ctx: Ctx, words: Piece[][], box: { w: number; h: number }, size: number, most: number) => {
    for (let s = size; ; s -= size * 0.05) {
      const lines = wrap(ctx, words, box.w, s);
      if (lines.length <= most && lines.length * s * 1.28 <= box.h + 1) return { size: s, lines };
      if (s <= size * 0.8) {
        const kept = lines.slice(0, Math.max(1, Math.min(most, Math.floor((box.h + 1) / (s * 1.28)))));
        const last = kept[kept.length - 1]!.pieces;
        if (kept.length < lines.length && last.length) last[last.length - 1]!.text = `${last[last.length - 1]!.text.slice(0, -1)}…`;
        return { size: s, lines: kept };
      }
    }
  };

  /** Shortens one line of text to a width. */
  const cut = (ctx: Ctx, text: string, width: number): string => {
    if (ctx.measureText(text).width <= width) return text;
    let chars = [...text];
    while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > width) chars = chars.slice(0, -1);
    return `${chars.join('').trimEnd()}…`;
  };

  const drawLines = (ctx: Ctx, lines: ReturnType<typeof wrap>, x: number, y: number, size: number, plain: string, strong: string, underline: boolean) => {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    lines.forEach((line, i) => {
      const base = y + size * 0.95 + i * size * 1.28;
      for (const p of line.pieces) {
        ctx.font = font(size, p.fact ? 750 : 500);
        ctx.fillStyle = p.fact ? strong : plain;
        ctx.fillText(p.text, x + p.x, base);
        if (underline && p.fact) ctx.fillRect(x + p.x, base + size * 0.14, ctx.measureText(p.text).width, Math.max(2, size * 0.06));
      }
    });
  };

  /** Puts small labels near points without letting them cover each other or leave the box. */
  const placer = (box: Box) => {
    const taken: Box[] = [];
    const hits = (a: Box) => taken.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
    return {
      taken,
      place: (x: number, y: number, w: number, h: number, gap: number): Box => {
        const left = clamp(x - w / 2, box.x, Math.max(box.x, box.x + box.w - w));
        const right = Math.max(box.x, box.x + box.w - w);
        const slide = (d: number): [number, number] => [clamp(left + d, box.x, right), y - gap - h];
        // Above the point, then slid along above the line, and only then below it.
        const tries: [number, number][] = [slide(0), slide(-w * 0.55), slide(w * 0.55), slide(-w * 1.05), slide(w * 1.05), [left, y + gap]];
        for (let step = 1; step < 9; step++) tries.push([left, y - gap - h - step * h * 0.6], [left, y + gap + step * h * 0.6]);
        let best: Box | undefined;
        for (const [tx, ty] of tries) {
          const spot = { x: tx, y: clamp(ty, box.y, box.y + box.h - h), w, h };
          best ??= spot;
          if (!hits(spot)) {
            taken.push(spot);
            return spot;
          }
        }
        taken.push(best!);
        return best!;
      },
    };
  };

  // ── Charts: scales ────────────────────────────────────────────────────────

  type LinesChart = Extract<Chart, { type: 'lines' }>;

  const shown = (chart: Chart, p: number) => (chart.type === 'time' || chart.type === 'lines' ? p <= (chart.until ?? Infinity) : true) && !(chart.type === 'time' && chart.removed?.includes(p));

  const pairOf = (film: Film, chart: LinesChart): [(number | null)[], (number | null)[]] => {
    const a = film.groups[chart.a]!.values;
    if (chart.b !== 'rest') return [a, film.groups[chart.b]!.values];
    return [a, film.series.map((v, i) => (v === null ? null : v - (a[i] ?? 0)))];
  };

  /** Lowest and highest value a chart has to show. Sums always start at zero. */
  const rangeOf = (film: Film, chart: Chart): [number, number] => {
    const all: number[] = [];
    if (chart.type === 'lines') for (const s of pairOf(film, chart)) s.forEach((v, p) => v !== null && shown(chart, p) && all.push(v));
    else {
      film.series.forEach((v, p) => v !== null && shown(chart, p) && all.push(v));
      if (chart.type === 'time') chart.levels?.forEach((l) => all.push(l.y));
    }
    if (all.length === 0) return [0, 1];
    let [lo, hi] = [Math.min(...all), Math.max(...all)];
    if (film.stacked) return [0, hi || 1];
    const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1;
    return [lo - pad, hi + pad * 0.4];
  };

  interface Plot { x: (p: number) => number; y: (v: number) => number; base: number; col: number; box: Box }
  /** Leaves room above the highest point for its label. */
  const plotOf = (film: Film, box: Box, range: [number, number], size: number): Plot => {
    const n = Math.max(1, film.series.length);
    const col = box.w / n;
    const top = box.y + size * 2.9;
    const base = box.y + box.h;
    return { x: (p) => box.x + (p + 0.5) * col, y: (v) => base - ((v - range[0]) / (range[1] - range[0] || 1)) * (base - top), base, col, box };
  };

  // ── Charts: where the dots stand ──────────────────────────────────────────

  /** Stands `count` dots in a box from the bottom up, or from the left when `side` is set. */
  const pack = (count: number, box: Box, gap: number, side: boolean): [number, number][] => {
    const across = Math.max(1, Math.round((side ? box.h : box.w) / gap));
    const rows = Math.max(1, Math.ceil(count / across));
    return Array.from({ length: count }, (_, k) => {
      const [i, j] = [k % across, Math.floor(k / across)];
      const wide = j === rows - 1 && count % across ? count % across : across;
      const a = (i + 0.5 + (across - wide) / 2) / across;
      const b = (j + 0.5) / rows;
      return side ? [box.x + b * box.w, box.y + a * box.h] : [box.x + a * box.w, box.y + box.h - b * box.h];
    });
  };

  /** Shares dots over slots by weight, whole dots only. */
  const deal = (count: number, weights: number[]): number[] => {
    const total = weights.reduce((s, w) => s + w, 0) || 1;
    const out: number[] = [];
    let sum = 0;
    weights.forEach((w, k) => {
      const from = Math.round((sum / total) * count);
      sum += w;
      const to = Math.round((sum / total) * count);
      for (let i = from; i < to; i++) out.push(k);
    });
    while (out.length < count) out.push(weights.length - 1);
    return out;
  };

  const field = (film: Film, s: Stage, W: number, t: number): { x: number; y: number; r: number }[] => {
    const R = s.tall ? s.plot.h * 0.44 : 214 * (s.capSize / 36);
    const [cx, cy] = s.tall ? [W / 2, s.plot.y + s.plot.h * 0.5] : [W - s.hero.x - R - 10, s.hero.y + R + 30];
    const n = film.dots.length;
    const step = R / Math.sqrt(n);
    return film.dots.map((_, i) => {
      const angle = i * 2.399963 + t * 0.03;
      const d = step * Math.sqrt(i + 0.5);
      return { x: cx + d * Math.cos(angle), y: cy + d * Math.sin(angle), r: Math.min(step * 0.72, 16) };
    });
  };

  const rowsOf = (film: Film, s: Stage) => {
    const n = Math.max(1, film.groups.length);
    const h = Math.min(s.plot.h / n, s.tall ? 92 : 62);
    const top = s.plot.y + (s.plot.h - h * n) / 2;
    return { h, y: (g: number) => top + g * h };
  };
  const nameWidth = (ctx: Ctx, film: Film, s: Stage) => {
    ctx.font = font(s.axisSize, 650);
    return Math.min(s.plot.w * 0.34, Math.max(...film.groups.map((g) => ctx.measureText(g.name).width), 1)) + s.axisSize * 0.7;
  };
  const barOf = (ctx: Ctx, film: Film, s: Stage, chart: Extract<Chart, { type: 'piles' }>) => {
    const left = nameWidth(ctx, film, s);
    // Room for the amount at the end of the leading bar, however long it is.
    ctx.font = font(s.axisSize * 1.15, 800);
    const amount = chart.value ? ctx.measureText(film.facts[chart.value]!.text).width + s.axisSize * 0.8 : 0;
    const room = Math.max(12, s.plot.w - left - Math.max(s.axisSize * 5.5, amount));
    const totals = chart.sizes ?? film.groups.map((g) => g.total);
    const [lo, hi] = [Math.min(0, ...totals), Math.max(...totals.map(Math.abs), 1e-9)];
    return { x: s.plot.x + left, w: (g: number) => Math.max(6, ((totals[g]! - lo) / (hi - lo || 1)) * room) };
  };

  /** One place, size and colour for every dot, for a scene at a moment. */
  const dotsFor = (ctx: Ctx, film: Film, scene: Scene, s: Stage, look: Look, pal: Palette, range: [number, number], u: number): Dot[] => {
    const { chart } = scene;
    const still = look.reduced ? 0 : scene.start + u;
    const smallest = 2.2 * (s.axisSize / 26);
    if (chart.type === 'field' || (chart.type === 'time' && film.series.length === 0)) return field(film, s, look.W, still).map((d) => ({ ...d, a: 1, c: pal.dot }));

    if (chart.type === 'checklist') {
      const y = s.plot.y + s.plot.h - 6;
      return film.dots.map((_, i) => ({ x: s.plot.x + ((i + 0.5) / film.dots.length) * s.plot.w, y, r: smallest, a: 0.8, c: pal.dim }));
    }

    if (chart.type === 'piles') {
      const [rows, bar] = [rowsOf(film, s), barOf(ctx, film, s, chart)];
      const by = film.groups.map(() => [] as number[]);
      if (chart.sizes) deal(film.dots.length, chart.sizes).forEach((g, i) => by[g]!.push(i));
      else film.dots.forEach(([, g], i) => by[Math.min(g, by.length - 1)]?.push(i));
      const thick = rows.h * 0.62;
      const area = film.groups.reduce((sum, _, g) => sum + bar.w(g) * thick, 0) / Math.max(1, film.dots.length);
      const gap = clamp(Math.sqrt(area), 5, thick / 2);
      const out: Dot[] = new Array<Dot>(film.dots.length);
      by.forEach((own, g) => {
        const spots = pack(own.length, { x: bar.x, y: rows.y(g) + (rows.h - thick) / 2, w: bar.w(g), h: thick }, gap, true);
        own.forEach((i, k) => (out[i] = { x: spots[k]![0], y: spots[k]![1], r: Math.max(smallest, gap * 0.43), a: 1, c: g === chart.hero ? pal.hot : chart.hero < 0 ? pal.dot : pal.dim }));
      });
      return out;
    }

    if (chart.type === 'season') {
      const n = chart.values.length;
      const col = s.plot.w / n;
      const top = s.plot.y + s.axisSize * 2.4;
      const base = s.plot.y + s.plot.h;
      const hi = Math.max(...chart.values, 1e-9);
      const slot = deal(film.dots.length, chart.weights);
      const height = (k: number) => (chart.values[k]! / hi) * (base - top);
      const area = chart.values.reduce((sum, _, k) => sum + height(k) * col * 0.74, 0) / film.dots.length;
      const gap = Math.min(Math.sqrt(area), col * 0.74);
      const out: Dot[] = [];
      for (let k = 0; k < n; k++) {
        const own = slot.filter((x) => x === k).length;
        for (const [x, y] of pack(own, { x: s.plot.x + (k + 0.13) * col, y: base - height(k), w: col * 0.74, h: height(k) }, gap, false)) out.push({ x, y, r: clamp(gap * 0.42, smallest, 14), a: 1, c: k === chart.peak ? pal.hot : pal.dim });
      }
      return out;
    }

    const plot = plotOf(film, s.plot, range, s.axisSize);
    if (chart.type === 'lines') {
      const [a, b] = pairOf(film, chart);
      return film.dots.map(([p, g], i) => {
        const mine = g === chart.a;
        const theirs = chart.b === 'rest' ? !mine : g === chart.b;
        const v = (mine ? a : b)[p];
        const x = plot.x(p) + (chance(i, 1) - 0.5) * plot.col * 0.9;
        const seen = shown(chart, p) && v !== null && v !== undefined;
        if (!mine && !theirs) return { x, y: plot.base - chance(i, 2) * 12, r: smallest, a: seen ? 0.5 : 0, c: pal.dim };
        // The heap under a line, thinner towards the bottom, so the line itself stays clear.
        const y = v === null || v === undefined ? plot.base : lerp(plot.y(v), plot.base, 0.05 + 0.3 * chance(i, 2));
        return { x, y, r: smallest * 1.9, a: seen ? (mine ? 0.9 : 0.6) : 0, c: mine ? pal.hot : pal.dot };
      });
    }

    // Time: columns of dots that stand as high as the value, biggest group at the bottom, the leading one on top.
    const by = film.series.map(() => [] as number[]);
    film.dots.forEach(([p], i) => by[p]!.push(i));
    const wide = plot.col * 0.8;
    const visible = film.series.map((v) => v ?? 0);
    const area = visible.reduce((sum, v) => sum + Math.max(0, plot.base - plot.y(v)) * wide, 0) / film.dots.length;
    const gap = Math.min(Math.sqrt(area) || 8, wide);
    const r = clamp(gap * 0.42, smallest, 13);
    const lifted = ease((u - 1.6) / 0.9);
    const out: Dot[] = new Array<Dot>(film.dots.length);
    by.forEach((own, p) => {
      const v = film.series[p];
      const gone = chart.removed?.includes(p) ?? false;
      const later = p > (chart.until ?? Infinity);
      const inHot = !chart.hot || (p >= chart.hot[0] && p <= chart.hot[1]);
      const marked = chart.marks.some((m) => m.i === p);
      const top = v === null || v === undefined ? plot.base : plot.y(v);
      const order = chart.hero === undefined ? own : [...own].sort((i, j) => Number(film.dots[i]![1] === chart.hero) - Number(film.dots[j]![1] === chart.hero));
      const spots = film.stacked
        ? pack(own.length, { x: plot.x(p) - wide / 2, y: top, w: wide, h: Math.max(1, plot.base - top) }, gap, false)
        : own.map((i): [number, number] => [plot.x(p) + (chance(i, 1) - 0.5) * wide, top + (chance(i, 2) - 0.5) * 44 * (s.axisSize / 26)]);
      order.forEach((i, k) => {
        const strong = chart.hero !== undefined ? film.dots[i]![1] === chart.hero : chart.hot ? inHot : marked;
        const c = strong ? pal.hot : chart.hot || chart.hero !== undefined ? pal.dim : pal.dot;
        const [x, y] = spots[k]!;
        const fly = gone && !look.reduced ? lifted * (120 + 90 * chance(i, 3)) : 0;
        out[i] = { x: x + (gone && !look.reduced ? lifted * 50 * (chance(i, 4) - 0.5) : 0), y: y - fly, r, a: later ? 0 : gone ? 1 - lifted : 1, c };
      });
    });
    return out;
  };

  // ── Charts: lines and labels ──────────────────────────────────────────────

  /** Draws a series as a line, with a break where there is no value and a dashed bridge over lifted periods. */
  const stroke = (ctx: Ctx, plot: Plot, values: (number | null)[], upTo: number, colour: (p: number) => string, width: number, skip: number[] = []) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width;
    let last: [number, number, number] | undefined;
    for (let p = 0; p < values.length && p <= upTo + 1; p++) {
      const v = values[p];
      if (v === null || v === undefined) {
        last = undefined;
        continue;
      }
      if (skip.includes(p)) continue;
      const [x, y] = [plot.x(p), plot.y(v)];
      if (last) {
        const share = clamp((upTo - last[2]) / (p - last[2]));
        if (share > 0) {
          ctx.strokeStyle = colour(p);
          ctx.setLineDash(p - last[2] > 1 ? [width * 1.6, width * 2.2] : []);
          ctx.beginPath();
          ctx.moveTo(last[0], last[1]);
          ctx.lineTo(lerp(last[0], x, share), lerp(last[1], y, share));
          ctx.stroke();
        }
      }
      last = [x, y, p];
    }
    ctx.setLineDash([]);
  };

  /** Text with a rim in the background colour, so it reads on top of dots. */
  const rimmed = (ctx: Ctx, text: string, x: number, y: number, size: number, fill: string, bg: string) => {
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.32;
    ctx.strokeStyle = bg;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  };

  const label = (ctx: Ctx, place: ReturnType<typeof placer>, pal: Palette, x: number, y: number, size: number, parts: { text: string; weight: number; fill: string }[], gap: number) => {
    const widths = parts.map((p) => {
      ctx.font = font(size, p.weight);
      return ctx.measureText(p.text).width;
    });
    const h = parts.length * size * 1.2;
    const spot = place.place(x, y, Math.max(...widths) + 8, h, gap);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    parts.forEach((p, i) => {
      ctx.font = font(size, p.weight);
      rimmed(ctx, p.text, spot.x + 4 + (Math.max(...widths) - widths[i]!) / 2, spot.y + size * 0.95 + i * size * 1.2, size, p.fill, pal.bg);
    });
  };

  const axis = (ctx: Ctx, film: Film, plot: Plot, s: Stage, pal: Palette, last: number) => {
    ctx.fillStyle = pal.rule;
    ctx.fillRect(plot.box.x, plot.base + 2, plot.box.w, Math.max(2, s.axisSize * 0.08));
    ctx.font = font(s.axisSize, 500);
    ctx.fillStyle = pal.soft;
    ctx.textBaseline = 'alphabetic';
    const y = plot.base + s.axisSize * 1.35;
    ctx.textAlign = 'left';
    ctx.fillText(film.periodLabels[0]!, plot.box.x, y);
    if (last < film.series.length - 1) return;
    ctx.textAlign = 'right';
    ctx.fillText(film.periodLabels[film.series.length - 1]!, plot.box.x + plot.box.w, y);
  };

  const drawChart = (ctx: Ctx, film: Film, scene: Scene, s: Stage, look: Look, pal: Palette, range: [number, number], u: number) => {
    const { chart } = scene;
    const f = (id: string | undefined) => (id ? film.facts[id]!.text : '');
    const size = s.axisSize;
    const arrive = look.reduced ? ease(u / 0.6) : ease((u - 0.7) / 0.6);
    if (chart.type === 'time' && film.series.length > 0) {
      const plot = plotOf(film, s.plot, range, size);
      const from = 0;
      const to = Math.min(chart.until ?? Infinity, film.series.length - 1);
      const time = Math.max(2, scene.dur * 0.5);
      const head = chart.drawOn && !look.reduced ? lerp(from, to, ease((u - 0.6) / time)) : to;
      ctx.globalAlpha = arrive;
      axis(ctx, film, plot, s, pal, to);
      const place = placer(s.plot);
      /** The highest the line gets within a label's width, so labels sit above all of it. */
      const above = (x: number, y: number, half: number) => {
        const mid = clamp(x, s.plot.x + half, s.plot.x + s.plot.w - half);
        return film.series.reduce<number>((top, v, p) => (v !== null && p <= to && !(chart.removed?.includes(p) && u > 1.6) && Math.abs(plot.x(p) - mid) < half + plot.col * 0.5 ? Math.min(top, plot.y(v)) : top), y);
      };
      if (!film.stacked) {
        ctx.font = font(size * 0.85, 500);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        const text = 'The scale does not start at zero';
        place.taken.push({ x: s.plot.x, y: s.plot.y, w: ctx.measureText(text).width, h: size });
        rimmed(ctx, text, s.plot.x, s.plot.y + size * 0.8, size * 0.85, pal.soft, pal.bg);
      }
      stroke(ctx, plot, film.series, head, (p) => (chart.hot && (p <= chart.hot[0] || p > chart.hot[1]) ? pal.soft : pal.ink), size * 0.17, u > 1.6 || look.reduced ? chart.removed : []);
      for (const l of chart.levels ?? []) {
        const a = arrive * ease((head - l.from) / Math.max(1, l.to - l.from) - 0.2);
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        ctx.strokeStyle = pal.hotText;
        ctx.lineWidth = size * 0.14;
        ctx.setLineDash([size * 0.5, size * 0.35]);
        ctx.beginPath();
        ctx.moveTo(plot.x(l.from) - plot.col / 2, plot.y(l.y));
        ctx.lineTo(plot.x(l.to) + plot.col / 2, plot.y(l.y));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = font(size, 750);
        const half = ctx.measureText(f(l.fact)).width / 2 + 6;
        // Near the start of its stretch, out of the way of whatever happens in the middle.
        const lx = Math.min(plot.x(l.from) - plot.col / 2 + half, (plot.x(l.from) + plot.x(l.to)) / 2);
        label(ctx, place, pal, lx, above(lx, plot.y(l.y), half), size, [{ text: f(l.fact), weight: 750, fill: pal.hotText }], size * 0.5);
      }
      for (const m of chart.marks) {
        const v = film.series[m.i];
        if (v === null || v === undefined) continue;
        const a = arrive * ease((head - m.i + 0.6) * 1.5);
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        const [x, y] = [plot.x(m.i), plot.y(v)];
        ctx.lineWidth = size * 0.16;
        ctx.strokeStyle = pal.ink;
        ctx.fillStyle = pal.bg;
        ctx.beginPath();
        ctx.arc(x, y, size * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const parts = [...(m.value ? [{ text: f(m.value), weight: 750, fill: pal.hotText }] : []), ...(m.label ? [{ text: film.periodLabels[m.i]!, weight: 550, fill: pal.ink }] : [])];
        if (parts.length) {
          // Sit above the line all along the label, not only above its own point.
          const half = Math.max(...parts.map((q) => ((ctx.font = font(size, q.weight)), ctx.measureText(q.text).width))) / 2 + 6;
          const over = above(x, y, half);
          label(ctx, place, pal, x, over, size, parts, size * 0.6);
        }
      }
      for (const p of chart.removed ?? []) {
        const v = film.series[p];
        if (v === null || v === undefined) continue;
        ctx.globalAlpha = ease((u - 1.6) / 0.6);
        ctx.strokeStyle = pal.hotText;
        ctx.lineWidth = size * 0.12;
        ctx.setLineDash([size * 0.3, size * 0.3]);
        ctx.beginPath();
        ctx.rect(plot.x(p) - plot.col * 0.45, s.plot.y + size * 2.6, plot.col * 0.9, plot.base - s.plot.y - size * 2.6);
        ctx.stroke();
        ctx.setLineDash([]);
        label(ctx, place, pal, plot.x(p), s.plot.y + size * 2.4, size, [{ text: `${film.periodLabels[p]} left out`, weight: 650, fill: pal.hotText }], size * 0.3);
      }
    } else if (chart.type === 'lines') {
      const plot = plotOf(film, s.plot, range, size);
      const to = Math.min(chart.until ?? Infinity, film.series.length - 1);
      const begin = scene.flood && chart.mark !== undefined && chart.mark > 0 ? Math.max(0, chart.mark - 1) : 0;
      const head = look.reduced ? to : lerp(begin, to, ease((u - 0.7) / Math.max(2, scene.dur * 0.35)));
      const [a, b] = pairOf(film, chart);
      ctx.globalAlpha = arrive;
      axis(ctx, film, plot, s, pal, to);
      if (chart.mark !== undefined && chart.mark >= 0) {
        ctx.strokeStyle = pal.soft;
        ctx.lineWidth = size * 0.1;
        ctx.setLineDash([size * 0.3, size * 0.3]);
        ctx.beginPath();
        ctx.moveTo(plot.x(chart.mark), s.plot.y + size * 2.4);
        ctx.lineTo(plot.x(chart.mark), plot.base);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      stroke(ctx, plot, b, head, () => pal.ink, size * 0.17);
      stroke(ctx, plot, a, head, () => pal.hotText, size * 0.24);
      const place = placer(s.plot);
      const names = [chart.names[0] ? f(chart.names[0]) : 'Everything else', chart.names[1] ? f(chart.names[1]) : 'Everything else'];
      const at = Math.max(0, Math.min(to, Math.round(head * 0.8)));
      const [va, vb] = [a[at] ?? 0, b[at] ?? 0];
      ctx.globalAlpha = arrive * ease((u - 1.2) / 0.6);
      // The upper line is labelled above and the lower one below, so the names never swap lines.
      const put = (values: (number | null)[], text: string, fill: string, above: boolean) => {
        ctx.font = font(size, 700);
        const w = Math.min(ctx.measureText(text).width, s.plot.w * 0.5) + 8;
        const x = clamp(plot.x(at) - w / 2, s.plot.x, s.plot.x + s.plot.w - w);
        // Clear of its own line all along the word.
        const along = values.flatMap((v, p) => (v !== null && p <= to && plot.x(p) > x - plot.col && plot.x(p) < x + w + plot.col ? [plot.y(v)] : []));
        const edge = along.length ? (above ? Math.min(...along) : Math.max(...along)) : plot.y(0);
        const y = clamp(above ? edge - size * 1.6 : edge + size * 0.4, s.plot.y, s.plot.y + s.plot.h - size * 1.3);
        const spot = { x, y, w, h: size * 1.25 };
        // Off the other name: past it on this line's own side, and on its far side when the chart ends there.
        const covers = () => place.taken.some((t) => spot.y < t.y + t.h && t.y < spot.y + spot.h && spot.x < t.x + t.w && t.x < spot.x + spot.w);
        for (const side of above ? [-1, 1] : [1, -1]) if (covers()) spot.y = clamp(place.taken[0]!.y + side * size * 1.35, s.plot.y, s.plot.y + s.plot.h - size * 1.3);
        place.taken.push(spot);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        rimmed(ctx, cut(ctx, text, s.plot.w * 0.5), spot.x + 4, spot.y + size * 0.95, size, fill, pal.bg);
      };
      put(a, names[0]!, pal.hotText, va >= vb);
      put(b, names[1]!, pal.ink, vb > va);
    } else if (chart.type === 'piles') {
      const [rows, bar] = [rowsOf(film, s), barOf(ctx, film, s, chart)];
      ctx.globalAlpha = arrive;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      film.groups.forEach((g, i) => {
        const hero = i === chart.hero;
        ctx.font = font(size, hero ? 750 : 550);
        ctx.fillStyle = hero ? pal.hotText : pal.ink;
        ctx.fillText(cut(ctx, g.name, bar.x - s.plot.x - size * 0.5), s.plot.x, rows.y(i) + rows.h / 2);
        if (hero && chart.value) {
          ctx.font = font(size * 1.15, 800);
          ctx.fillText(f(chart.value), bar.x + bar.w(i) + size * 0.6, rows.y(i) + rows.h / 2);
        }
      });
    } else if (chart.type === 'season') {
      const n = chart.values.length;
      const col = s.plot.w / n;
      ctx.globalAlpha = arrive;
      ctx.fillStyle = pal.rule;
      ctx.fillRect(s.plot.x, s.plot.y + s.plot.h + 2, s.plot.w, Math.max(2, size * 0.08));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const widest = Math.max(...chart.labels.map((t) => ((ctx.font = font(size, 750)), ctx.measureText(t).width)));
      const every = widest > col * 0.96 ? 2 : 1;
      chart.labels.forEach((text, k) => {
        const hero = k === chart.peak;
        // On a phone twelve names don't fit: show every other one, and always the peak.
        if (every === 2 && !hero && (k % 2 !== chart.peak % 2)) return;
        ctx.font = font(size, hero ? 750 : 500);
        ctx.fillStyle = hero ? pal.hotText : pal.soft;
        ctx.fillText(text, clamp(s.plot.x + (k + 0.5) * col, s.plot.x + widest / 2, s.plot.x + s.plot.w - widest / 2), s.plot.y + s.plot.h + size * 1.35);
      });
    } else if (chart.type === 'checklist') {
      const n = chart.items.length;
      const cols = s.tall || n < 4 ? 1 : 2;
      const per = Math.ceil(n / cols);
      const h = Math.min((s.plot.h - 30) / per, size * 2.4);
      chart.items.forEach((item, i) => {
        const x = s.plot.x + Math.floor(i / per) * (s.plot.w / cols);
        const y = s.plot.y + (i % per) * h + h / 2;
        ctx.globalAlpha = look.reduced ? arrive : ease((u - 0.8 - i * 0.45) / 0.4);
        ctx.strokeStyle = pal.hotText;
        ctx.lineWidth = size * 0.16;
        ctx.lineCap = 'round';
        const q = size * 0.28;
        ctx.beginPath();
        ctx.moveTo(x + size * 0.5 - q, y - q);
        ctx.lineTo(x + size * 0.5 + q, y + q);
        ctx.moveTo(x + size * 0.5 + q, y - q);
        ctx.lineTo(x + size * 0.5 - q, y + q);
        ctx.stroke();
        ctx.font = font(size, 550);
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(cut(ctx, item.text, s.plot.w / cols - size * 2), x + size * 1.35, y);
      });
    }
    ctx.globalAlpha = 1;
  };

  /** The point a scene is about, where a flood starts. */
  const focusOf = (ctx: Ctx, film: Film, scene: Scene, s: Stage, W: number): [number, number] => {
    const { chart } = scene;
    if (chart.type === 'time' && film.series.length) {
      const plot = plotOf(film, s.plot, rangeOf(film, chart), s.axisSize);
      const p = chart.marks[0]?.i ?? chart.hot?.[0] ?? film.series.length - 1;
      return [plot.x(p), plot.y(film.series[p] ?? 0)];
    }
    if (chart.type === 'lines') {
      const plot = plotOf(film, s.plot, rangeOf(film, chart), s.axisSize);
      const p = chart.mark !== undefined && chart.mark >= 0 ? chart.mark : film.series.length - 1;
      return [plot.x(p), plot.y(film.groups[chart.a]!.values[p] ?? 0)];
    }
    if (chart.type === 'piles' && chart.hero >= 0) return [barOf(ctx, film, s, chart).x, rowsOf(film, s).y(chart.hero) + rowsOf(film, s).h / 2];
    if (chart.type === 'season') return [s.plot.x + ((chart.peak + 0.5) / chart.values.length) * s.plot.w, s.plot.y + s.plot.h * 0.4];
    return [W / 2, s.plot.y + s.plot.h / 2];
  };

  const drawHero = (ctx: Ctx, film: Film, scene: Scene, s: Stage, look: Look, pal: Palette, u: number, wait: number) => {
    const { hero } = scene;
    if (!hero) return;
    const shift = look.reduced ? 0 : (1 - ease((u - wait) / 0.7)) * s.noteSize;
    ctx.globalAlpha = Math.min(ease((u - wait - 0.1) / 0.5), clamp((scene.dur - u) / FADE));
    const isField = scene.chart.type === 'field' || (scene.chart.type === 'time' && film.series.length === 0);
    // In the wide shape the heap of dots stands on the right, so the words keep left.
    const width = isField && !s.tall ? s.hero.w * 0.56 : s.hero.w;
    const text = hero.fact ? film.facts[hero.fact]!.text : (hero.text ?? '');
    let size = s.heroSize;
    ctx.font = font(size, 800);
    while (size > s.heroSize * 0.5 && ctx.measureText(text).width > width) {
      size -= 2;
      ctx.font = font(size, 800);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = hero.fact ? pal.hotText : pal.ink;
    ctx.fillText(cut(ctx, text, width), s.hero.x, s.hero.y + s.heroSize * 0.85 + shift);
    const top = s.hero.y + s.heroSize * 1.06;
    const note = fitLines(ctx, wordsOf(hero.note, film.facts), { w: width, h: s.hero.y + s.hero.h - top + s.noteSize * (isField ? 1.4 : 0) }, s.noteSize, s.tall || isField ? 2 : 1);
    drawLines(ctx, note.lines, s.hero.x, top + shift, note.size, pal.soft, pal.ink, look.paused);
    ctx.globalAlpha = 1;
  };

  const drawCaption = (ctx: Ctx, film: Film, scene: Scene, s: Stage, look: Look, pal: Palette, u: number) => {
    const at = lineAt(scene, u);
    if (at < 0) return;
    const line = scene.lines[at]!;
    const { lines, size } = fitLines(ctx, wordsOf(line.segments, film.facts), s.caption, s.capSize, s.capLines);
    ctx.globalAlpha = Math.min(clamp((u - line.at + 0.1) / 0.25), at === scene.lines.length - 1 ? clamp((scene.dur - u) / FADE + (u >= scene.dur && scene === film.scenes[film.scenes.length - 1] ? 1 : 0)) : 1);
    drawLines(ctx, lines, s.caption.x, s.caption.y, size, pal.ink, pal.hotText, look.paused);
    ctx.globalAlpha = 1;
  };

  // ── One frame ─────────────────────────────────────────────────────────────

  const draw = (ctx: Ctx, film: Film, time: number, look: Look): void => {
    const { W, H } = look;
    const s = stage(W, H);
    const end = time >= film.dur;
    const { index, u: at } = sceneAt(film, time);
    const scene = film.scenes[index]!;
    // The last frame stays up instead of fading out.
    const u = end || (index === film.scenes.length - 1 && at > scene.dur - FADE) ? Math.min(at, scene.dur - FADE) : at;
    const before = film.scenes[index - 1];
    const [pal, old] = [paletteOf(scene, look.dark), before ? paletteOf(before, look.dark) : paletteOf(scene, look.dark)];

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    const turning = before !== undefined && pal.bg !== old.bg && u < MOVE;
    ctx.fillStyle = turning ? old.bg : pal.bg;
    ctx.fillRect(0, 0, W, H);
    if (turning) {
      ctx.fillStyle = pal.bg;
      if (look.reduced) {
        ctx.globalAlpha = ease(u / 0.6);
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      } else {
        const [fx, fy] = focusOf(ctx, film, scene.flood ? scene : before, s, W);
        const reach = Math.hypot(Math.max(fx, W - fx), Math.max(fy, H - fy));
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(0.1, reach * ease(u / MOVE)), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // The scale follows what is on screen: it opens up when something bigger arrives.
    const wanted = rangeOf(film, scene.chart);
    const had = before && before.chart.type === scene.chart.type ? rangeOf(film, before.chart) : wanted;
    const lifts = scene.chart.type === 'time' && scene.chart.removed?.length ? 2 : 0;
    const k = look.reduced ? 1 : ease((u - lifts) / 1.2);
    const range: [number, number] = [lerp(had[0], wanted[0], k), lerp(had[1], wanted[1], k)];

    const now = dotsFor(ctx, film, scene, s, look, pal, range, u);
    let then: Dot[] | undefined;
    if (u < MOVE + 0.5) {
      if (before) then = dotsFor(ctx, film, before, s, look, old, had, before.dur);
      // The film opens with the dots falling in.
      else then = now.map((d, i) => ({ ...d, y: look.reduced ? d.y : d.y - H * (0.9 + 0.5 * chance(i, 5)), a: look.reduced ? 0 : 1 }));
    }
    const batches = new Map<string, Dot[]>();
    now.forEach((d, i) => {
      const from = then?.[i];
      let dot = d;
      if (from) {
        const e = look.reduced ? ease(u / 0.6) : ease((u - 0.5 * chance(i, 6)) / MOVE);
        dot = look.reduced ? { ...d, a: d.a * e } : { x: lerp(from.x, d.x, e), y: lerp(from.y, d.y, e), r: lerp(from.r, d.r, e), a: lerp(from.a, d.a, e), c: hexMix(from.c, d.c, e) };
      }
      if (dot.a <= 0.02) return;
      const key = `${dot.c}|${Math.round(dot.a * 20)}`;
      const batch = batches.get(key);
      if (batch) batch.push(dot);
      else batches.set(key, [dot]);
    });
    for (const [key, dots] of batches) {
      const [colour, alpha] = key.split('|');
      ctx.fillStyle = colour!;
      ctx.globalAlpha = Number(alpha) / 20;
      ctx.beginPath();
      for (const d of dots) {
        ctx.moveTo(d.x + d.r, d.y);
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    drawChart(ctx, film, scene, s, look, pal, range, u);
    // Words in the new colours wait until the flood has reached them.
    drawHero(ctx, film, scene, s, look, pal, u, before && pal.bg !== old.bg ? 0.75 : 0);
    drawCaption(ctx, film, scene, s, look, pal, u);
    ctx.restore();
  };

  return { draw, sceneAt, lineAt, stage, wrap, wordsOf, fitLines, placer, palettes: PALETTES };
}
