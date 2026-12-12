import type { InspectResult, MergeProgress } from './core';

export type Request =
  | { id: number; type: 'inspect'; file: Blob }
  | { id: number; type: 'merge'; files: Blob[] };

export type Response =
  | { id: number; type: 'inspected'; result: InspectResult }
  | { id: number; type: 'progress'; progress: MergeProgress }
  | { id: number; type: 'merged'; bytes: ArrayBuffer; pageCount: number }
  | { id: number; type: 'merge-failed'; index: number; message: string }
  | { id: number; type: 'crashed'; message: string };
