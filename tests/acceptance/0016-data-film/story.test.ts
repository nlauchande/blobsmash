// Acceptance tests for change 0016: the right story, or none. Rows 5 to 8 of spec.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filmOf, scriptOf, tally } from '../../film/judge';
import { DEV } from '../../film/dev-sets';

const sample = readFileSync(join(import.meta.dirname, '..', '..', '..', 'src', 'film', 'sample.csv'), 'utf8');

describe('choosing the story', () => {
  it('tells the planted story in at least 12 made-up files, and none in three without one', () => {
    const results = tally(DEV, [11]);
    const planted = results.filter((r) => r.planted !== 'none');
    const empty = results.filter((r) => r.planted === 'none');
    expect(planted.length).toBeGreaterThanOrEqual(12);
    expect(empty.length).toBeGreaterThanOrEqual(3);
    expect(results.filter((r) => r.right !== 1)).toEqual([]);
  });
  it('says plainly when there is no story, and shows what it looked for', () => {
    const { film, looked } = filmOf(DEV.find((s) => s.name === 'flat-noise')!.make(1));
    expect(film.story).toBe('none');
    expect(scriptOf(film).join(' ')).toMatch(/no story in this file/);
    expect(film.scenes.some((s) => s.chart.type === 'checklist')).toBe(true);
    expect(looked.every((l) => l.verdict === 'weak' || l.verdict === 'not-possible')).toBe(true);
  });
  it('gives the same film every time', () => {
    const text = DEV[0]!.make(1);
    expect(filmOf(text).film).toEqual(filmOf(text).film);
  });
});

describe('the film', () => {
  it.each(DEV.filter((s) => s.kind !== 'none'))('$name: six scenes in about a minute, with one turn and a last word', (set) => {
    const { film } = filmOf(set.make(1));
    expect(film.scenes.map((s) => s.id)).toEqual(['opening', 'pattern', 'turn', 'who', 'check', 'next']);
    expect(film.scenes.filter((s) => s.flood)).toHaveLength(1);
    expect(film.dur).toBeGreaterThan(50);
    expect(film.dur).toBeLessThan(70);
    expect(scriptOf(film).at(-1)).toBe("The rows show what changed. They can't show why.");
    film.scenes.forEach((s, i) => expect(s.start).toBeCloseTo(film.scenes.slice(0, i).reduce((t, x) => t + x.dur, 0), 1));
  });
  it('the sample is told right in spite of its traps', () => {
    const { film, model } = filmOf(sample, 'made-up-bakery-sales.csv');
    expect(film.story).toBe('driver');
    expect(scriptOf(film).join(' ')).toMatch(/Deliveries went from .* Everything else went the other way/);
    const notes = model.notes.join(' ');
    for (const said of [/no Sales were left out/, /capitals or spaces/, /already hold totals/, /June 2025 is only partly/]) expect(notes).toMatch(said);
  });
});
