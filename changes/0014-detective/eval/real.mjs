// node changes/0014-detective/eval/real.mjs <folder holding jaffle/ flights/ northwind/> <out.json> <names…>
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const [dir, out, ...names] = process.argv.slice(2);
const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { scoreReal } = await server.ssrLoadModule('/changes/0014-detective/eval/real.ts');
  const folders = [];
  for (const n of names) folders.push(await scoreReal(dir, n));
  for (const f of folders) {
    console.log(`${f.folder}: subjects ${f.subjects.filter((s) => s.said === s.truth).length}/${f.subjects.length}, kinds ${f.kinds.filter((k) => k.right).length}/${f.kinds.length}, joins ${f.joins.truth.length - f.joins.missed.length}/${f.joins.truth.length} found, ${f.joins.wrong.length} wrong of ${f.joins.suggested.length}`);
    for (const s of f.subjects) if (s.said !== s.truth) console.log('  subject', s.file, s.truth, '→', s.said);
    for (const k of f.kinds) if (!k.right) console.log('  kind', k.file, k.column, k.truth, '→', k.said);
    console.log('  missed', JSON.stringify(f.joins.missed), 'wrong', JSON.stringify(f.joins.wrong));
    for (const s of f.steps) console.log('  step', s.on ? 'on ' : 'off', s.file, '·', s.step, s.touched, JSON.stringify(s.examples.slice(0, 3)));
    for (const q of f.questions) console.log('  question', q);
  }
  writeFileSync(out, `${JSON.stringify({ commit: execSync('git rev-parse --short HEAD').toString().trim(), date: new Date().toISOString(), folders }, null, 1)}\n`);
} finally {
  await server.close();
}
