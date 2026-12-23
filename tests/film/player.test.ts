import { describe, expect, it } from 'vitest';
import { Player, type Voice } from '../../src/film/player';
import { filmOf } from './judge';
import { DEV } from './dev-sets';

const { film } = filmOf(DEV[0]!.make(1));

function setUp() {
  const said: string[] = [];
  let finish: (() => void) | undefined;
  let stops = 0;
  let changes = 0;
  const voice: Voice = { say: (text, done) => { said.push(text); finish = done; }, stop: () => void stops++ };
  const player = new Player(film, (s, l) => `${s}.${l}`, voice, () => void changes++);
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.1) player.tick(0.1); };
  return { player, said, run, finish: () => finish?.(), stops: () => stops, changes: () => changes };
}

describe('player', () => {
  it('plays to the end and stops there, then plays again from the start', () => {
    const { player, run } = setUp();
    player.play();
    run(film.dur + 1);
    expect(player).toMatchObject({ time: film.dur, playing: false, ended: true });
    player.play();
    expect(player.time).toBe(0);
  });
  it('does not move while paused, and jumps where it is told', () => {
    const { player, run } = setUp();
    run(5);
    expect(player.time).toBe(0);
    player.seek(20);
    player.play();
    run(1);
    expect(player.time).toBeCloseTo(21, 0);
    player.seek(-5);
    expect(player.time).toBe(0);
    player.seek(1e9);
    expect(player).toMatchObject({ time: film.dur, playing: false });
    player.restart();
    expect(player).toMatchObject({ time: 0, playing: true });
  });
  it('says nothing unless asked to', () => {
    const { player, said, run } = setUp();
    player.play();
    run(film.dur);
    expect(said).toEqual([]);
  });
  it('reads each line once, in order, and waits a while for a slow voice', () => {
    const { player, said, run, finish } = setUp();
    player.setAloud(true);
    player.play();
    const [first, second] = film.scenes[0]!.lines;
    run(first!.at + first!.dur + 2);
    expect(said).toEqual(['0.0']);
    expect(player.time).toBeLessThan(second!.at);
    finish();
    run(1);
    expect(said).toEqual(['0.0', '0.1']);
    // A voice that never finishes holds the film for seconds, not for ever.
    run(second!.dur + 8);
    expect(player.time).toBeGreaterThan(second!.at + second!.dur);
  });
  it('goes quiet on pause and picks the line up again', () => {
    const { player, said, run, stops } = setUp();
    player.setAloud(true);
    player.play();
    run(film.scenes[0]!.lines[0]!.at + 0.5);
    player.pause();
    expect(stops()).toBe(1);
    player.play();
    run(0.3);
    expect(said).toEqual(['0.0', '0.0']);
  });
  it('a tab that slept does not skip the film', () => {
    const { player } = setUp();
    player.play();
    player.tick(600);
    expect(player.time).toBeLessThan(1);
  });
});
