import type { ExcelProblem } from '../table/xlsx';
import type { FilmResult } from './types';

export type FilmProblem = ExcelProblem | 'not-csv' | 'no-table' | 'too-few-rows';

export type FilmRequest =
  /** Read a file and make its film. */
  | { id: number; type: 'open'; file: File; sheet?: number }
  /** Another film from the same file: another column, or another finding first. */
  | { id: number; type: 'retell'; measure?: number; lead?: string }
  /** The rows behind one number. */
  | { id: number; type: 'rows'; fact: string }
  | { id: number; type: 'csv'; fact: string };

export interface RowsBehind {
  header: string[];
  /** The first few, each with its row number in the file. */
  rows: { row: number; cells: string[] }[];
  total: number;
  /** What was counted: rows, or the values of a file with a column per period. */
  noun: 'row' | 'value';
}

export type FilmResponse =
  | ({ id: number; type: 'film' } & FilmResult)
  | { id: number; type: 'problem'; problem: FilmProblem }
  | ({ id: number; type: 'rows' } & RowsBehind)
  | { id: number; type: 'csv'; text: string }
  | { id: number; type: 'crashed'; message: string };
