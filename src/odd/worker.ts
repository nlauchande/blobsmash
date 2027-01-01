/// <reference lib="webworker" />
/** Finds the odd rows off the main thread. Ending the worker cancels. */
import { frameFromCsv } from '../learn/frame';
import { KIND } from '../learn/sql';
import { findOdd, OddError } from './find';
import { Gather } from './gather';
import type { OddSpec, Request, Response } from './protocol';
import { inWords } from './reason';

declare const self: DedicatedWorkerGlobalScope;

const say = (message: Response) => self.postMessage(message);
/** Rows the page lists. */
const SHOWN = 100;

const gather = new Gather();

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    gather.add(frameFromCsv(new Uint8Array(data.csv), data.specs.map(({ name, reading }) => ({ name, kind: KIND[reading] }))));
    if (data.last) find(data.specs);
    else say({ type: 'ready' });
  } catch (error) {
    say({ type: 'failed', message: error instanceof Error ? error.message : String(error), expected: error instanceof OddError });
  }
};

function find(specs: OddSpec[]) {
  const frame = gather.finish();
  let told = 0;
  const found = findOdd(frame, (done, stage) => {
    const now = performance.now();
    if (now - told < 60) return;
    told = now;
    say({ type: 'progress', done, stage });
  });
  const readings = new Map(specs.map((s) => [s.name, s.reading]));
  const listed = Math.min(frame.rows, Math.max(SHOWN, found.standOut));
  const reasons = Array.from(found.order.subarray(0, listed), (row) => {
    const reason = found.reason(row);
    return reason ? { column: reason.column, why: inWords(reason, readings.get(reason.column)!) } : { column: '', why: 'Nothing here is unusual.' };
  });
  const rank = new Int32Array(frame.rows);
  found.order.forEach((row, place) => (rank[row] = place + 1));
  const pieces: string[] = [];
  let lines = ['rank,why'];
  for (let row = 0; row < frame.rows; row++) {
    const place = rank[row]!;
    lines.push(`${place},"${place <= listed ? reasons[place - 1]!.why.replaceAll('"', '""') : ''}"`);
    if (lines.length === 100_000) {
      pieces.push(`${lines.join('\n')}\n`);
      lines = [];
    }
  }
  pieces.push(`${lines.join('\n')}\n`);
  say({ type: 'found', rows: frame.rows, standOut: found.standOut, listed, reasons: reasons.slice(0, SHOWN), csv: new Blob(pieces), judged: found.judged, learned: found.learned });
}
