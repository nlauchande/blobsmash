/**
 * The work behind the page: holds the open file, makes its film and looks up the
 * rows behind a number. Runs in the film worker, and in tests without one.
 */
import { ExcelError } from '../filter/excel';
import { toCsv } from '../table/csv';
import { buildModel, cellsOf, type Model } from './model';
import type { FilmProblem, RowsBehind } from './protocol';
import { readGrid, type ReadResult } from './read';
import { tell, type Told } from './story';
import type { FilmResult } from './types';
import { cleanLabel } from './values';

const SHOWN = 6;

export class Desk {
  private name = '';
  private read?: ReadResult;
  private model?: Model;
  private told?: Told;

  open(name: string, bytes: Uint8Array, sheet?: number): FilmResult | FilmProblem {
    this.model = this.told = this.read = undefined;
    this.name = name;
    let read: ReturnType<typeof readGrid>;
    try {
      read = readGrid(name, bytes, sheet);
    } catch (error) {
      if (error instanceof ExcelError) return error.problem;
      throw error;
    }
    if (typeof read === 'string') return read;
    this.read = read;
    return this.retell();
  }

  retell(measure?: number, lead?: string): FilmResult | FilmProblem {
    if (!this.read) return 'empty';
    const model = buildModel(this.read.grid, measure);
    if ('problem' in model) return model.problem;
    this.model = model;
    this.told = tell(model, this.name, lead);
    const { sheets, sheet } = this.read;
    return {
      film: this.told.film,
      looked: this.told.looked,
      notes: model.notes,
      measures: model.measures,
      measure: model.measure.column,
      ...(sheets && { sheets, sheet }),
    };
  }

  rows(fact: string): RowsBehind {
    const [model, rows] = [this.model!, this.told!.book.rowsOf(fact)];
    return {
      header: model.header.map((h) => cleanLabel(h, 40)),
      rows: Array.from(rows.slice(0, SHOWN), (r) => ({ row: model.line[r]! + 1, cells: cellsOf(model, r).map((c) => cleanLabel(c, 60)) })),
      total: rows.length,
      noun: model.noun,
    };
  }

  /** Every row behind a number, exactly as it is in the file, with its row number first. */
  csv(fact: string): string {
    const [model, rows] = [this.model!, this.told!.book.rowsOf(fact)];
    return toCsv([['Row in file', ...model.header], ...Array.from(rows, (r) => [String(model.line[r]! + 1), ...cellsOf(model, r)])]);
  }
}

