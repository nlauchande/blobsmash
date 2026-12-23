/**
 * Runs the eval. Needs Playwright with Chromium, and the model file:
 *
 *   node tests/ask-eval/run.mjs --model path/to/model.gguf --split dev|held-out --out results.json
 *     [--threads 1] [--samples] [--no-grammar] [--budget minutes] [--only table-id] [--shard 0/2] [--port 5212]
 *
 *   node tests/ask-eval/run.mjs --report results.json[,more.json]
 *
 * Results are saved after every question, and a second run carries on where
 * the first stopped. Exits with 3 when there are questions left. Playwright is
 * not a dependency of this repo: set NODE_PATH to a folder that has it.
 */
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { rolldown } from 'rolldown';

const ROOT = resolve(import.meta.dirname, '..', '..');
const { values: a } = parseArgs({
  options: {
    model: { type: 'string' }, split: { type: 'string', default: 'dev' }, out: { type: 'string' }, threads: { type: 'string', default: '1' },
    samples: { type: 'boolean', default: false }, 'no-grammar': { type: 'boolean', default: false }, budget: { type: 'string', default: '7' },
    only: { type: 'string' }, shard: { type: 'string' }, port: { type: 'string', default: '5212' }, report: { type: 'string' },
  },
});

// Threads need a cross-origin isolated page. GitHub Pages can't give one, so the site runs on one thread.
const isolated = Number(a.threads) > 1 ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {};
const esm = join(ROOT, 'node_modules', '@wllama', 'wllama', 'esm');
const PAGE = `<!doctype html><title>eval</title><script type="module">
import { Wllama, LoggerWithoutDebug } from '/esm/index.js';
let w;
window.load = async (model, threads) => {
  w = new Wllama({ default: '/esm/wasm/wllama.wasm' }, { logger: LoggerWithoutDebug });
  w.setCompat(null);
  const blob = await (await fetch('/model')).blob();
  const start = performance.now();
  await w.loadModel([blob], { n_ctx: 4096, n_parallel: 1, n_threads: threads, n_gpu_layers: 0 });
  return { model, bytes: blob.size, loadMs: Math.round(performance.now() - start), threads, isolated: crossOriginIsolated, browser: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0] };
};
window.complete = async (messages, grammar) => {
  const r = await w.createChatCompletion({ messages, temperature: 0, max_tokens: 400, cache_prompt: true, chat_template_kwargs: { enable_thinking: false }, ...(grammar ? { grammar } : {}) });
  return { text: r.choices[0].message.content ?? '', timings: r.timings };
};
window.ready = true;
</script>`;

const temp = mkdtempSync(join(ROOT, 'node_modules', '.ask-eval-'));
let server;
let browser;
let finished = true;
try {
  const bundle = await rolldown({ input: join(import.meta.dirname, 'run.ts'), platform: 'node' });
  // Written two folders down, so duck.ts finds node_modules from there too.
  await bundle.write({ file: join(temp, 'run.mjs'), format: 'esm' });
  const { run, report } = await import(pathToFileURL(join(temp, 'run.mjs')).href);
  if (a.report) {
    report(a.report.split(',').map((f) => resolve(f)).join(','));
  } else {
    if (!a.model || !existsSync(a.model) || !a.out) throw new Error('Needs --model and --out.');
    server = createServer((req, res) => {
      const path = req.url === '/model' ? a.model : req.url?.startsWith('/esm/') ? join(esm, req.url.slice(5)) : undefined;
      if (req.url === '/') return void res.writeHead(200, { 'content-type': 'text/html', ...isolated }).end(PAGE);
      if (!path || path.includes('..') || !existsSync(path)) return void res.writeHead(404).end();
      const type = { '.js': 'text/javascript', '.wasm': 'application/wasm' }[extname(path)] ?? 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'content-length': statSync(path).size, ...isolated });
      createReadStream(path).pipe(res);
    }).listen(Number(a.port), '127.0.0.1');
    const { chromium } = createRequire(join(process.env.NODE_PATH ?? dirname(import.meta.dirname), 'x.js'))('playwright');
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(`http://127.0.0.1:${a.port}/`);
    await page.waitForFunction('window.ready');
    const model = {
      load: () => page.evaluate(({ m, t }) => window.load(m, t), { m: basename(a.model), t: Number(a.threads) }),
      complete: (messages, grammar) => page.evaluate(({ m, g }) => window.complete(m, g), { m: messages, g: grammar }),
    };
    finished = await run(model, {
      model: basename(a.model), split: a.split, threads: Number(a.threads), samples: a.samples, grammar: !a['no-grammar'],
      out: resolve(a.out), budgetMs: Number(a.budget) * 60_000, ...(a.only ? { only: a.only } : {}), ...(a.shard ? { shard: a.shard } : {}),
    });
  }
} finally {
  await browser?.close();
  server?.close();
  rmSync(temp, { recursive: true, force: true });
}
process.exit(finished ? 0 : 3);
