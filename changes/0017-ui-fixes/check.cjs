// Checks rows 4 to 10 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [checks, comma separated]
const browserType = require('playwright')[process.env.BROWSER || 'chromium'];
const { join } = require('node:path');
const [, , url, only = 'engine,width,phone,margins,saveas,home,readtime'] = process.argv;
const PICTURE = join(__dirname, '../../tests/acceptance/0002-files-into-one-pdf/fixtures/small.png');
const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const BANK = csv('bank-statement-nov-2026.csv', 'date,description,reference,debit_amount\n2026-11-02,PAYMENT DURBAN STEEL INV-10052,INV-10052,13040.45\n2026-11-03,PAYMENT KAROO FOODS INV-10053,INV-10053,200.00\n2026-11-04,PAYMENT CAPE OFFICE CO INV-10054,INV-10054,300.00\n');
const ERP = csv('erp-transactions-nov-2026.csv', 'invoice_no,invoice_date,vendor,amount,currency\nINV-10052,2026-11-02,Durban Steel,12040.45,ZAR\nINV-10053,2026-11-01,Karoo Foods,200.00,ZAR\nINV-10054,2026-11-04,Cape Office Co,300.00,ZAR\n');
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };
const box = (page, selector) => page.locator(selector).first().boundingBox();

async function main() {
  const browser = await browserType.launch();
  const open = async (path, width = 1280, height = 800) => {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })).newPage();
    page.setDefaultTimeout(12000);
    await page.goto(`${url}/${path}`);
    return page;
  };
  const filter = async (...size) => {
    const page = await open('filter.html', ...size);
    await page.setInputFiles('#picker', BANK);
    await page.waitForSelector('#preview td');
    return page;
  };
  const checks = {
    async engine() {
      for (const [path, picker, done] of [['filter.html', '#picker', '#preview td'], ['match.html', '#picker-a', '#slot-a [data-filled]']]) {
        const page = await open(path);
        await page.route('**/*.wasm', (route) => route.abort());
        await page.setInputFiles(picker, BANK);
        const again = page.getByRole('button', { name: 'Try again' });
        const shown = await again.waitFor({ timeout: 6000 }).then(() => true, () => false);
        say(shown, `engine: ${path} offers Try again`, `the page says "${await page.locator('#status').textContent()}"`);
        if (!shown) continue;
        await page.unroute('**/*.wasm');
        await again.click();
        say(await page.waitForSelector(done).then(() => true, () => false), `engine: ${path} opens the file on Try again`, 'it did not open');
      }
    },
    async width() {
      const page = await open('match.html');
      await page.setInputFiles('#picker-a', BANK);
      await page.setInputFiles('#picker-b', ERP);
      await page.waitForSelector('#work:not([hidden])');
      await page.click('.mx__goals label:has([value=reconcile])');
      await page.getByLabel('Key column 1 in A').selectOption('reference');
      await page.getByLabel('Key column 1 in B').selectOption('invoice_no');
      await page.click('#run');
      await page.waitForSelector('#preview td');
      const got = await page.evaluate(() => {
        const wrap = document.querySelector('.fx__table-wrap');
        return { room: wrap.clientWidth, table: wrap.scrollWidth, last: [...document.querySelectorAll('#preview th')].at(-1).textContent };
      });
      say(got.table <= got.room, 'width: every reconcile column fits', JSON.stringify(got));
      say(got.last === 'A − B', 'width: the last column is A − B', got.last);
    },
    async phone() {
      const page = await open('combine.html', 390, 844);
      const { readFileSync } = require('node:fs');
      await page.setInputFiles('#picker', [1, 2, 3].map((n) => ({ name: `scan-${n}.png`, mimeType: 'image/png', buffer: readFileSync(PICTURE) })));
      await page.waitForFunction(() => document.querySelectorAll('#files > li').length === 3);
      await page.waitForTimeout(500);
      const [first, bar] = [await box(page, '#files > li'), await box(page, '#actions')];
      say(first.y + first.height <= bar.y, 'phone: the first file is above the save bar', `file ends at ${Math.round(first.y + first.height)}, bar starts at ${Math.round(bar.y)}`);
    },
    async margins() {
      for (const path of ['filter.html', 'match.html', 'combine.html']) {
        const page = await open(path, 390, 844);
        const [logo, title] = [await box(page, '.brand'), await box(page, 'h1')];
        say(Math.abs(logo.x - title.x) < 1, `margins: ${path} lines up with the logo`, `logo ${logo.x}, headline ${title.x}`);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth);
        say(wide <= 390, `margins: ${path} does not scroll sideways`, wide);
      }
    },
    async saveas() {
      const page = await filter();
      const border = await page.locator('#filename').evaluate((el) => getComputedStyle(el).borderTopWidth);
      say(border === '0px', 'saveas: one border', border);
    },
    async home() {
      const page = await open('');
      const [title, text] = [await box(page, '.intro h1'), await box(page, '.intro p')];
      const gap = Math.round(text.y - title.y - title.height);
      say(gap <= 24, 'home: the text follows the headline', `${gap} px`);
    },
    async readtime() {
      const page = await filter();
      const meta = await page.locator('#file-meta').textContent();
      say(!/read in/.test(meta), 'readtime: not shown', meta);
    },
  };
  await Promise.all(only.split(',').map((name) => checks[name]().catch((e) => say(false, name, e.message.split('\n')[0]))));
  await browser.close();
  process.exit(bad ? 1 : 0);
}
main();
