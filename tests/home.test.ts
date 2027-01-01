import { describe, expect, it } from 'vitest';
import { sourceKind } from '../src/filter/engine';
import { tasksFor } from '../src/fits';
import { describeDrop } from '../src/home';

describe('tasksFor', () => {
  it('offers Find rows for exactly the files it opens', () => {
    for (const extension of ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'xls', 'parquet', 'pq', 'json', 'jsonl', 'ndjson', 'pdf', 'png', 'docx', ''])
      expect(tasksFor([{ name: `a.${extension}`, type: '' }]).includes('find'), extension).toBe(Boolean(sourceKind(`a.${extension}`)));
  });
});

describe('describeDrop', () => {
  const said = (names: string[], tasks: number) => Object.values(describeDrop(names.map((name) => ({ name })), tasks)).join('');
  it('says what opens the files, or that nothing does', () => {
    expect(said(['a.csv'], 3)).toBe('a.csv opens with these');
    expect(said(['a.pdf'], 1)).toBe('a.pdf opens with this');
    expect(said(['a.csv', 'b.csv', 'c.csv'], 1)).toBe('3 files open with this');
    expect(said(['a.docx'], 0)).toBe('a.docx can’t be opened by any task here.');
    expect(said(['a.csv', 'b.pdf'], 0)).toBe('2 files can’t be opened together by any task here.');
  });
});
