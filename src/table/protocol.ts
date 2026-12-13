import type { TableInspectResult, TableKind, TableProblem, TableProgress } from './core';

export interface TableFile {
  kind: TableKind;
  file: File;
}

export type TableRequest =
  | ({ id: number; type: 'inspect' } & TableFile)
  | { id: number; type: 'merge'; sources: TableFile[] };

export type TableResponse =
  | { id: number; type: 'inspected'; result: TableInspectResult }
  | { id: number; type: 'progress'; progress: TableProgress }
  | {
      id: number;
      type: 'merged';
      bytes: ArrayBuffer;
      format: 'csv' | 'xlsx';
      rows: number;
      sheets: number;
      alignedByName: boolean;
      delimiter: string;
    }
  | { id: number; type: 'merge-failed'; index: number; problem: TableProblem }
  | { id: number; type: 'crashed'; message: string };
