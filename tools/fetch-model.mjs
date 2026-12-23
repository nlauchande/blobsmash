/**
 * Fetches a model for "Ask your file", so this site can offer it for download:
 *
 *   npm run model                 lists the models
 *   npm run model -- qwen3.5-0.8b fetches one into public/models/<id>/
 *   npm run model -- qwen3.5-0.8b --from path/to/file.gguf   uses a file you have
 *
 * The version and the hash of every part are pinned in src/ask/models.ts, and
 * a file that differs is not kept. Parts are 90 MiB, under GitHub Pages'
 * limit for one file. public/models/ is git-ignored: weights are never committed.
 * Runs on the site owner's machine only. The page itself fetches from its own site.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

const ROOT = join(import.meta.dirname, '..');
const { module } = await runnerImport(join(ROOT, 'src', 'ask', 'models.ts'));
const { MODELS, PART_BYTES } = module;
const { positionals, values } = parseArgs({ allowPositionals: true, options: { from: { type: 'string' } } });
const mb = (n) => `${Math.round(n / 1e6)} MB`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const model = MODELS.find((m) => m.id === positionals[0]);
if (!model) {
  console.log('Models:\n' + MODELS.map((m) => `  ${m.id.padEnd(20)} ${mb(m.bytes).padStart(8)}  ${m.licence}  ${m.repo}`).join('\n'));
  process.exit(positionals[0] ? 1 : 0);
}

const out = join(ROOT, 'public', 'models', model.id);
const part = (i) => join(out, `part-${String(i).padStart(2, '0')}.bin`);
const about = join(out, 'model.json');
mkdirSync(out, { recursive: true });
// Written last, so a site never offers a model that is only half there.
rmSync(about, { force: true });

const base = `https://huggingface.co/${model.repo}/resolve/${model.revision}`;
const have = (i) => existsSync(part(i)) && sha256(readFileSync(part(i))) === model.sha256[i];
let first = 0;
while (first < model.sha256.length && have(first)) first++;
if (first < model.sha256.length) {
  let source;
  if (values.from) source = createReadStream(values.from, { start: first * PART_BYTES });
  else {
    const response = await fetch(`${base}/${model.file}`, first > 0 ? { headers: { range: `bytes=${first * PART_BYTES}-` } } : {});
    if (!response.ok || (first > 0 && response.status !== 206)) throw new Error(`${response.status} from ${base}/${model.file}`);
    source = Readable.fromWeb(response.body);
  }
  let chunks = [];
  let size = 0;
  let i = first;
  const flush = () => {
    const bytes = Buffer.concat(chunks);
    if (i >= model.sha256.length || sha256(bytes) !== model.sha256[i]) throw new Error(`Part ${i} is not the file pinned in src/ask/models.ts. Nothing more was kept.`);
    writeFileSync(part(i), bytes);
    i++;
    console.log(`part ${i} of ${model.sha256.length}`);
    chunks = [];
    size = 0;
  };
  for await (let chunk of source) {
    while (size + chunk.length >= PART_BYTES) {
      const room = PART_BYTES - size;
      chunks.push(chunk.subarray(0, room));
      size = PART_BYTES;
      flush();
      chunk = chunk.subarray(room);
    }
    if (chunk.length > 0) {
      chunks.push(chunk);
      size += chunk.length;
    }
  }
  if (size > 0) flush();
  if (i !== model.sha256.length) throw new Error('The file ended early. Run this again: it carries on where it stopped.');
}

// Apache-2.0 asks that the licence travels with the files.
if (!existsSync(join(out, 'LICENSE.txt'))) {
  const licence = await fetch(model.licenceUrl);
  if (!licence.ok) throw new Error(`${licence.status} from ${model.licenceUrl}`);
  writeFileSync(join(out, 'LICENSE.txt'), await licence.text());
}
writeFileSync(about, JSON.stringify({ id: model.id, parts: model.sha256.length, source: `${base}/${model.file}`, licence: model.licence }, null, 2));
console.log(`${model.name} is in public/models/${model.id}/ (${mb(model.bytes)}). Build the site to include it.`);
