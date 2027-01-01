// Checks D7 of spec.md in a browser, on the built site: nobody downloads the tool until they open it.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173
const { chromium } = require('playwright');
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const [, , url] = process.argv;
const SW = join(__dirname, '..', '..', 'dist', 'sw.js');
const ROWS = ['size,colour,price', ...Array.from({ length: 200 }, (_, i) => `${i % 20},${i % 2 ? 'red' : 'blue'},${(i % 20) * 5 + (i % 2) * 30 + (i % 3)}`)].join('\n');
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const asked = [];
  context.on('request', (r) => asked.push(r.url()));
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const kept = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
  const until = async (test) => { for (let i = 0; i < 80 && !(await test()); i++) await page.waitForTimeout(100); return test(); };
  const heading = async (path) => { await page.goto(`${url}/${path}`); return (await page.textContent('h1')).trim(); };
  const ready = () => page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener('controllerchange', () => r())))));

  await page.goto(`${url}/`);
  await ready();
  const list = JSON.parse(/^const PRECACHE = (.*);$/m.exec(readFileSync(SW, 'utf8'))[1]).optional['./learn.html'].map((f) => f.slice(2));
  say(list.length >= 4, 'the optional list has the page, its script, style and worker', list);
  const hasAny = (urls) => list.filter((f) => urls.some((u) => u.endsWith(f)));
  say(!hasAny(asked).length && !hasAny(await kept()).length, 'home: nothing of the tool is downloaded', hasAny(asked));

  await context.setOffline(true);
  say((await heading('learn.html')) !== 'Predict a column.', 'offline before first use: the home page shows instead');
  await context.setOffline(false);

  say((await heading('learn.html')) === 'Predict a column.', 'online: the tool opens');
  say(await until(async () => hasAny(await kept()).length === list.length), 'opening it keeps all its files', hasAny(await kept()));
  const train = async (what) => {
    await page.setInputFiles('#picker', { name: 'shop.csv', mimeType: 'text/csv', buffer: Buffer.from(ROWS) });
    await page.selectOption('#target', 'price');
    await page.click('#train:not([disabled])');
    await page.waitForSelector('#result:not([hidden])');
    say(/Off by/.test(await page.textContent('#headline')), what);
  };
  await train('online: it trains');
  await context.setOffline(true);
  say((await heading('learn.html')) === 'Predict a column.', 'offline after first use: the tool opens');
  await train('offline after first use: it trains');
  await context.setOffline(false);

  // A new version of the site.
  const before = readFileSync(SW, 'utf8');
  try {
    writeFileSync(SW, before.replace(/"version":"\w+"/, '"version":"next"'));
    await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      await r.update();
      await new Promise((done) => { const wait = () => (r.waiting ? done() : setTimeout(wait, 50)); wait(); });
      r.waiting.postMessage('skip-waiting');
    });
    say(await until(async () => { const k = await page.evaluate(() => caches.keys()); return k.length === 1 && k[0].endsWith('next'); }), 'an update replaces the old copy');
    say(hasAny(await kept()).length === list.length, 'and keeps the tool for someone who uses it', hasAny(await kept()));
  } finally {
    writeFileSync(SW, before);
  }
  say(asked.every((u) => u.startsWith(url) || u.startsWith('blob:') || u.startsWith('data:')), 'no request left the site', asked.find((u) => !u.startsWith(url)));
  await browser.close();
}
main().catch((e) => say(false, 'stopped', e.message)).finally(() => { console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0); });
