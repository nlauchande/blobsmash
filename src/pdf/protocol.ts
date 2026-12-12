import type { InspectResult, MergeProgress, OpenOptions, Problem } from './core';

export interface FileSource extends OpenOptions {
  file: Blob;
}

export type Request =
  | ({ id: number; type: 'inspect' } & FileSource)
  | { id: number; type: 'merge'; sources: FileSource[] };

export type Response =
  | { id: number; type: 'inspected'; result: InspectResult }
  | { id: number; type: 'progress'; progress: MergeProgress }
  | { id: number; type: 'merged'; bytes: ArrayBuffer; pageCount: number }
  | { id: number; type: 'merge-failed'; index: number; problem: Problem }
  | { id: number; type: 'crashed'; message: string };
