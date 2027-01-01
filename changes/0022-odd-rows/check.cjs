// Checks rows 8 to 12 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [columns|downloads|offline|looks|large]
// "large" runs only when named: it makes files of 50 columns and of 1,000,000 rows (add 50-columns or million for one of them). SHOTS=<folder> also saves pictures.
const { chromium } = require('playwright');
const { readFileSync, writeFileSync, mkdtempSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const [, , url, only, part] = process.argv;
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };
let state = 7;
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const WHAT = ['Rent', 'Fuel', 'Food', 'Legal', '<b>Travel</b>'];

/** Payments where each supplier has a usual amount and category. Row 500 is ten times too big; row 900 is filed wrongly. */
function payments(rows, extra = 0) {
  const lines = [['payment_id', 'supplier', 'category', 'amount', 'paid', 'note', 'odd: why', ...Array.from({ length: extra }, (_, i) => `m${i}`)].join(',')];
  for (let i = 1; i <= rows; i++) {
    const s = Math.floor(random() * 30);
    let amount = Math.round(1000 * (s + 2) * (0.9 + random() * 0.2)) / 100;
    const what = WHAT[(s + (i === 900 ? 1 : 0)) % 5];
    const more = Array.from({ length: extra }, (_, k) => (amount * (k + 1) * (0.8 + random() * 0.4)).toFixed(2));
    if (i === 500) amount = Math.round(amount * 1000) / 100;
    lines.push([100000 + i * 7 + (i % 3), `Supplier ${s}`, what, amount, `2026-${String(1 + (i % 12)).padStart(2, '0')}-11`, `"paid for job ${i} by hand, as agreed"`, 'x', ...more].join(','));
  }
  return lines.join('\n');
}

async function main() {
  const browser = await chromium.launch();
  const asked = [];
  const context = async (options = {}) => {
    const c = await browser.newContext({ locale: 'en-GB', viewport: { width: 1100, height: 900 }, ...options });
    c.setDefaultTimeout(40000);
    c.on('request', (r) => asked.push(r.url()));
    return c;
  };
  const go = async (c) => {
    const page = await c.newPage();
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    await page.goto(`${url}/odd.html`);
    return page;
  };
  const done = (page, timeout) => page.waitForSelector('#result:not([hidden])', { timeout });
  const text = (page, selector) => page.textContent(selector);
  const got = async (page, selector) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
    return { name: d.suggestedFilename(), lines: readFileSync(await d.path(), 'utf8').trim().split('\n') };
  };
  const DATA = payments(3000);
  const wanted = (name) => !only || only === name;

  if (wanted('columns') || wanted('downloads')) {
    const page = await go(await context());
    await page.setInputFiles('#picker', file('payments.csv', DATA));
    await done(page);
    const top = await page.$$eval('#preview tbody tr', (all) => all.map((r) => ({ why: r.cells[1].textContent, id: Number(r.cells[2].textContent), cell: r.querySelector('.ox__cell')?.textContent })));
    say(top.length === 100, 'the table lists 100 rows', top.length);
    const big = top.findIndex((t) => t.id === 100000 + 500 * 7 + (500 % 3));
    say(big >= 0 && big < 3 && /^“amount” is [\d,.]+\. Rows like this are usually around/.test(top[big].why), 'the amount ten times too big is at the top, with its reason', JSON.stringify(top.slice(0, 3)));
    const wrong = top.findIndex((t) => t.id === 100000 + 900 * 7);
    say(wrong >= 0 && wrong < 5 && /^“category” is “.*Rows like this usually say/.test(top[wrong].why), 'so is the wrong category', JSON.stringify(top.slice(0, 5)));
    say(/^\d+ of 3,000 rows stands? out$/.test(await text(page, '#headline')), 'the headline', await text(page, '#headline'));
    say(!(await page.locator('#preview b').count()), 'text from the file is shown as text');

    if (wanted('columns')) {
      await page.click('#columns summary');
      const out = await text(page, '#left-out-list');
      say(/payment_id looks like an ID/.test(out) && /note is free text|note is different in almost every row/.test(out) && /odd: why has the same value/.test(out), 'columns: IDs, free text and constants are left out, with the reason', out);
      await page.check('#left-out-list li:has-text("payment_id") input');
      say(await page.isVisible('#find') && !(await page.isVisible('#result')), 'columns: putting one back offers to check again');
      await page.click('#find');
      await done(page);
      say(/payment_id/.test(await text(page, '#how')), 'columns: and it then counts', await text(page, '#how'));
      await page.uncheck('#left-out-list li:has-text("payment_id") input');
      await page.click('#find');
      await done(page);
      await page.locator('#preview .ox__why button', { hasText: 'amount' }).first().click();
      await page.waitForSelector('#result', { state: 'hidden' });
      await done(page);
      say(!/“amount”/.test(await text(page, '#preview')) && !(await page.isChecked('#inputs label:has-text("amount") input')), 'columns: clicking a name leaves it out and checks again');
      await page.check('#inputs label:has-text("amount") input');
      await page.click('#find');
      await page.click('#cancel');
      say(await page.isVisible('#find') && !(await page.isVisible('#busy')), 'cancel stops the search');
      for (const [name, body, want] of [['few.csv', 'a,b\n1,x\n2,y', /at least 100 rows/], ['one.csv', `a\n${Array.from({ length: 200 }, (_, i) => (i * 7) % 90).join('\n')}`, /two columns/]]) {
        await page.setInputFiles('#picker', file(name, body));
        await page.waitForFunction((w) => new RegExp(w).test(document.querySelector('#status').textContent), want.source);
        say(!(await page.isVisible('#result')), `${name}: a message says why nothing was checked`);
      }
      await page.setInputFiles('#picker', file('payments.csv', DATA));
      await done(page);
    }
    if (wanted('downloads')) {
      const original = DATA.split('\n');
      const some = await got(page, '#dl-csv');
      say(some.name === 'payments-odd.csv' && some.lines.length === 101, 'downloads: the odd rows, 100 of them', `${some.name} ${some.lines.length}`);
      say(some.lines[0] === `${original[0]},odd: rank,odd: why (2)`, 'downloads: the added names don’t clash', some.lines[0]);
      say(some.lines.slice(1).every((l, i) => new RegExp(`,${i + 1},"?“`).test(l)), 'downloads: oddest first, each with its reason', some.lines[1]);
      await page.check('#which-all');
      const all = await got(page, '#dl-csv');
      const ids = (lines) => lines.slice(1).map((l) => l.split(',')[0]).join();
      say(ids(all.lines) === ids(original), 'downloads: the whole file, in its own order', all.lines.length);
      const at = all.lines[500].match(/,(\d+),"?“amount”/);
      say(at && Number(at[1]) <= 3, 'downloads: the mark is on the right row', all.lines[500]);
      const ranks = new Set(all.lines.slice(1).map((l) => l.match(/,x,(\d+),/)?.[1]));
      say(ranks.size === 3000 && !ranks.has(undefined), 'downloads: every row has its place', ranks.size);
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dl-xlsx')]);
      say(d.suggestedFilename() === 'payments-odd.xlsx' && readFileSync(await d.path()).subarray(0, 2).toString() === 'PK', 'downloads: Excel');
    }
  }

  if (wanted('offline')) {
    const c = await context();
    const home = await c.newPage();
    await home.goto(`${url}/`);
    await home.waitForFunction(() => navigator.serviceWorker.controller);
    const kept = () => home.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat());
    say(!(await kept()).some((u) => /odd|learn/.test(u)), 'offline: a first visit downloads nothing of it');
    const page = await go(c);
    await page.setInputFiles('#picker', file('payments.csv', DATA));
    await done(page);
    const before = await text(page, '#preview');
    await page.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (k) => !!(await (await caches.open(k)).match(new URL('./odd.html', location.href)))))).some(Boolean));
    await c.setOffline(true);
    await page.reload();
    await page.setInputFiles('#picker', file('payments.csv', DATA));
    await done(page);
    say((await text(page, '#preview')) === before, 'offline: after one use it works, and gives the same list');
    await c.setOffline(false);
    // Dropped on the home page, a file opens here too.
    await home.reload();
    await home.evaluate((t) => {
      const data = new DataTransfer();
      data.items.add(new File([t], 'payments.csv'));
      document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
    }, DATA);
    await home.click('.tasks a[href*="odd.html"]');
    await done(home);
    say((await text(home, '#file-name')) === 'payments.csv', 'a file dropped on the home page opens here');
  }

  if (wanted('looks')) {
    for (const [what, options] of [['light', {}], ['dark', { colorScheme: 'dark' }], ['phone', { viewport: { width: 390, height: 844 } }]]) {
      const c = await context(options);
      const page = await go(c);
      const check = async (where) => {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        say(over <= 0, `looks: ${what}, ${where} does not scroll sideways`, over);
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${where}-${what}.png`), fullPage: true });
      };
      await check('first');
      await page.setInputFiles('#picker', file('payments.csv', DATA));
      await done(page);
      await page.click('#columns summary');
      await check('result');
      await page.goto(`${url}/`);
      await check('home');
    }
  }

  if (only === 'large') {
    const folder = mkdtempSync(join(tmpdir(), 'odd-'));
    for (const [name, rows, extra] of [['50-columns', 20000, 43], ['million', 1000000, 0]].filter(([name]) => !part || part === name)) {
      const path = join(folder, `${name}.csv`);
      writeFileSync(path, payments(rows, extra));
      const page = await go(await context());
      const started = Date.now();
      await page.setInputFiles('#picker', path);
      await done(page, 400000);
      const secs = ((Date.now() - started) / 1000).toFixed(0);
      say((await text(page, '#dl-all')) === `All ${rows.toLocaleString('en-GB')} rows`, `large: ${name}, every row scored, ${secs} s from opening to result`);
      const first = await page.$$eval('#preview tbody tr', (all) => all.slice(0, 10).map((r) => Number(r.cells[2].textContent)));
      say(first.includes(100000 + 500 * 7 + 2), `large: ${name}, the planted amount is in the first ten`, first);
      await page.close();
    }
  }
  say(asked.every((u) => /^(blob:|data:)/.test(u) || u.startsWith(url)), 'no request left the site', asked.find((u) => !u.startsWith(url)));
  await browser.close();
}
main().catch((e) => say(false, 'stopped', e.message)).finally(() => { console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0); });
