// Runs the story picker on made-up files and marks it right, wrong or missed.
import { buildModel, type Model } from '../../src/film/model';
import { readGrid } from '../../src/film/read';
import { tell, type Told } from '../../src/film/story';
import { textOf } from '../../src/film/facts';
import type { Film } from '../../src/film/types';
import type { Planted } from './make';

export function modelOf(text: string, name = 'made-up.csv', measure?: number): Model {
  const read = readGrid(name, new TextEncoder().encode(text));
  if (typeof read === 'string') throw new Error(read);
  const model = buildModel(read.grid, measure);
  if ('problem' in model) throw new Error(model.problem);
  return model;
}
export const filmOf = (text: string, name = 'made-up.csv'): Told & { model: Model } => {
  const model = modelOf(text, name);
  return { ...tell(model, name), model };
};
export const scriptOf = (film: Film): string[] =>
  film.scenes.flatMap((s) => [
    ...(s.hero ? [`[${s.hero.fact ? film.facts[s.hero.fact]!.text : s.hero.text} / ${textOf(s.hero.note, film.facts)}]`] : []),
    ...s.lines.map((l) => textOf(l.segments, film.facts)),
  ]);

export type Mark = 'right' | 'wrong' | 'missed';
/** Right: the planted story leads and names the right thing. Missed: "no story" when there was one. Wrong: any other. */
export function mark(set: Planted, seed: number): { mark: Mark; told: string } {
  const { film } = filmOf(set.make(seed), `${set.name}.csv`);
  const told = film.story;
  if (told !== set.kind) return { mark: told === 'none' ? 'missed' : 'wrong', told };
  const turn = scriptOf({ ...film, scenes: film.scenes.filter((s) => s.id !== 'opening') }).join('\n');
  return { mark: !set.says || set.says.test(turn) ? 'right' : 'wrong', told };
}

export function tally(sets: Planted[], seeds: number[]) {
  return sets.map((set) => {
    const marks = seeds.map((seed) => mark(set, seed));
    const count = (m: Mark) => marks.filter((x) => x.mark === m).length;
    return { name: set.name, planted: set.kind, right: count('right'), wrong: count('wrong'), missed: count('missed'), told: marks.filter((m) => m.mark !== 'right').map((m) => m.told) };
  });
}
