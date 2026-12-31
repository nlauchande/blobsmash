// Trains blobsmash's own models on the prepared datasets, in Node, and writes the split and the
// held-out predictions so compare.py can score every engine on the same rows.
//   npx rolldown changes/0011-local-ml/evidence/blobsmash.ts --file /tmp/blobsmash.mjs --platform node
//   node /tmp/blobsmash.mjs <data folder> <out folder> [dataset,dataset] [seed]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { columnNamed, frameFromCsv, takeRows, type ColumnSpec } from '../../../src/learn/frame';
import { SEED, TEST_SHARE, type Task } from '../../../src/learn/limits';
import { holdOut, quantileStrata } from '../../../src/learn/split';
import { predict, train } from '../../../src/learn/train';

const [data, out, only, seedText] = process.argv.slice(2) as [string, string, string?, string?];
const seed = Number(seedText ?? SEED);
mkdirSync(out, { recursive: true });
const specs = JSON.parse(readFileSync(`${data}/specs.json`, 'utf8')) as Record<string, { target: string; task: Task; columns: ColumnSpec[] }>;
for (const [name, { target, task, columns }] of Object.entries(specs)) {
  if (only && !only.split(',').includes(name)) continue;
  const frame = frameFromCsv(readFileSync(`${data}/${name}.csv`), columns);
  const y = columnNamed(frame, target);
  // The split the app itself makes, written out for the other engines.
  const strata = y.kind === 'category' ? orderOf(y.levels, y.codes) : quantileStrata(y.values);
  const split = holdOut(strata, Int32Array.from({ length: frame.rows }, (_, i) => i), TEST_SHARE, seed);
  const started = performance.now();
  const trained = train(frame, target, task, { seed });
  const seconds = (performance.now() - started) / 1000;
  const guess = predict(trained.model, takeRows({ rows: frame.rows, columns: frame.columns.filter((c) => c.name !== target) }, split.test));
  writeFileSync(
    `${out}/${name}.json`,
    JSON.stringify({
      train: [...split.train],
      test: [...split.test],
      seconds,
      kind: trained.model.kind,
      report: trained.report,
      predictions: guess.task === 'classification' ? Array.from(guess.codes, (c) => trained.model.labels[c]) : [...guess.values],
    }),
  );
  const r = trained.report;
  console.log(
    name.padEnd(20), frame.rows, `${seconds.toFixed(1)}s`, trained.model.kind, 'rounds' in trained.model ? trained.model.rounds : '',
    r.task === 'classification' ? `acc ${r.accuracy.toFixed(4)} f1 ${r.f1.toFixed(4)} base ${r.baseline.accuracy.toFixed(4)}` : `r2 ${r.r2.toFixed(4)} mae ${r.mae.toFixed(4)} base ${r.baseline.mae.toFixed(4)}`,
    '| tried', trained.tried.map((t) => `${t.name} ${t.loss.toPrecision(4)}`).join(', '),
    '| leaks', trained.leaks.map((l) => l.column).join(), 'twins', trained.twins.toFixed(3), '| top', trained.importance.slice(0, 3).map((i) => i.column).join(),
  );
}

function orderOf(levels: string[], codes: Int32Array): Int32Array {
  const collator = new Intl.Collator('en', { numeric: true });
  const sorted = levels.map((_, i) => i).sort((a, b) => collator.compare(levels[a]!, levels[b]!));
  const place = new Map(sorted.map((code, i) => [code, i]));
  return codes.map((c) => place.get(c)!);
}
