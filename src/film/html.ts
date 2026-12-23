/**
 * The film as one HTML file that plays anywhere, with no other files and no
 * network. It carries the painter's own code, so it looks the same as the page.
 *
 * It holds the film's figures and how each was worked out, with row numbers, but
 * none of the rows themselves: a film can be passed on without the file.
 */
import { makePainter } from './paint';
import type { Film } from './types';

/** JSON that can sit inside a <script>: no closing tag, comment or line separator gets through. */
export const inScript = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const inText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The little player inside the file. Like the painter, it may use nothing from outside itself. */
function standalone(film: Film, painter: ReturnType<typeof makePainter>) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const canvas = $<HTMLCanvasElement>('film');
  const [play, bar, from] = [$<HTMLButtonElement>('play'), $<HTMLInputElement>('bar'), $('from')];
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let time = 0;
  let on = false;
  let last = 0;
  bar.max = String(film.dur);
  const paint = () => {
    const [W, H] = innerWidth < 640 ? [720, 1080] : [1280, 720];
    if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
    painter.draw(canvas.getContext('2d')!, film, time, { W, H, dark: dark.matches, reduced: calm.matches, paused: !on && time > 0 });
    bar.value = String(time);
  };
  const show = () => {
    play.textContent = on ? 'Pause' : time >= film.dur ? 'Play again' : 'Play';
    from.replaceChildren();
    if (on) return;
    const scene = film.scenes[painter.sceneAt(film, time).index]!;
    const ids = new Set<string>();
    if (scene.hero?.fact) ids.add(scene.hero.fact);
    for (const line of [...(scene.hero ? [{ segments: scene.hero.note }] : []), ...scene.lines]) for (const s of line.segments) if ('f' in s) ids.add(s.f);
    ids.forEach((id) => {
      const fact = film.facts[id]!;
      const item = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = fact.text;
      item.append(name, ` ${fact.how}${fact.exact ? ` Exactly ${fact.exact}.` : ''} Rows ${fact.rowNumbers}.`);
      from.append(item);
    });
  };
  const step = (now: number) => {
    if (!on) return;
    time = Math.min(film.dur, time + Math.min(0.25, (now - last) / 1000));
    last = now;
    if (time >= film.dur) on = false;
    paint();
    if (on) requestAnimationFrame(step);
    else show();
  };
  const toggle = () => {
    if (!on && time >= film.dur) time = 0;
    on = !on;
    last = performance.now();
    show();
    paint();
    if (on) requestAnimationFrame(step);
  };
  play.onclick = canvas.onclick = toggle;
  $('again').onclick = () => {
    time = 0;
    on = false;
    toggle();
  };
  bar.oninput = () => {
    time = Number(bar.value);
    on = false;
    show();
    paint();
  };
  dark.onchange = calm.onchange = window.onresize = paint;
  show();
  paint();
}

export function filmHtml(film: Film): string {
  const script = `const film = ${inScript(film)};\n(${standalone.toString()})(film, (${makePainter.toString()})());`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${inText(film.title)}</title>
<style>
body{margin:0 auto;max-width:64rem;padding:1rem;font:16px/1.5 system-ui,sans-serif;background:#f4f1ea;color:#1a1822}
canvas{display:block;width:100%;height:auto;border-radius:12px;cursor:pointer}
.row{display:flex;gap:.6rem;align-items:center;margin:.75rem 0}
button{min-height:2.75rem;padding:0 1rem;border:1.5px solid;border-radius:10px;background:none;color:inherit;font:inherit;font-weight:650;cursor:pointer}
input{flex:1;min-width:0;accent-color:#ff5533}
li{margin:.35rem 0}
@media(prefers-color-scheme:dark){body{background:#15141b;color:#f1eee6}}
</style>
</head>
<body>
<canvas id="film" width="1280" height="720" role="img" aria-label="${inText(film.title)}, a data film. Every number in it is listed below."></canvas>
<div class="row"><button id="play" type="button">Play</button><button id="again" type="button">Start over</button><input id="bar" type="range" min="0" step="0.01" value="0" aria-label="Place in the film"></div>
<h1 style="font-size:1.1rem">Where these numbers came from</h1>
<ul id="from" aria-live="polite"></ul>
<p><small>Made with blobsmash from one file, in the browser. The file itself is not in here.</small></p>
<script>
${script}
</script>
</body>
</html>
`;
}
