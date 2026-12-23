import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { filmHtml, inScript } from '../../src/film/html';
import { makePainter, type Painter } from '../../src/film/paint';
import { record, videoType, type Studio } from '../../src/film/record';
import { DEV } from './dev-sets';
import { filmOf } from './judge';
import { Recorder } from './recorder';

const { film } = filmOf(DEV[3]!.make(1), 'one </script><script>alert(1)</script> & "two".csv');

/** Just enough of a page to run the saved film's script. */
function fakePage() {
  const canvas = new Recorder();
  const made: Record<string, Record<string, unknown>> = {};
  const element = (): Record<string, unknown> => {
    const own: Record<string, unknown> = { children: [], textContent: '' };
    own.append = (...xs: unknown[]) => void (own.children as unknown[]).push(...xs);
    own.replaceChildren = (...xs: unknown[]) => void (own.children = xs);
    own.getContext = () => canvas;
    return own;
  };
  const frames: ((now: number) => void)[] = [];
  const window = {
    document: { getElementById: (id: string) => (made[id] ??= element()), createElement: element },
    matchMedia: () => ({ matches: false }),
    innerWidth: 400,
    window: {} as Record<string, unknown>,
    performance: { now: () => 0 },
    requestAnimationFrame: (f: (now: number) => void) => void frames.push(f),
  };
  return { window, made, canvas, frames };
}
const scriptIn = (html: string) => /<script>\n([\s\S]*?)\n<\/script>/.exec(html)![1]!;

describe('the film as a web page', () => {
  const html = filmHtml(film);
  it('runs on its own: the painter and player use nothing from outside', () => {
    const { window, made, canvas, frames } = fakePage();
    runInNewContext(scriptIn(html), window);
    expect(made.film).toMatchObject({ width: 720, height: 1080 });
    expect(canvas.ops.length).toBeGreaterThan(5);
    (made.play!.onclick as () => void)();
    expect(made.play!.textContent).toBe('Pause');
    for (let i = 1; frames.length && i < 2000; i++) frames.shift()!(i * 100);
    expect(made.play!.textContent).toBe('Play again');
    expect(canvas.texts.map((t) => t.text).join(' ')).toMatch(/Online/);
    expect((made.from!.children as unknown[]).length).toBeGreaterThan(1);
  });
  it('draws exactly what the page draws', () => {
    const copy = runInNewContext(`(${makePainter.toString()})()`) as Painter;
    const look = { W: 1280, H: 720, dark: true, reduced: false, paused: false };
    for (const t of [0.5, 9, 21, 33, 50]) {
      const [a, b] = [new Recorder(), new Recorder()];
      copy.draw(a.ctx, film, t, look);
      makePainter().draw(b.ctx, film, t, look);
      expect(JSON.stringify(a.ops)).toBe(JSON.stringify(b.ops));
    }
  });
  it('holds hostile names as text, asks for nothing, and may load nothing', () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toMatch(/alert\(1\)<\/script>/);
    expect(html).toMatch(/default-src 'none'/);
    expect(html).not.toMatch(/https?:\/\//);
    expect(inScript('\u2028</script>&')).toBe('"\\u2028\\u003c/script\\u003e\\u0026"');
  });
  it('carries the figures but none of the rows', () => {
    const text = DEV[3]!.make(1).split('\n').slice(1, 40).map((l) => l.split(',')[2]!);
    for (const cell of text) expect(html).not.toContain(cell);
    expect(html).toMatch(/Rows /);
  });
});

describe('the film as a video', () => {
  const canvasWith = { captureStream: () => {} };
  it('picks a kind the browser can make, or none', () => {
    expect(videoType({ isTypeSupported: (m) => m.startsWith('video/webm') }, canvasWith)?.extension).toBe('webm');
    expect(videoType({ isTypeSupported: () => true }, canvasWith)?.extension).toBe('mp4');
    expect(videoType({ isTypeSupported: () => true }, {})).toBeUndefined();
    expect(videoType(undefined, canvasWith)).toBeUndefined();
    expect(videoType({ isTypeSupported: () => false }, canvasWith)).toBeUndefined();
  });

  function studio() {
    const log: string[] = [];
    const frames: ((now: number) => void)[] = [];
    let hidden = false;
    let tell = () => {};
    class FakeRecorder {
      state = 'inactive';
      ondataavailable?: (e: { data: Blob }) => void;
      onstop?: () => void;
      start() { this.state = 'recording'; log.push('start'); }
      pause() { this.state = 'paused'; log.push('pause'); }
      resume() { this.state = 'recording'; log.push('resume'); }
      stop() { this.state = 'inactive'; log.push('stop'); this.ondataavailable?.({ data: new Blob(['film']) }); this.onstop?.(); }
    }
    const track = { stop: () => log.push('track stopped') };
    const canvas = { width: 0, height: 0, getContext: () => new Recorder(), captureStream: () => ({ getTracks: () => [track] }) };
    const parts = { canvas, Recorder: FakeRecorder, frame: (f: (now: number) => void) => void frames.push(f), hidden: () => hidden, onVisibility: (f: () => void) => ((tell = f), () => log.push('unwatched')) } as unknown as Studio;
    let now = 0;
    const run = (seconds: number) => { for (let t = 0; t < seconds && frames.length; t += 0.2) frames.shift()!((now += 200)); };
    return { parts, log, run, canvas, hide: (h: boolean) => ((hidden = h), tell()) };
  }
  const mp4 = { mime: 'video/mp4', extension: 'mp4' } as const;

  it('records from the first frame to the last and hands over one file', async () => {
    const { parts, log, run, canvas } = studio();
    let part = 0;
    const { done } = record(film, makePainter(), mp4, { W: 1280, H: 720, dark: false }, parts, (p) => (part = p));
    expect(canvas).toMatchObject({ width: 1280, height: 720 });
    run(film.dur + 5);
    const blob = await done;
    expect(blob?.type).toBe('video/mp4');
    expect(blob?.size).toBe(4);
    expect(part).toBe(1);
    expect(log).toEqual(['start', 'stop', 'unwatched', 'track stopped']);
  });
  it('waits while the tab is hidden, and stops with no file when cancelled', async () => {
    const { parts, log, run, hide } = studio();
    const job = record(film, makePainter(), mp4, { W: 1280, H: 720, dark: false }, parts, () => {});
    run(2);
    hide(true);
    run(5);
    hide(false);
    run(2);
    job.cancel();
    run(1);
    expect(await job.done).toBeUndefined();
    expect(log).toEqual(['start', 'pause', 'resume', 'stop', 'unwatched', 'track stopped']);
  });
});
