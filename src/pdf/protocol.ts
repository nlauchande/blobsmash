import type { InspectResult, MergeProgress, OpenOptions, PageSize, Problem, Rotation } from './core';

export interface FileSource extends OpenOptions {
  file: Blob;
  /** For images: a turn clockwise. */
  rotation?: Rotation;
}

export type Request =
  | ({ id: number; type: 'inspect' } & FileSource)
  | { id: number; type: 'merge'; sources: FileSource[]; pageSize: PageSize };

export type Response =
  | { id: number; type: 'inspected'; result: InspectResult }
  | { id: number; type: 'progress'; progress: MergeProgress }
  | { id: number; type: 'merged'; bytes: ArrayBuffer; pageCount: number }
  | { id: number; type: 'merge-failed'; index: number; problem: Problem }
  | { id: number; type: 'crashed'; message: string };
