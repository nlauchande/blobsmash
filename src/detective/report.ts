/** The downloadable report: one self-contained HTML page listing what was found and every step taken. */
import type { Step } from './clean';
import type { FileCase, JoinCase, JoinedStep } from './investigate';
import { KIND_LABEL } from './kinds';
import { aboutFile, aboutJoin, aboutJoined, count, stepCount } from './words';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Spaces at the ends of a value are shown, since they are often the whole point. */
export const visible = (v: string) => (v === '' ? '(empty)' : v.replace(/^[\s\u00a0\u200b]+|[\s\u00a0\u200b]+$/g, (m) => '␣'.repeat(m.length)));

export interface ReportInput {
  when: string;
  files: FileCase[];
  /** Lines skipped above a table, per file. */
  skipped: Map<number, string[]>;
  others: { path: string; why: string }[];
  joins: JoinCase[];
  joined?: { steps: JoinedStep[]; rows: number };
  short: (path: string) => string;
}

function stepRow(s: Step): string {
  const examples = s.examples.slice(0, 3).map((e) => `<code>${esc(visible(e.before))}</code> → <code>${esc(e.after)}</code>`).join('<br>');
  return `<tr class="${s.on ? '' : 'off'}"><td><b>${s.on ? 'Done' : 'Not done'}</b></td><td>${esc(s.title)}<br><small>${esc(s.why)}</small></td><td>${esc(stepCount(s))}</td><td>${examples}</td></tr>`;
}

export function reportHtml(input: ReportInput): string {
  const { files, joins, others, joined, short } = input;
  const parts: string[] = [];
  parts.push(`<h1>What the detective found</h1><p>${esc(input.when)}. ${esc(count(files.length, 'table'))} read, ${esc(count(others.length, 'other file'))} left alone. The original files were not changed.</p>`);
  for (const f of files) {
    const done = f.steps.filter((s) => s.on && s.touched);
    const skipped = input.skipped.get(f.n) ?? [];
    parts.push(
      `<section><h2>${esc(f.path)}</h2><p>${esc(aboutFile(f))}</p>`,
      `<p>${esc(count(f.rows, 'row'))} as read, ${esc(count(f.rowsNow, 'row'))} after cleaning, ${esc(count(f.columns.length, 'column'))}. ${esc(count(done.length, 'cleaning step'))} done.</p>`,
      f.notes.length || skipped.length ? `<ul>${skipped.length ? `<li>${esc(count(skipped.length, 'line'))} above the table skipped: ${skipped.map((l) => `“${esc(l)}”`).join(', ')}</li>` : ''}${f.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '',
      `<h3>Columns</h3><table><tr><th>Column</th><th>Holds</th><th>Because</th></tr>${f.columns.map((c) => `<tr><td>${esc(c.name)}</td><td>${KIND_LABEL[c.kind]}</td><td>${esc(c.why)}</td></tr>`).join('')}</table>`,
      `<h3>Cleaning</h3>`,
      f.steps.some((s) => s.touched) ? `<table><tr><th></th><th>Step</th><th>Changes</th><th>Examples</th></tr>${f.steps.filter((s) => s.touched).map(stepRow).join('')}</table>` : '<p>Nothing to clean was found.</p>',
      ...f.questions.map((q) => `<p><b>Question:</b> ${esc(q.text)} ${esc(q.detail)}<br><b>Answer:</b> ${q.answer === undefined ? 'Not answered, so these were left as they are.' : esc(q.options.find((o) => o.value === q.answer)!.label)}</p>`),
      '</section>',
    );
  }
  parts.push('<section><h2>How the files join</h2>');
  if (!joins.length) parts.push('<p>No columns were found that join these files.</p>');
  for (const j of joins) {
    const say = aboutJoin(j, files, short);
    parts.push(`<h3>${esc(say.title)}</h3><p><b>${j.answer === 'yes' ? 'Accepted' : j.answer === 'no' ? 'Rejected' : 'Suggested, not decided'}</b> (${j.strength}). ${esc(say.why)}</p><ul>${say.facts.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);
  }
  if (joined) parts.push(`<p><b>Joined table:</b> ${esc(aboutJoined(joined.steps, joined.rows, files, short))}</p>`);
  parts.push('</section>');
  if (others.length) parts.push(`<section><h2>Files left alone</h2><table><tr><th>File</th><th>Why</th></tr>${others.map((o) => `<tr><td>${esc(o.path)}</td><td>${esc(o.why)}</td></tr>`).join('')}</table></section>`);
  parts.push('<footer><p>Made by <b>blobsmash detective</b> in a browser tab. No file was uploaded, and every sentence above is filled in from counts, not written by a model.</p></footer>');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Detective report</title>
<style>
:root{color-scheme:light dark}body{max-width:60rem;margin:2rem auto;padding:0 1rem;font:16px/1.5 system-ui,sans-serif}
h1{letter-spacing:-.03em}section{margin-top:2.5rem;border-top:1px solid #8886}h2{overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;font-size:.92rem}th,td{padding:.4rem .6rem .4rem 0;border-bottom:1px solid #8884;text-align:left;vertical-align:top;overflow-wrap:anywhere}
code{white-space:pre-wrap}small{opacity:.75}.off{opacity:.65}
</style></head><body>
${parts.join('\n')}
</body></html>
`;
}
