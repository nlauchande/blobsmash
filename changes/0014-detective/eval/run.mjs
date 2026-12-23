// node changes/0014-detective/eval/run.mjs dev|heldout [out.json] [pattern for folder ids]
// Vite (already a dependency) loads the TypeScript; nothing is built or served.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { createServer } from 'vite';

const [which = 'dev', file, only] = process.argv.slice(2);
const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { scoreAll } = await server.ssrLoadModule('/changes/0014-detective/eval/score.ts');
  const folders = await scoreAll(which, only);
  const sum = (f) => folders.reduce((n, x) => n + f(x), 0);
  const pct = (a, b) => `${a}/${b} (${b ? ((100 * a) / b).toFixed(1) : '-'}%)`;
  const cells = (k) => `fixed ${pct(sum((x) => x[k].fixed), sum((x) => x[k].planted))}, changed ${sum((x) => x[k].changed)}: right ${sum((x) => x[k].right)}, restyled ${sum((x) => x[k].restyled)}, partly ${sum((x) => x[k].partly)}, wrong ${sum((x) => x[k].wrong)}; rows removed ${sum((x) => x[k].rowsRemovedRight)} right of ${sum((x) => x[k].rowsRemoved)}, planted ${sum((x) => x[k].rowsPlanted)}`;
  console.log(`${which}: ${folders.length} folders, ${sum((x) => x.files)} files, misread ${sum((x) => x.misread.length)}`);
  console.log('subjects', pct(sum((x) => x.subjects.filter((s) => s.said === s.truth).length), sum((x) => x.subjects.length)));
  console.log('kinds', pct(sum((x) => x.kinds.filter((s) => s.said === s.truth).length), sum((x) => x.kinds.length)));
  console.log('as opened:', cells('asOpened'));
  console.log('everything on:', cells('everythingOn'));
  console.log('questions asked', sum((x) => x.questions.asked), 'needed', sum((x) => x.questions.needed));
  console.log('joins found', pct(sum((x) => x.joins.found), sum((x) => x.joins.truth)), 'suggested right', pct(sum((x) => x.joins.right), sum((x) => x.joins.suggested)), 'type right', sum((x) => x.joins.typeRight), 'fine', sum((x) => x.joins.fine));
  if (file) {
    const commit = execSync('git rev-parse --short HEAD').toString().trim();
    writeFileSync(file, `${JSON.stringify({ set: which, commit, date: new Date().toISOString(), machine: `${cpus().length} × ${cpus()[0].model}`, node: process.version, folders }, null, 1)}\n`);
  }
} finally {
  await server.close();
}
