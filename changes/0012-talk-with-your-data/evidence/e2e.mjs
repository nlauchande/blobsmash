/**
 * Drives the built site in Chromium with a real model, and checks each answer
 * against plain JavaScript over the same rows (not DuckDB, not our SQL).
 *
 *   npm run model -- <id> && npm run build
 *   NODE_PATH=<folder with playwright> node changes/0012-talk-with-your-data/evidence/e2e.mjs --out <folder> [--gguf file] [--port 5212]
 *
 * Serves dist/ itself, so it can take the server away and publish a "new version".
 */
import { existsSync, mkdirSync, readFileSync, statSync, createReadStream, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { out: { type: 'string' }, gguf: { type: 'string' }, dist: { type: 'string' }, port: { type: 'string', default: '5212' }, only: { type: 'string', default: 'hosted,offline,update,own' } } });
const DIST = resolve(a.dist ?? join(import.meta.dirname, '..', '..', '..', 'dist'));
const out = resolve(a.out);
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(join(process.env.NODE_PATH, 'x.js'))('playwright');
const base = `http://localhost:${a.port}/`;

// ── Rows with known answers ──────────────────────────────────────────────────
let seed = 42;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const of = (list) => list[Math.floor(random() * list.length)];
const now = new Date();
const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
const iso = (d) => d.toISOString().slice(0, 10);
const rows = Array.from({ length: 5000 }, (_, i) => ({
  order_id: `ORD-${10000 + i}`,
  customer: of(['Ana Silva', 'Ben Cole', 'Chen Wei', 'Dina Roy', 'Fatima Noor']),
  city: of(['Lisbon', 'Porto', 'Faro', 'Braga']),
  status: of(['Paid', 'Pending', 'Cancelled']),
  amount: Math.round(random() * 2_000_000) / 100,
  order_date: iso(new Date(today.getTime() - Math.floor(random() * 700) * 86_400_000)),
}));
const csv = [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).join(','))].join('\n');
const file = { name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };

const count = (f) => rows.filter(f).length;
const group = (key, value, list = rows) => {
  const m = new Map();
  for (const r of list) m.set(r[key], (m.get(r[key]) ?? 0) + value(r));
  return [...m].sort((x, y) => y[1] - x[1]);
};
const q = Math.floor(today.getUTCMonth() / 3);
const lastQuarter = [iso(new Date(Date.UTC(today.getUTCFullYear(), q * 3 - 3, 1))), iso(new Date(Date.UTC(today.getUTCFullYear(), q * 3, 0)))];
const money = (n) => Number(n.toFixed(2));

/** Each question with what the page must show: a number of rows, one number, or groups in order. */
const QUESTIONS = [
  ['How many orders per city?', { groups: group('city', () => 1) }],
  ['sales over 10k in Lisbon last quarter', { rows: count((r) => r.amount > 10000 && r.city === 'Lisbon' && r.order_date >= lastQuarter[0] && r.order_date <= lastQuarter[1]) }],
  ['total amount for paid orders in Porto', { one: money(rows.filter((r) => r.status === 'Paid' && r.city === 'Porto').reduce((n, r) => n + r.amount, 0)) }],
  ['top 3 customers by total amount', { groups: group('customer', (r) => r.amount).slice(0, 3).map(([k, v]) => [k, money(v)]) }],
  ['pending orders in lisbn or Faro', { rows: count((r) => r.status === 'Pending' && ['Lisbon', 'Faro'].includes(r.city)) }],
  ['what is the weather in Lisbon?', { refused: true }],
];

// ── The site ─────────────────────────────────────────────────────────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let swSuffix = '';
let withModels = true;
let server;
const serve = () =>
  new Promise((ready) => {
    server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url, base).pathname).replace(/\/$/, '/index.html');
      const full = join(DIST, path);
      if (!full.startsWith(DIST) || !existsSync(full) || (!withModels && path.startsWith('/models/'))) return void res.writeHead(404).end('Not found');
      const headers = { 'content-type': TYPES[extname(full)] ?? 'application/octet-stream' };
      if (path === '/sw.js') return void res.writeHead(200, headers).end(readFileSync(full, 'utf8').replace(/"version":"[0-9a-f]+/, `$&${swSuffix}`));
      res.writeHead(200, { ...headers, 'content-length': statSync(full).size });
      createReadStream(full).pipe(res);
    }).listen(Number(a.port), ready);
  });
const stop = () => new Promise((done) => { server.close(done); server.closeAllConnections(); });

const log = [];
const note = (ok, what, detail = '') => {
  log.push({ ok, what, detail });
  console.log(`${ok === true ? 'PASS' : ok === false ? 'FAIL' : 'info'}  ${what}${detail === '' ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  writeFileSync(join(out, 'e2e.json'), JSON.stringify(log, null, 1));
};
const requests = new Map();
const watch = (context) =>
  context.on('request', (r) => {
    if (/^(blob|data):/.test(r.url())) return;
    const key = `${r.method()} ${r.url()}${r.postData() ? ' WITH BODY' : ''}`;
    requests.set(key, (requests.get(key) ?? 0) + 1);
  });
const errors = [];
const warnings = [];
const listen = (page) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => (m.type() === 'error' && errors.push(m.text()), m.type() === 'warning' && warnings.push(m.text())));
};

const openFile = async (page) => {
  await page.locator('#picker').setInputFiles(file);
  await page.locator('#work').waitFor({ state: 'visible', timeout: 120_000 });
};
const number = (text) => Number(text.replace(/[^\d.-]/g, ''));

async function ask(page, text) {
  await page.locator('#question').fill(text);
  const start = Date.now();
  await page.locator('#ask').click();
  await page.locator('#thinking').waitFor({ state: 'hidden', timeout: 400_000 });
  await page.locator('#reply').waitFor({ state: 'visible' });
  return { seconds: (Date.now() - start) / 1000, reply: await page.locator('#reply').innerText() };
}
async function showAnswer(page) {
  await page.locator('#run').click();
  await page.locator('#answer').waitFor({ state: 'visible' });
  return {
    headline: number(await page.locator('#headline strong').innerText()),
    groups: (await page.locator('#table-wrap').isVisible()) ? await page.locator('#table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.title))) : [],
  };
}
async function check(page, [text, want], label) {
  const { seconds, reply } = await ask(page, text);
  if (want.refused) return note(/don’t think this file can answer/.test(reply), `${label}: "${text}" is turned down`, `${seconds.toFixed(1)} s`);
  if (!/understood/.test(reply)) return note(false, `${label}: "${text}"`, reply);
  const sentence = await page.locator('#sentence').innerText();
  const got = await showAnswer(page);
  let ok;
  let expected;
  if (want.groups) {
    expected = want.groups;
    ok = got.groups.length === expected.length && got.groups.every(([k, v], i) => k === expected[i][0] && Math.abs(Number(v) - expected[i][1]) < 0.01);
  } else {
    expected = want.rows ?? want.one;
    ok = Math.abs(got.headline - expected) < 0.01;
  }
  note(ok, `${label}: "${text}"`, { understood: sentence, shown: want.groups ? got.groups : got.headline, expected, seconds: Number(seconds.toFixed(1)) });
}

const steps = a.only.split(',');
await serve();
const context = await chromium.launchPersistentContext(join(out, 'profile'), { viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 2 });
watch(context);
const page = context.pages()[0] ?? (await context.newPage());
listen(page);
try {
  await page.goto(`${base}ask.html`);
  if (steps.includes('hosted')) {
    await openFile(page);
    await page.waitForFunction(() => document.querySelector('#models button') !== null);
    note(await page.locator('#ask').isDisabled(), 'before a model is here: Ask is off, and the size is on the download button', await page.locator('#models button').first().innerText());
    await page.screenshot({ path: join(out, 'no-model.png'), fullPage: true });
    const first = await showAnswer(page);
    note(first.headline === rows.length, 'the pickers work with no model', first.headline);
    const start = Date.now();
    await page.locator('#models button').first().click();
    await page.waitForFunction(() => /ready, on your/.test(document.querySelector('#model-text').textContent), null, { timeout: 400_000 });
    note('info', 'downloaded from this site, checked, saved and loaded', `${((Date.now() - start) / 1000).toFixed(1)} s (local server)`);
    for (const [i, question] of QUESTIONS.entries()) {
      await check(page, question, 'online');
      if (i === 1) await page.screenshot({ path: join(out, 'light.png'), fullPage: true });
    }
  }
  if (steps.includes('offline')) {
    // Both engines were used on this first visit. They are kept once the service worker is in charge.
    await page.waitForFunction(
      async () => {
        const kept = (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat();
        return kept.some((u) => /duckdb.*\.wasm$/.test(u)) && kept.some((u) => /wllama.*\.wasm$/.test(u));
      },
      null,
      { timeout: 60_000 },
    );
    await stop();
    await page.reload();
    await openFile(page);
    await check(page, QUESTIONS[2], 'server gone, page reloaded');
    await serve();
  }
  if (steps.includes('update')) {
    swSuffix = 'ff';
    await page.reload();
    await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      await r.update();
      const next = r.installing ?? r.waiting;
      if (next && next.state !== 'installed') await new Promise((ok) => next.addEventListener('statechange', () => next.state === 'installed' && ok()));
      const changed = new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok));
      r.waiting.postMessage('skip-waiting');
      await changed;
    });
    // The old copy is cleared just after the new worker takes over.
    await page.waitForFunction(async () => (await caches.keys()).length === 2, null, { timeout: 10_000 }).catch(() => {});
    const keys = await page.evaluate(() => caches.keys());
    note(keys.length === 2 && keys.some((k) => k.endsWith('ff')) && keys.includes('ask-your-data-model'), 'a new version of the site clears its old copy and keeps the model', keys);
    await page.reload();
    await openFile(page);
    await page.waitForFunction(() => /kept in this browser/.test(document.querySelector('#model-text').textContent), null, { timeout: 400_000 });
    note(true, 'the model is still there after the update', await page.locator('#model-text').innerText());
    await page.waitForFunction(() => !document.querySelector('#remove').hidden);
    await page.locator('#remove').click();
    await page.waitForFunction(() => /model is removed/.test(document.querySelector('#model-text').textContent));
    note(!(await page.evaluate(() => caches.keys())).includes('ask-your-data-model'), 'Remove deletes it');
  }
  if (steps.includes('own') && a.gguf) {
    withModels = false;
    for (const [name, options] of [['phone', { viewport: { width: 390, height: 844 }, colorScheme: 'light' }], ['dark', { viewport: { width: 1100, height: 1000 }, colorScheme: 'dark' }]]) {
      const own = await chromium.launchPersistentContext(join(out, `profile-${name}`), { ...options, deviceScaleFactor: 2 });
      watch(own);
      const p = own.pages()[0] ?? (await own.newPage());
      listen(p);
      await p.goto(`${base}ask.html`);
      await openFile(p);
      await p.waitForFunction(() => /doesn’t have one to download/.test(document.querySelector('#model-text').textContent));
      note(true, `${name}: a site without a model says so`, await p.locator('#model-text').innerText());
      await p.locator('#model-picker').setInputFiles(a.gguf);
      await p.waitForFunction(() => /ready, on your/.test(document.querySelector('#model-text').textContent), null, { timeout: 400_000 });
      note(true, `${name}: a model file from disk is taken`, await p.locator('#model-text').innerText());
      await check(p, QUESTIONS[name === 'phone' ? 1 : 3], name);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      note(wide <= 0, `${name}: nothing sticks out sideways`, `${wide} px`);
      await p.screenshot({ path: join(out, `${name}.png`), fullPage: true });
      await own.close();
    }
  }
} catch (error) {
  note(false, 'stopped early', error.message);
  await page.screenshot({ path: join(out, 'failed.png'), fullPage: true }).catch(() => {});
} finally {
  await context.close();
  await stop();
}
const all = [...requests.keys()];
const outside = all.filter((r) => !r.split(' ')[1].startsWith(base));
writeFileSync(join(out, 'requests.txt'), all.sort().join('\n'));
note(outside.length === 0, `${all.length} different requests, none to another server`, outside);
note(all.every((r) => r.startsWith('GET ') && !r.includes('WITH BODY')), 'every request is a plain GET with no body');
note('info', 'console errors (a 404 is the page asking whether this site has a model)', errors);
note('info', 'console warnings', warnings);
process.exit(log.some((l) => l.ok === false) ? 1 : 0);
