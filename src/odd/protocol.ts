/** What the page and the worker say to each other. */
import type { Reading } from '../learn/sql';

export interface OddSpec {
  name: string;
  reading: Reading;
}

/** A slice of the file, as the CSV DuckDB writes. The last one starts the search. */
export type Request = { csv: ArrayBuffer; specs: OddSpec[]; last: boolean };

export interface FoundMessage {
  type: 'found';
  rows: number;
  standOut: number;
  /** How many rows are listed: those that stand out, or the oddest 100 if that is more. */
  listed: number;
  /** The reason's column and words for the first rows of the list, oddest first. */
  reasons: { column: string; why: string }[];
  /** One line per row of the file, in its order: its place in the list, and why for those listed. */
  csv: Blob;
  judged: string[];
  learned: number;
}

export type Response =
  | { type: 'ready' }
  | { type: 'progress'; done: number; stage: string }
  | FoundMessage
  /** `expected`: a message written for people, to show as it is. */
  | { type: 'failed'; message: string; expected: boolean };
