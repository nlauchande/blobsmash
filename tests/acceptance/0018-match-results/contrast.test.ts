// Acceptance tests for change 0018, row 4: the numbers on the circles can be read.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../../../src/style.css'), 'utf8');
const [light = '', dark = ''] = [...css.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => m[1]!);
const colour = (block: string, name: string) => {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(block)?.[1];
  if (!hex) throw new Error(`--${name} is not a six-digit hex colour`);
  return hex;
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

describe.each([
  ['light', light],
  ['dark', dark],
])('text on the circles, %s', (_, block) => {
  it.each([
    ['accent-ink', 'accent'],
    ['on-indigo', 'indigo'],
    ['on-both', 'both'],
  ])('--%s on --%s is at least 4.5:1', (text, behind) => {
    expect(contrast(colour(block, text), colour(block, behind))).toBeGreaterThanOrEqual(4.5);
  });
});
