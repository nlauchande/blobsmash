/** The charts in RESULTS.md: a dot per engine and question on a log scale, as an SVG file. */
import type { Cell } from '#bench/report';

interface Input {
  title: string;
  questions: string[];
  cell: (engine: string, question: string) => Cell | undefined;
  names: Record<string, string>;
}

/** Colour is the tool; a hollow dot is the same tool on one thread. Grey is only there for scale. */
const MARKS = [
  { engine: 'blobsmash', colour: 'c1', hollow: false },
  { engine: 'pandas', colour: 'c2', hollow: false },
  { engine: 'polars', colour: 'c3', hollow: false },
  { engine: 'polars-1t', colour: 'c3', hollow: true },
  { engine: 'duckdb-1t', colour: 'c0', hollow: true },
];
const STYLE = `
  text { font: 13px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #666666 }
  .strong { fill: #191919 } .title { font-size: 15px; font-weight: 600; fill: #191919 }
  .surface { fill: #ffffff } .grid { stroke: #e6e6e6 } .band { fill: #f7f7f7 }
  .c0 { --c: #8a8a8a } .c1 { --c: #257de0 } .c2 { --c: #f47230 } .c3 { --c: #00b894 }
  .dot { fill: var(--c); stroke: var(--c); stroke-width: 2 } .hollow { fill: #ffffff }
  .range { stroke: var(--c); stroke-width: 2 }
  @media (prefers-color-scheme: dark) {
    text { fill: #9c9c9c } .strong, .title { fill: #efefef }
    .surface { fill: #191919 } .grid { stroke: #333333 } .band { fill: #202020 } .hollow { fill: #191919 }
    .c1 { --c: #338ced } .c2 { --c: #e76624 } .c3 { --c: #00a888 }
  }`;

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const short = (s: number) => `${s < 0.0995 ? s.toFixed(3) : s < 9.95 ? s.toFixed(2) : s.toFixed(1)} s`;

export function chart({ title, questions, cell, names }: Input): string {
  const width = 880;
  const left = 216;
  const right = 76;
  const top = 84;
  const lane = 11;
  const row = MARKS.length * lane + 13;
  const height = top + questions.length * row + 46;

  const values = questions.flatMap((q) => MARKS.flatMap(({ engine }) => cell(engine, q) ?? []));
  const from = Math.floor(Math.log10(Math.min(...values.map((v) => v.low))));
  const to = Math.ceil(Math.log10(Math.max(...values.map((v) => v.high))));
  const x = (s: number) => left + ((Math.log10(s) - from) / (to - from)) * (width - left - right);
  const at = (v: number) => v.toFixed(1);

  const parts: string[] = [];
  questions.forEach((question, i) => {
    const y = top + i * row;
    if (i % 2 === 0) parts.push(`<rect class="band" x="0" y="${y}" width="${width}" height="${row}"/>`);
    parts.push(`<text class="strong" x="16" y="${y + row / 2 + 4}">${escape(question)}</text>`);
  });
  for (let e = from; e <= to; e++) {
    const bottom = top + questions.length * row;
    parts.push(`<line class="grid" x1="${at(x(10 ** e))}" x2="${at(x(10 ** e))}" y1="${top}" y2="${bottom}"/>`);
    parts.push(`<text x="${at(x(10 ** e))}" y="${bottom + 18}" text-anchor="middle">${10 ** e < 1 ? (10 ** e).toFixed(-e) : 10 ** e} s</text>`);
  }
  parts.push(`<text x="16" y="${height - 10}">Seconds, log scale: each grid line is 10 times the one before. Dot: median of the runs; line: lowest to highest. Left is faster.</text>`);
  questions.forEach((question, i) => {
    MARKS.forEach(({ engine, colour, hollow }, m) => {
      const y = top + i * row + 12 + m * lane;
      const c = cell(engine, question);
      if (!c) {
        parts.push(`<text class="strong" x="${left + 4}" y="${y + 4}">✕ ${escape(names[engine]!)} failed</text>`);
        return;
      }
      const tip = `<title>${escape(`${names[engine]}, ${question}: ${short(c.median)} (${short(c.low)} to ${short(c.high)})`)}</title>`;
      parts.push(
        `<g class="${colour}">${tip}<line class="range" x1="${at(x(c.low))}" x2="${at(x(c.high))}" y1="${y}" y2="${y}"/>` +
          `<circle class="dot${hollow ? ' hollow' : ''}" cx="${at(x(c.median))}" cy="${y}" r="4"/></g>`,
      );
      if (engine === 'blobsmash') parts.push(`<text class="strong" x="${at(x(c.high) + 9)}" y="${y + 4}">${short(c.median)}</text>`);
    });
  });

  let legend = 20;
  const key = MARKS.map(({ engine, colour, hollow }) => {
    const label = engine === 'duckdb-1t' ? 'native DuckDB, 1 thread' : names[engine]!;
    const item = `<g class="${colour}"><circle class="dot${hollow ? ' hollow' : ''}" cx="${legend}" cy="55" r="4"/></g><text x="${legend + 10}" y="59">${escape(label)}</text>`;
    legend += 34 + label.length * 7;
    return item;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">
<title>${escape(title)}</title>
<style>${STYLE}
</style>
<rect class="surface" width="${width}" height="${height}"/>
<text class="title" x="16" y="28">${escape(title)}</text>
${key.join('\n')}
${parts.join('\n')}
</svg>
`;
}
