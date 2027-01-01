/** What the page and the training worker say to each other. */
import type { ColumnSpec } from './frame';
import type { Task } from './limits';
import type { Report, Score } from './metrics';
import type { Held, Input } from './saved';
import type { Importance, Trained } from './train';

export type Request =
  | { type: 'train'; csv: ArrayBuffer; specs: ColumnSpec[]; target: string; task: Task }
  /** A slice of a second file, with the model's columns in the model's order. */
  | { type: 'predict'; csv: ArrayBuffer; last: boolean }
  /** Asks for the trained model as a file. */
  | { type: 'save'; target: string; inputs: Input[]; trainedOn: string; file: string }
  /** A saved model, to guess with instead of training. */
  | { type: 'open'; bytes: ArrayBuffer };

export interface TrainedMessage {
  type: 'trained';
  report: Report;
  importance: Importance[];
  leaks: Trained['leaks'];
  twins: number;
  trainRows: number;
  /** The answers, in the order guesses are numbered. */
  labels: string[];
  kind: 'trees' | 'linear';
  /** Trees grown, when that is the kind. */
  rounds?: number;
}

export interface OpenedMessage {
  type: 'opened';
  target: string;
  inputs: Input[];
  score: Score;
  labels: string[];
  trainRows: number;
  trainedOn: string;
  file: string;
}

export type Response =
  | { type: 'progress'; done: number; stage: string }
  | TrainedMessage
  | { type: 'saved'; text: string; holds: Held[] }
  | OpenedMessage
  | { type: 'sliced' }
  /** Every slice is done: one line per row, `k,p` (answer number, how sure) or `p` (the number). */
  | { type: 'predicted'; csv: ArrayBuffer; unseen: number[]; rows: number }
  | { type: 'failed'; message: string; expected: boolean };
