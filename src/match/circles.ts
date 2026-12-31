/** The result of a match as two overlapping circles. Their size is fixed, not to scale. */
const NS = 'http://www.w3.org/2000/svg';
const fmt = new Intl.NumberFormat();

export interface Count {
  count: number;
  label: string;
}

function svg(tag: string, attrs: Record<string, string | number>, ...kids: (Node | string)[]): SVGElement {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  node.append(...kids);
  return node;
}

/** A number with its label under it, made smaller when it would not fit in `room`. */
function figure({ count, label }: Count, x: number, y: number, room: number, className: string): SVGElement {
  const text = fmt.format(count);
  const size = Math.min(36, room / (text.length * 0.6));
  return svg(
    'g',
    { class: className },
    svg('text', { x, y, 'font-size': size.toFixed(1), 'font-weight': 800 }, text),
    svg('text', { x, y: y + 19, 'font-size': 14, 'font-weight': 600 }, label),
  );
}

export function circles(o: { onlyA: Count; both: Count[]; onlyB: Count }): SVGElement {
  const said = [o.onlyA, ...o.both, o.onlyB].map((c) => `${fmt.format(c.count)} ${c.label}`).join(', ');
  const top = o.both.length > 1 ? 100 : 132;
  return svg(
    'svg',
    { viewBox: '30 5 370 240', role: 'img', 'aria-label': `Rows: ${said}.` },
    svg('circle', { class: 'mx__circle-a', cx: 150, cy: 125, r: 118 }),
    svg('circle', { class: 'mx__circle-b', cx: 280, cy: 125, r: 118 }),
    svg('path', { class: 'mx__circle-both', d: 'M215 26.5A118 118 0 0 1 215 223.5A118 118 0 0 1 215 26.5Z' }),
    figure(o.onlyA, 96, 132, 112, 'mx__on-a'),
    ...o.both.map((c, i) => figure(c, 215, top + i * 62, 84, 'mx__on-both')),
    figure(o.onlyB, 334, 132, 112, 'mx__on-b'),
  );
}
