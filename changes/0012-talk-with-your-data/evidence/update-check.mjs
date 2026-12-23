// Does a new version of the site clear the old copy? node update-check.mjs <dist>. Compares filter.html (unchanged) with ask.html.
import { createServer } from 'node:http'; import { readFileSync, existsSync, statSync } from 'node:fs'; import { join, extname } from 'node:path'; import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.NODE_PATH + '/x.js')('playwright'); const D = process.argv[2];
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
let suffix = ''; const s = createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'); const f = join(D, p); if (!existsSync(f) || !statSync(f).isFile()) return void r.writeHead(404).end(); let b = readFileSync(f); if (p === '/sw.js') b = b.toString().replace(/"version":"[0-9a-f]+/, `$&${suffix}`); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }).end(b); }).listen(5212);
const b = await chromium.launch();
for (const name of ['filter.html', 'ask.html']) for (const wait of [0, 3000]) {
  suffix = ''; const c = await b.newContext(); const p = await c.newPage(); await p.goto('http://localhost:5212/' + name);
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller); suffix = 'ff'; await p.reload(); await p.waitForTimeout(wait);
  const log = await p.evaluate(async () => { const out = []; const r = await navigator.serviceWorker.getRegistration(); await r.update(); const st = () => `i:${r.installing?.state} w:${r.waiting?.state} a:${r.active?.state}`; out.push(st()); const n = r.installing ?? r.waiting; if (n && n.state !== 'installed') await new Promise((k) => n.addEventListener('statechange', () => n.state === 'installed' && k())); out.push(st()); const t = performance.now(); navigator.serviceWorker.addEventListener('controllerchange', () => out.push('change ' + Math.round(performance.now() - t))); r.waiting?.postMessage('skip-waiting'); for (const w of [50, 500, 2000, 4000]) { await new Promise((k) => setTimeout(k, w)); out.push(`${Math.round(performance.now() - t)} ${st()} ${(await caches.keys()).join(',')}`); } return out; });
  console.log(name, 'wait', wait, '\n  ' + log.join('\n  ')); await c.close();
}
await b.close(); s.close(); s.closeAllConnections();
