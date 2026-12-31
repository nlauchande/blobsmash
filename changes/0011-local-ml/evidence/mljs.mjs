// ml.js's random forest (ml-random-forest), one-hot encoded. One process per dataset, so a slow one can be stopped.
//   timeout 240 node mljs.mjs <folder with node_modules> <data> <own results> <out> <dataset>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [home, data, own, out, name] = process.argv.slice(2);
const { RandomForestClassifier, RandomForestRegression } = createRequire(join(home, 'x.js'))('ml-random-forest');
mkdirSync(out, { recursive: true });
const { target, task, columns } = JSON.parse(readFileSync(`${data}/specs.json`, 'utf8'))[name];
const { train, test } = JSON.parse(readFileSync(`${own}/${name}.json`, 'utf8'));

function parse(line) {
  const cells = [];
  for (const m of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) cells.push(m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2]);
  return cells;
}
const rows = readFileSync(`${data}/${name}.csv`, 'utf8').trimEnd().split(/\r?\n/).slice(1).map(parse);
const features = columns.map((c, i) => ({ ...c, i })).filter((c) => c.name !== target);
const at = columns.findIndex((c) => c.name === target);
for (const f of features) {
  const seen = train.map((r) => rows[r][f.i]);
  if (f.kind === 'number') f.middle = seen.filter((v) => v !== '').map(Number).sort((a, b) => a - b)[Math.floor(seen.filter((v) => v !== '').length / 2)] ?? 0;
  else f.levels = [...new Set(seen)];
}
const encode = (r) => features.flatMap((f) => (f.kind === 'number' ? [rows[r][f.i] === '' ? f.middle : Number(rows[r][f.i])] : f.levels.map((l) => (rows[r][f.i] === l ? 1 : 0))));
const labels = [...new Set(train.map((r) => rows[r][at]))];
const y = train.map((r) => (task === 'classification' ? labels.indexOf(rows[r][at]) : Number(rows[r][at])));
const started = performance.now();
const Forest = task === 'classification' ? RandomForestClassifier : RandomForestRegression;
const forest = new Forest({ seed: 0, nEstimators: 100, maxFeatures: task === 'classification' ? Math.max(1, Math.round(Math.sqrt(encode(0).length))) : 1, replacement: true, noOOB: true });
forest.train(train.map(encode), y);
const guess = forest.predict(test.map(encode));
const seconds = (performance.now() - started) / 1000;
writeFileSync(`${out}/${name}.json`, JSON.stringify({ 'mljs-forest': { seconds, predictions: task === 'classification' ? [...guess].map((g) => labels[g]) : [...guess] } }));
console.log(name, seconds.toFixed(1));
