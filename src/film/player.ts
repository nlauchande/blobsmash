/**
 * Keeps the film's time and its voice together. No DOM: the clock, the voice
 * and the canvas are handed in, so all of it can be tested.
 *
 * The voice is the slow one. When a sentence is still being read at the end of
 * its turn, the picture waits for it, but never for long.
 */
import type { Film } from './types';

export interface Voice {
  /** Reads a line; calls back when it is done, or could not be read. */
  say: (text: string, done: () => void) => void;
  stop: () => void;
}

/** The longest the picture waits for the voice, in seconds. */
const PATIENCE = 6;

export class Player {
  time = 0;
  playing = false;
  /** Whether to read the lines out loud. */
  aloud = false;
  private spoken = -1;
  private speaking = false;
  private waited = 0;
  /** Every line of the film in order. */
  private readonly cues: { from: number; to: number; text: string }[];

  constructor(
    private readonly film: Film,
    lineText: (scene: number, line: number) => string,
    private readonly voice: Voice,
    private readonly changed: () => void,
  ) {
    this.cues = film.scenes.flatMap((scene, s) => scene.lines.map((l, i) => ({ from: scene.start + l.at, to: scene.start + l.at + l.dur, text: lineText(s, i) })));
  }

  get ended(): boolean {
    return this.time >= this.film.dur;
  }

  play() {
    if (this.playing) return;
    if (this.ended) this.time = 0;
    this.playing = true;
    // Coming back from a pause reads the current line again from its start.
    this.hush(this.cueAt(this.time) - 1);
    this.changed();
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.hush();
    this.changed();
  }
  restart() {
    this.time = 0;
    this.hush(-1);
    if (!this.playing) this.play();
    else this.changed();
  }
  seek(time: number) {
    this.time = Math.max(0, Math.min(this.film.dur, time));
    this.hush(this.cueAt(this.time) - 1);
    if (this.ended) this.playing = false;
    this.changed();
  }
  setAloud(on: boolean) {
    this.aloud = on;
    this.hush(on ? this.cueAt(this.time) - 1 : undefined);
    this.changed();
  }

  /** Moves the film on by some seconds, unless the voice needs them. */
  tick(seconds: number) {
    if (!this.playing) return;
    // A tab that was asleep comes back with one huge step; don't skip the film.
    let step = Math.min(seconds, 0.25);
    const cue = this.cues[this.spoken];
    if (this.speaking && cue && this.time + step >= cue.to) {
      this.waited += step;
      if (this.waited < PATIENCE) step = Math.max(0, cue.to - this.time - 0.001);
      else this.hush();
    }
    this.time = Math.min(this.film.dur, this.time + step);
    const at = this.cueAt(this.time);
    if (at > this.spoken) {
      this.spoken = at;
      this.waited = 0;
      if (this.aloud) {
        this.speaking = true;
        const mine = at;
        this.voice.say(this.cues[at]!.text, () => {
          if (this.spoken === mine) this.speaking = false;
        });
      }
    }
    if (this.ended) {
      this.playing = false;
      this.changed();
    }
  }

  /** The last line that has begun, or -1. */
  private cueAt(time: number): number {
    let at = -1;
    this.cues.forEach((c, i) => {
      if (time >= c.from) at = i;
    });
    return at;
  }
  private hush(spoken = this.spoken) {
    this.spoken = Math.max(-1, spoken);
    this.waited = 0;
    if (this.speaking) this.voice.stop();
    this.speaking = false;
  }
}
