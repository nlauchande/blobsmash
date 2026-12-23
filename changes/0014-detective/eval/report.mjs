// node changes/0014-detective/eval/report.mjs — writes results.md from the files in raw/. No number is typed by hand.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = join(import.meta.dirname, '..');
const raw = (name) => (existsSync(join(here, 'raw', name)) ? JSON.parse(readFileSync(join(here, 'raw', name), 'utf8')) : undefined);
const sets = [['Development', raw('dev.json')], ['Held-out', raw('heldout.json')]];
const real = [raw('real-seen.json'), raw('real-unseen.json')];
const after = raw('heldout-after.json');

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
/** Never rounded up to 100%. */
const pct = (a, b) => (b ? (a < b && (100 * a) / b > 99.9 ? 'over 99.9%' : `${((100 * a) / b).toFixed(1)}%`) : 'none');
const of = (a, b) => `${pct(a, b)} (${a.toLocaleString('en')} of ${b.toLocaleString('en')})`;
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const each = (f) => sets.map(([, s]) => (s ? f(s.folders) : 'not run'));
const cell = (v) => `\`${String(v).replace(/\|/g, '\\|').replace(/`/g, "'").replace(/\n/g, ' ') || ' '}\``;
const subjectsRight = (F) => of(sum(F, (x) => x.subjects.filter((s) => s.said === s.truth).length), sum(F, (x) => x.subjects.length));
const named = (F) => F.flatMap((x) => x.subjects).filter((s) => s.said !== null);
const kindsRight = (F) => of(sum(F, (x) => x.kinds.filter((s) => s.said === s.truth).length), sum(F, (x) => x.kinds.length));

function cleaning(mode) {
  const s = (F, k) => sum(F, (x) => x[mode][k]);
  return [
    ['Planted dirt put right (recall)', ...each((F) => of(s(F, 'fixed'), s(F, 'planted')))],
    ['Cells changed', ...each((F) => s(F, 'changed').toLocaleString('en'))],
    ['…that did not end up wrong (precision)', ...each((F) => of(s(F, 'changed') - s(F, 'wrong'), s(F, 'changed')))],
    ['…**changed to something wrong**', ...each((F) => `**${s(F, 'wrong').toLocaleString('en')}**`)],
    ['…same value, written another way', ...each((F) => s(F, 'restyled').toLocaleString('en'))],
    ['…tidied, but a slip is still in them', ...each((F) => s(F, 'partly').toLocaleString('en'))],
    ['Stray rows removed (copies, totals, repeated headers)', ...each((F) => of(s(F, 'rowsRemovedRight'), s(F, 'rowsPlanted')))],
    ['Real rows removed by mistake', ...each((F) => s(F, 'rowsRemoved') - s(F, 'rowsRemovedRight'))],
  ];
}
const DIRT = { trim: 'Stray spaces', blank: 'Blank-like values', date: 'Mixed dates', number: 'Written numbers', spelling: 'Spelling (case, dash, dot)', typo: 'Typing slips' };
const byDirt = (mode) => Object.entries(DIRT).map(([k, label]) => [label, ...each((F) => of(sum(F, (x) => x[mode].byDirt[k]?.fixed ?? 0), sum(F, (x) => x[mode].byDirt[k]?.planted ?? 0)))]);

const tally = (list) => [...list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
const out = [];
const add = (...lines) => out.push(...lines, '');

add('# Results: 0014-detective');
add('Written by `eval/report.mjs` from the files in `raw/`. Not edited by hand.');
add('**Read this first.** The same agent wrote the folders and the rules. The held-out folders use other layouts, names and kinds of dirt, were written before the rules and were run once after the rules were frozen, but they still share one author’s idea of what "messy" means. Expect real folders to go worse than these numbers. The three public folders at the end were not made by me, and are small.');
for (const [name, s] of sets) if (s) add(`- ${name}: ${s.folders.length} folders (${new Set(s.folders.map((f) => f.template)).size} layouts, 5 seeds each), ${sum(s.folders, (x) => x.files)} files, ${sum(s.folders, (x) => x.kinds.length)} columns. Rules at \`${s.commit}\`, ${s.date.slice(0, 10)}, Node ${s.node}, ${s.machine}, ${(sum(s.folders, (x) => x.ms) / 1000).toFixed(0)} s in all.`);

add('## What it says about files and columns');
add(table(['', 'Development', 'Held-out'], [
  ['Files whose header and rows were read right', ...each((F) => of(sum(F, (x) => x.files - x.misread.length), sum(F, (x) => x.files)))],
  ['Subject right ("can’t tell" is right for files outside its 20 subjects)', ...each(subjectsRight)],
  ['Subject right when it named one', ...each((F) => of(named(F).filter((s) => s.said === s.truth).length, named(F).length))],
  ['Subject right when it said "looks like" rather than "might be"', ...each((F) => of(named(F).filter((s) => s.sure && s.said === s.truth).length, named(F).filter((s) => s.sure).length))],
  ['Column meaning right', ...each(kindsRight)],
]));
const KINDS = ['id', 'date', 'money', 'number', 'email', 'phone', 'country', 'category', 'name', 'yes/no', 'text'];
add('Column meaning, by true meaning (share found):');
add(table(['True meaning', 'Development', 'Held-out'], KINDS.map((k) => [k, ...each((F) => { const all = F.flatMap((x) => x.kinds).filter((c) => c.truth === k); return of(all.filter((c) => c.said === k).length, all.length); })])));
for (const [name, s] of sets) {
  if (!s) continue;
  const kinds = tally(s.folders.flatMap((f) => f.kinds.filter((k) => k.said !== k.truth).map((k) => `${f.template} · ${k.file} · ${k.column}: ${k.truth}, said ${k.said}`)));
  const subjects = tally(s.folders.flatMap((f) => f.subjects.filter((k) => k.said !== k.truth).map((k) => `${f.template} · ${k.file}: ${k.truth ?? 'can’t tell'}, said ${k.said ?? 'can’t tell'}`)));
  add(`<details><summary>${name}: what it got wrong (${subjects.length} kinds of subject mistake, ${kinds.length} kinds of column mistake)</summary>`);
  add(...subjects.map(([k, n]) => `- subject, ${n}×: ${k}`), ...kinds.map(([k, n]) => `- column, ${n}×: ${k}`));
  add('</details>');
}

add('## Cleaning, as the page opens');
add('Only the steps that are on by default, no question answered.');
add(table(['', 'Development', 'Held-out'], cleaning('asOpened')));
add(table(['Put right, by kind of dirt', 'Development', 'Held-out'], byDirt('asOpened')));
add('## Cleaning, with every suggestion switched on');
add('Every switch on, and day-or-month questions answered as the file’s owner would. This is what the off-by-default steps would do if someone accepted them all without looking.');
add(table(['', 'Development', 'Held-out'], cleaning('everythingOn')));
add(table(['Put right, by kind of dirt', 'Development', 'Held-out'], byDirt('everythingOn')));
for (const [name, s] of sets) {
  if (!s) continue;
  const groups = new Map();
  for (const f of s.folders) for (const w of f.wrongCells) {
    const key = `${w.mode} · ${f.template} · ${w.file} · ${w.column}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  add(`<details><summary>${name}: cells changed to something wrong, by column (${groups.size})</summary>`);
  add(...[...groups].sort((a, b) => b[1].length - a[1].length).map(([k, list]) => `- ${list.length}×, ${k}: such as ${cell(list[0].shown)} → ${cell(list[0].got || '(empty)')}, should be ${cell(list[0].truth || '(empty)')}`));
  add('</details>');
}
add('## Questions');
add(table(['', 'Development', 'Held-out'], [
  ['Asked', ...each((F) => sum(F, (x) => x.questions.asked))],
  ['Needed (dates in the file really could be read both ways)', ...each((F) => sum(F, (x) => x.questions.needed))],
]));

add('## Joins');
add('A pair counts as found only if both columns are right. Pairs that share a parent also in the folder, such as payments and subscriptions of the same customers, are neither right nor wrong ("fine").');
add(table(['', 'Development', 'Held-out'], [
  ['True joins found (recall)', ...each((F) => of(sum(F, (x) => x.joins.found), sum(F, (x) => x.joins.truth)))],
  ['Suggestions that are true (precision)', ...each((F) => of(sum(F, (x) => x.joins.right), sum(F, (x) => x.joins.suggested)))],
  ['Right about one-to-one or one-to-many, and which side', ...each((F) => of(sum(F, (x) => x.joins.typeRight), sum(F, (x) => x.joins.right)))],
  ['"Fine" pairs also suggested', ...each((F) => sum(F, (x) => x.joins.fine))],
]));
for (const [name, s] of sets) {
  if (!s) continue;
  const missed = tally(s.folders.flatMap((f) => f.joins.missed.map((m) => `missed, ${f.template}: ${m}`)));
  const wrong = tally(s.folders.flatMap((f) => f.joins.wrong.map((m) => `wrong, ${f.template}: ${m}`)));
  add(`${name}: ${missed.length + wrong.length ? '' : 'no mistakes.'}`, ...[...missed, ...wrong].map(([k, n]) => `- ${n}× ${k}`));
}

if (after) {
  const F = after.folders;
  add('## After looking at the held-out mistakes');
  add(`These numbers are **not** held-out any more: rules were changed after reading the mistakes above (rules at \`${after.commit}\`). They only show that the fixes work.`);
  add(table(['', 'Held-out folders, after fixes'], [
    ['Subject right', subjectsRight(F)], ['Column meaning right', kindsRight(F)],
    ['Dirt put right, as opened', of(sum(F, (x) => x.asOpened.fixed), sum(F, (x) => x.asOpened.planted))], ['Cells changed to something wrong, as opened', sum(F, (x) => x.asOpened.wrong)],
    ['True joins found', of(sum(F, (x) => x.joins.found), sum(F, (x) => x.joins.truth))], ['Suggestions that are true', of(sum(F, (x) => x.joins.right), sum(F, (x) => x.joins.suggested))],
  ]));
}

add('## Public folders I did not make');
add('The answers were typed in by the same agent before running any rule on them. Cleaning isn’t scored, because no clean copy exists; what it did is listed. Two caveats on Northwind: one held-out layout imitates it, so it isn’t wholly new to the author; and the first attempt stopped before any result, because rows of `customers.csv` hold unquoted commas that the scoring script didn’t expect. Only the script was changed. Those rows are shifted one column to the right in the source file; the page says so but can’t repair them.');
for (const [i, r] of real.entries()) {
  if (!r) continue;
  for (const f of r.folders) {
    add(`### ${{ jaffle: 'Jaffle Shop (dbt)', flights: 'nycflights13 lookup files', northwind: 'Northwind' }[f.folder]}`);
    add(`${i === 0 ? 'Could be looked at while fixing rules.' : 'Run once, after the rules were frozen.'} ${f.files.length} files from <${f.source}>, rules at \`${r.commit}\`.`);
    add(table(['', ''], [
      ['Subject right', of(f.subjects.filter((s) => s.said === s.truth).length, f.subjects.length)],
      ['Column meaning right', of(f.kinds.filter((k) => k.right).length, f.kinds.length)],
      ['True joins found', of(f.joins.truth.length - f.joins.missed.length, f.joins.truth.length)],
      ['Suggestions that are true', of(f.joins.suggested.length - f.joins.wrong.length, f.joins.suggested.length)],
    ]));
    const lines = [
      ...f.subjects.filter((s) => s.said !== s.truth).map((s) => `- subject: ${s.file}: ${s.truth ?? 'can’t tell'}, said ${s.said ?? 'can’t tell'}`),
      ...f.kinds.filter((k) => !k.right).map((k) => `- column: ${k.file} · ${k.column}: ${k.truth.replace(/\|/g, ' or ')}, said ${k.said}`),
      ...f.joins.missed.map((j) => `- missed join: ${j.join(' = ')}`),
      ...f.joins.wrong.map((j) => `- wrong join: ${j.ends.join(' = ')} (${j.type}, "${j.strength}")`),
      ...f.steps.map((s) => `- cleaning, ${s.on ? 'on' : 'off'}: ${s.file}: ${s.step}, ${s.touched}×, such as ${cell(s.examples[0]?.before)} → ${cell(s.examples[0]?.after)}`),
      ...f.questions.map((q) => `- asked: ${q}`),
    ];
    if (lines.length) add(...lines);
  }
}
writeFileSync(join(here, 'results.md'), `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`);
console.log('wrote results.md');
