// A stand-in for a canvas: writes down what was drawn, and measures text with
// the real widths of the Inter typeface (widths.json, thousandths of the size).
import type { Ctx } from '../../src/film/paint';
import widths from './widths.json';

export interface DrawnText {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  weight: number;
  fill: string;
  alpha: number;
  kind: 'fill' | 'stroke';
}
export type Op = (string | number | number[])[];

const TABLE = widths as unknown as Record<string, Record<string, number>>;
const parse = (font: string) => {
  const m = /^(\d+) ([\d.]+)px/.exec(font)!;
  return { weight: Number(m[1]), size: Number(m[2]) };
};
export function widthOf(text: string, font: string): number {
  const { weight, size } = parse(font);
  const table = TABLE[weight >= 780 ? '800' : weight >= 620 ? '700' : '500']!;
  let sum = 0;
  for (const c of text) sum += table[c] ?? 1000; // unknown letters count as wide ones
  return (sum * size) / 1000;
}

export class Recorder {
  ops: Op[] = [];
  texts: DrawnText[] = [];
  arcs: { x: number; y: number; r: number }[] = [];
  globalAlpha = 1;
  fillStyle = '#000000';
  strokeStyle = '#000000';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  font = '500 10px x';
  textAlign = 'left';
  textBaseline = 'alphabetic';
  dash: number[] = [];
  private put = (...op: Op) => void this.ops.push(op);

  save = () => this.put('save');
  restore = () => this.put('restore');
  beginPath = () => this.put('begin');
  moveTo = (x: number, y: number) => this.put('move', x, y);
  lineTo = (x: number, y: number) => this.put('line', x, y);
  rect = (x: number, y: number, w: number, h: number) => this.put('rect', x, y, w, h);
  arc = (x: number, y: number, r: number, a: number, b: number) => {
    if (!(r >= 0) || ![x, y].every(Number.isFinite)) throw new Error(`A circle with no place or size: ${x}, ${y}, ${r}`);
    this.arcs.push({ x, y, r });
    this.put('arc', x, y, r, a, b);
  };
  clip = () => this.put('clip');
  setLineDash = (dash: number[]) => void (this.dash = dash);
  fill = () => this.put('fill', this.fillStyle, this.globalAlpha);
  stroke = () => this.put('stroke', this.strokeStyle, this.globalAlpha, this.lineWidth, this.lineCap, [...this.dash]);
  fillRect = (x: number, y: number, w: number, h: number) => this.put('fillRect', x, y, w, h, this.fillStyle, this.globalAlpha);
  measureText = (text: string) => ({ width: widthOf(text, this.font) }) as TextMetrics;
  fillText = (text: string, x: number, y: number) => this.write('fill', text, x, y);
  strokeText = (text: string, x: number, y: number) => this.write('stroke', text, x, y);

  private write(kind: 'fill' | 'stroke', text: string, x: number, y: number) {
    if (![x, y].every(Number.isFinite)) throw new Error(`Text with no place: ${text}`);
    const { size, weight } = parse(this.font);
    const w = widthOf(text, this.font);
    const left = this.textAlign === 'right' ? x - w : this.textAlign === 'center' ? x - w / 2 : x;
    const base = this.textBaseline === 'middle' ? y + size * 0.36 : y;
    const colour = kind === 'fill' ? this.fillStyle : this.strokeStyle;
    this.texts.push({ text, x: left, y: base, w, size, weight, fill: colour, alpha: this.globalAlpha, kind });
    this.put('text', kind, text, left, base, size, weight, colour, this.globalAlpha, this.lineWidth);
  }
  get ctx(): Ctx {
    return this as unknown as Ctx;
  }
}
