// Acceptance tests for change 0020, row 5: which tasks fit the files dropped on the home page.
import { describe, expect, it } from 'vitest';
import { tasksFor } from '../../../src/fits';

const fits = (...names: string[]) => tasksFor(names.map((name) => ({ name, type: '' })));

// Predict a column joined the list with 0011 (edit approved by Natu, 2027-01-01).
describe('tasks that fit', () => {
  it.each(['a.csv', 'a.TSV', 'a.xlsx', 'a.xlsm'])('one %s: all four', (name) => {
    expect(fits(name)).toEqual(['find', 'match', 'predict', 'combine']);
  });

  it.each(['a.parquet', 'a.pq', 'a.json', 'a.jsonl', 'a.ndjson', 'a.txt'])('one %s: find rows, match or predict', (name) => {
    expect(fits(name)).toEqual(['find', 'match', 'predict']);
  });

  it.each(['a.pdf', 'a.jpg', 'a.png', 'a.heic', 'a.xls'])('one %s: combine', (name) => {
    expect(fits(name)).toEqual(['combine']);
  });

  it('two files: match, and combine when they are of one kind', () => {
    expect(fits('a.csv', 'b.csv')).toEqual(['match', 'combine']);
    expect(fits('a.csv', 'b.xlsx')).toEqual(['match']);
    expect(fits('a.parquet', 'b.json')).toEqual(['match']);
    expect(fits('a.pdf', 'b.png')).toEqual(['combine']);
  });

  it('more files: combine, when they are all of one kind', () => {
    expect(fits('a.csv', 'b.csv', 'c.csv')).toEqual(['combine']);
    expect(fits('a.csv', 'b.csv', 'c.xlsx')).toEqual([]);
  });

  it('anything else: nothing', () => {
    expect(fits('notes.docx')).toEqual([]);
    expect(fits('a.csv', 'b.pdf')).toEqual([]);
    expect(fits('a.csv', 'notes.docx')).toEqual([]);
    expect(fits('a.parquet', 'b.parquet', 'c.parquet')).toEqual([]);
    expect(fits()).toEqual([]);
  });
});
