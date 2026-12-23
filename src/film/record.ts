/**
 * Saves the film as a video, by playing it on a canvas of its own and recording
 * that. It takes as long as the film does. The browser's voice can't be
 * recorded, so the video is silent and leans on its captions.
 */
import type { Ctx, Painter } from './paint';
import type { Film } from './types';

const TYPES = [
  { mime: 'video/mp4;codecs=avc1.42E01F', extension: 'mp4' },
  { mime: 'video/mp4', extension: 'mp4' },
  { mime: 'video/webm;codecs=vp9', extension: 'webm' },
  { mime: 'video/webm;codecs=vp8', extension: 'webm' },
  { mime: 'video/webm', extension: 'webm' },
] as const;
export type VideoType = (typeof TYPES)[number];

/** The first kind of video this browser can make from a canvas, if any. */
export function videoType(Recorder: { isTypeSupported?: (mime: string) => boolean } | undefined, canvas: { captureStream?: unknown }): VideoType | undefined {
  if (!Recorder?.isTypeSupported || typeof canvas.captureStream !== 'function') return undefined;
  return TYPES.find(({ mime }) => Recorder.isTypeSupported!(mime));
}

export interface Recording {
  done: Promise<Blob | undefined>;
  cancel: () => void;
}

export interface Studio {
  canvas: HTMLCanvasElement;
  Recorder: typeof MediaRecorder;
  /** Calls back before the next frame, with a time in ms. */
  frame: (run: (now: number) => void) => void;
  hidden: () => boolean;
  /** Calls back when the tab is hidden or shown again; returns a way to stop listening. */
  onVisibility: (changed: () => void) => () => void;
}

export function record(film: Film, painter: Painter, type: VideoType, look: { W: number; H: number; dark: boolean }, studio: Studio, progress: (part: number) => void): Recording {
  const { canvas, Recorder } = studio;
  [canvas.width, canvas.height] = [look.W, look.H];
  const ctx = canvas.getContext('2d') as Ctx | null;
  let stopped = false;
  const done = new Promise<Blob | undefined>((resolve, reject) => {
    if (!ctx) return reject(new Error('No canvas to draw on.'));
    // Always with full motion: a video is for passing on.
    const paint = (time: number) => painter.draw(ctx, film, time, { ...look, reduced: false, paused: false });
    paint(0);
    const stream = canvas.captureStream(30);
    const recorder = new Recorder(stream, { mimeType: type.mime, videoBitsPerSecond: 5_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = ({ data }) => data.size > 0 && parts.push(data);
    recorder.onerror = () => {
      stopped = true;
      reject(new Error('The browser stopped recording.'));
    };
    // Hidden tabs get no frames, so without this the video would hold a frozen picture.
    let last: number | undefined;
    const unwatch = studio.onVisibility(() => {
      last = undefined;
      if (studio.hidden() && recorder.state === 'recording') recorder.pause();
      else if (!studio.hidden() && recorder.state === 'paused') recorder.resume();
    });
    recorder.onstop = () => {
      unwatch();
      stream.getTracks().forEach((track) => track.stop());
      resolve(stopped ? undefined : new Blob(parts, { type: type.mime.split(';')[0]! }));
    };
    let time = 0;
    // A second of the last frame, so it doesn't end on a blink.
    const end = film.dur + 1;
    const step = (now: number) => {
      if (recorder.state === 'inactive') return;
      if (stopped) return recorder.stop();
      if (recorder.state === 'recording') {
        if (last !== undefined) time += Math.min(0.25, (now - last) / 1000);
        last = now;
        paint(Math.min(time, film.dur));
        progress(Math.min(1, time / end));
        if (time >= end) return recorder.stop();
      }
      studio.frame(step);
    };
    recorder.start(1000);
    studio.frame(step);
  });
  return { done, cancel: () => (stopped = true) };
}
