// Browser check for change 0026: files open offline after an early first use and after a new version.
// node changes/0026-keep-engine-offline/check.cjs [dist]   (needs Playwright, and a build in dist/)
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const dist = path.resolve(process.argv[2] ?? 'dist');
const T = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json' };
let failed = false, slow = false, v2 = false;
const server = http.createServer(async (q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  if (slow && p.endsWith('/78-H.bcmap')) await new Promise(d => setTimeout(d, 6000));
  let b = fs.readFileSync(f);
  if (v2 && p === '/sw.js') b = Buffer.from(b.toString().replace(/"version":"(\w+)"/, '"version":"$1-2"'));
  r.writeHead(200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream', 'cache-control': p === '/sw.js' ? 'no-cache' : 'max-age=600' }); r.end(b);
});
const csv = path.resolve('docs/help/samples/orders.csv');
const json = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'blobsmash-0026-')), 'a.json'); fs.writeFileSync(json, '[{"a":1},{"a":2}]');
(async () => {
  let port; await new Promise(d => server.listen(0, () => { port = server.address().port; d(); }));
  const url = `http://localhost:${port}/filter.html`;
  const b = await chromium.launch();
  const wasm = p => p.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/\.wasm$/.test(r.url) && /duckdb/.test(r.url)) o.push(k.slice(-4) + ' ' + r.url.split('/').pop()); return o; });
  const open = async (p, f) => { await p.locator('input[type=file]').first().setInputFiles(f); try { await p.locator('#rules, .rule').first().waitFor({ state: 'visible', timeout: 12000 }); return 'opens'; } catch { return 'FAILS: ' + (await p.locator('#status').innerText()).slice(0, 120); } };
  const ready = p => p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 40000 });
  const offline = async (c, p, name) => { await p.waitForTimeout(1500); console.log(name, 'kept:', await wasm(p)); await c.setOffline(true); for (const f of [csv, json]) { await p.goto(url); const r = await open(p, f); failed ||= r !== 'opens'; console.log(name, 'offline', path.extname(f), r); } await c.close(); };
  let c, p;
  slow = true; c = await b.newContext(); p = await c.newPage(); await p.goto(url);
  console.log('early: online', await open(p, csv)); await p.locator('input[type=file]').first().setInputFiles(json); await p.waitForTimeout(1500);
  console.log('early: controlled yet?', await p.evaluate(() => !!navigator.serviceWorker.controller)); await ready(p); await offline(c, p, 'early:');
  slow = false; c = await b.newContext(); p = await c.newPage(); await p.goto(url); await ready(p);
  await open(p, csv); await p.reload(); await open(p, json); console.log('update: before', await wasm(p));
  v2 = true; console.log('update:', await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); for (let i = 0; i < 100 && !r.waiting; i++) await new Promise(d => setTimeout(d, 200)); if (!r.waiting) return 'no new worker'; const changed = new Promise(d => navigator.serviceWorker.addEventListener('controllerchange', d)); r.waiting.postMessage('skip-waiting'); await changed; return 'new version in charge'; })); await p.reload(); await offline(c, p, 'update:');
  await b.close(); server.close(); console.log(failed ? 'FAILED' : 'All good'); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
