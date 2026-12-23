// Merges the runs into report/results.json and renders report/REPORT.md from it.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { COLUMNS } from './columns.mjs';
import { KNOWN, UNSETTLED } from './known.mjs';

export const REPORT = join(import.meta.dirname, '..', 'report');
const TOOLS = { filter: 'Filter', match: 'Match', combine: 'Combine', home: 'Home page', platform: 'Browser features' };

/** One word for a cell: the worst of its runs, and "mixed" when they disagree. */
export function statusOf(runs) {
  if (!runs?.length) return 'not run';
  const seen = new Set(runs.map((r) => r.status));
  if (seen.size === 1) return runs[0].status;
  return 'mixed';
}

/** Files from the reporter, one per column, checks file and pass, as one table. */
export function merge(parts, meta) {
  const columns = Object.keys(COLUMNS).filter((c) => parts.some((p) => p.column === c));
  const checks = new Map();
  for (const { column, checks: list } of parts) {
    for (const { id, title, runs } of list) {
      if (!checks.has(id)) checks.set(id, { id, title, cells: {} });
      const cell = (checks.get(id).cells[column] ??= { status: '', runs: [] });
      cell.runs.push(...runs);
      cell.status = statusOf(cell.runs);
    }
  }
  const versions = Object.fromEntries(columns.map((c) => [c, parts.find((p) => p.column === c && p.version).version]));
  const order = Object.keys(TOOLS);
  const rank = (id) => order.indexOf(id.split('/')[0]);
  return { ...meta, versions, checks: [...checks.values()].sort((a, b) => rank(a.id) - rank(b.id)) };
}

const cellText = (cell) => {
  if (!cell) return '**not run**';
  const { status, runs } = cell;
  const good = runs.filter((r) => r.status === 'works').length;
  if (status === 'works') return `works ${good}/${runs.length}`;
  if (status === 'known break') return `**known break** ${runs.length}/${runs.length}`;
  if (status === 'not testable') return 'not testable';
  return `**${status}** (works ${good}/${runs.length})`;
};

export function render(results, notes) {
  const columns = Object.keys(results.versions);
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const count = (column, status) => results.checks.filter((c) => (c.cells[column]?.status ?? 'not run') === status).length;
  const broken = new Set(KNOWN.flatMap((k) => k.checks));
  const least = (wanted) => Math.min(...results.checks.filter((c) => wanted(c.id)).flatMap((c) => columns.map((v) => c.cells[v]?.runs.length ?? 0)));
  const out = [
    '# Do Filter, Match and Combine work in Firefox and Safari\'s engine?',
    '',
    '<!-- Written by run.mjs from results.json, lib/known.mjs and NOTES.md. Edit those, not this file. -->',
    '',
    `Run on ${results.date} against the built site at commit \`${results.commit}\`, on ${results.machine}. The checks behind a break ran at least ${least((id) => broken.has(id))} times in every browser, Chromium included; every other check at least ${least((id) => !broken.has(id))}. Each cell says how many runs it stands on.`,
    '',
    notes.summary.trim(),
    '',
    '## The browsers',
    '',
    row(['', 'Version', 'From Playwright', 'Works', 'Known break', 'Not testable', 'Broken or mixed']),
    row(Array(7).fill('---')),
    ...columns.map((c) =>
      row([COLUMNS[c].label, results.versions[c], COLUMNS[c].playwright, count(c, 'works'), count(c, 'known break'), count(c, 'not testable'), count(c, 'broken') + count(c, 'mixed') + count(c, 'not run')]),
    ),
    '',
    '## Every check in every browser',
  ];
  for (const [tool, label] of Object.entries(TOOLS)) {
    const checks = results.checks.filter((c) => c.id.startsWith(`${tool}/`));
    if (!checks.length) continue;
    out.push('', `### ${label}`, '', row(['Check', ...columns.map((c) => `${COLUMNS[c].label} ${results.versions[c]}`)]), row(['---', ...columns.map(() => '---')]));
    for (const check of checks) out.push(row([check.title.replace(/^(Filter|Match|Combine|Home): /, ''), ...columns.map((c) => cellText(check.cells[c]))]));
  }
  const noted = results.checks.filter((c) => /^(platform|filter\/medium|match\/medium|combine\/heic)/.test(c.id));
  out.push('', '### What some checks measured', '', 'Times are from a shared machine and show only that the work finishes; don\'t compare browsers with them.', '');
  for (const check of noted) {
    out.push(`- **${check.title}**`);
    for (const c of columns) {
      const last = check.cells[c]?.runs.at(-1);
      if (last?.note) out.push(`  - ${COLUMNS[c].label} ${results.versions[c]}: ${last.note}`);
    }
  }
  out.push('', '## App bugs', '');
  KNOWN.forEach((k, i) => {
    out.push(
      `### ${i + 1}. ${k.title}`, '',
      `- **What happens:** ${k.seen}`,
      '- **Exact error:**', ...k.exact.map((e) => `  - \`${e}\``),
      `- **Cause:** ${k.cause}`,
      `- **How sure:** ${k.sure}`,
      `- **Suggested fix (not made here):** ${k.fix}`,
      `- **Checks:** ${k.checks.map((c) => `\`${c}\``).join(', ')} in ${k.columns.map((c) => `${COLUMNS[c].label} ${results.versions[c]}`).join(' and ')}. Expected failures in lib/known.mjs${k.columns.includes('chromium') ? '' : '; Chromium passes them'}.`,
      '',
    );
  });
  if (UNSETTLED.length) out.push('## Failed at times, cause not found', '');
  for (const { check, column, seen, thought } of UNSETTLED) {
    const { title, cells } = results.checks.find((c) => c.id === check);
    const { runs } = cells[column];
    const failed = runs.filter((r) => r.status === 'broken').length;
    out.push(`- **${title}**, ${COLUMNS[column].label} ${results.versions[column]}: failed ${failed} of ${runs.length} runs. ${seen} ${thought}`);
  }
  out.push('', notes.rest.trim(), '');
  return out.join('\n');
}

export function readNotes() {
  const [summary, rest] = readFileSync(join(REPORT, 'NOTES.md'), 'utf8').split('<!-- tables go here -->');
  return { summary, rest };
}

/** Returns whether every cell is as expected. */
export function writeReport(folder) {
  const parts = readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(folder, f), 'utf8')));
  const git = (...args) => execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
  const results = merge(parts, {
    date: new Date().toISOString().slice(0, 10),
    // The commit that last changed what is built, so a commit to the checks alone doesn't move it.
    commit: git('log', '-1', '--format=%h', '--', ':/src', ':/public', ':/tools', ':/*.html', ':/package-lock.json', ':/vite.config.ts'),
    machine: `Linux ${release().split('-')[0]}, ${cpus().length} CPU cores, ${Math.round(totalmem() / 2 ** 30)} GB RAM`,
  });
  writeFileSync(join(REPORT, 'results.json'), JSON.stringify(results, null, 1) + '\n');
  writeFileSync(join(REPORT, 'REPORT.md'), render(results, readNotes()));
  const bad = results.checks.flatMap((c) => Object.keys(results.versions).filter((v) => !['works', 'known break', 'not testable'].includes(c.cells[v]?.status) && !UNSETTLED.some((u) => u.check === c.id && u.column === v)).map((v) => `${v}: ${c.title}`));
  console.log(bad.length ? `\nNot as expected:\n${bad.join('\n')}` : `\nEvery check is as expected${UNSETTLED.length ? `, apart from ${UNSETTLED.length} listed as failing at times` : ''}. See ${join(REPORT, 'REPORT.md')}`);
  return bad.length === 0;
}
