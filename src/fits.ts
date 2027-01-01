/** Which tasks can open the files dropped on the home page, going by their names and types. */
import { extensionOf, kindOf } from './kinds';

export type Task = 'find' | 'match' | 'predict' | 'combine';

/** What Find rows, Match and Predict a column open, as `sourceKind` in filter/engine.ts says. The home page loads no tool. */
const DATA = ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'parquet', 'pq', 'json', 'jsonl', 'ndjson'];

export function tasksFor(files: { name: string; type: string }[]): Task[] {
  if (files.length === 0) return [];
  const data = files.every((file) => DATA.includes(extensionOf(file.name)));
  const kind = kindOf(files[0]!);
  const tasks: Task[] = [];
  if (data && files.length === 1) tasks.push('find');
  if (data && files.length <= 2) tasks.push('match');
  if (data && files.length === 1) tasks.push('predict');
  if (kind && files.every((file) => kindOf(file) === kind)) tasks.push('combine');
  return tasks;
}
