// Checks rows 5 to 9 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [checks, comma separated]
const browserType = require('playwright')[process.env.BROWSER || 'chromium'];
const { readFileSync } = require('node:fs');
const { unzipSync, strFromU8 } = require('fflate');
const [, , url, only = 'view,setup,groups,phone,report'] = process.argv;
// 294 bank rows and 300 ERP rows, shaped like the sample files: 105 agree, 19 with another amount
// (12 of them another date too), 160 with another date only, 8 and 15 on one side, one key twice.
const bank = ['date,description,reference,debit_amount'];
const erp = ['invoice_no,invoice_date,vendor,amount,currency'];
const both = (n, days, extra) => {
  const id = `INV-${10000 + n}`;
  bank.push(`2026-11-0${1 + days},PAYMENT ${id},${id},${(1000 + n + extra).toFixed(2)}`);
  erp.push(`${id},2026-11-01,Vendor ${n},${(1000 + n).toFixed(2)},ZAR`);
};
for (let n = 0; n < 284; n++) both(n, n < 12 || (n >= 19 && n < 179) ? 2 : 0, n < 19 ? (n % 2 ? -1 : 1) * (n + 1) * 100 : 0);
for (let n = 0; n < 8; n++) bank.push(`2026-11-05,FEE ${n},BNK-${n},50.00`);
for (let n = 0; n < 15; n++) erp.push(`INV-${20000 + n},2026-11-05,Late ${n},9000.00,ZAR`);
erp.push('INV-30000,2026-11-06,Twice,75.00,ZAR');
bank.push('2026-11-06,PAYMENT,INV-30000,75.00', '2026-11-06,PAYMENT,INV-30000,75.00');
const csv = (name, lines) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
const [BANK, ERP] = [csv('bank-statement-nov-2026.csv', bank), csv('erp-transactions-nov-2026.csv', erp)];
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function main() {
  const browser = await browserType.launch();
  const reconciled = async (width = 1280, height = 800) => {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })).newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    await page.goto(`${url}/match.html`);
    await page.setInputFiles('#picker-a', BANK);
    await page.setInputFiles('#picker-b', ERP);
    await page.waitForSelector('#work:not([hidden])');
    await page.click('.mx__goals label:has([value=reconcile])');
    await page.getByLabel('Key column 1 in A').selectOption('reference');
    await page.getByLabel('Key column 1 in B').selectOption('invoice_no');
    await page.click('#run');
    await page.waitForSelector('#preview td');
    return page;
  };
  const pills = (page) => page.locator('#groups button').allTextContents();
  const checks = {
    async view() {
      const page = await reconciled();
      for (const selector of ['#circles svg', '#gap', '#preview tbody tr']) {
        const box = await page.locator(selector).first().boundingBox();
        say(box && box.y >= 0 && box.y + box.height <= 800, `view: ${selector} is in view`, JSON.stringify(box));
      }
      say(await page.evaluate(() => document.activeElement.id === 'result'), 'view: focus is on the result', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
    },
    async setup() {
      const page = await reconciled();
      say(!(await page.locator('#keys').isVisible()), 'setup: folded after a match', 'the key is still shown');
      await page.click('#change-setup');
      const key = await page.getByLabel('Key column 1 in A').inputValue();
      say(key === 'reference' && (await page.locator('[value=reconcile]').isChecked()), 'setup: as it was', key);
      await page.getByLabel('Allowed difference').first().fill('5');
      say(!(await page.locator('#result').isVisible()), 'setup: a change clears the result', 'it is still shown');
    },
    async groups() {
      const page = await reconciled();
      const got = await pills(page);
      const want = ['different amount 19', 'different date 160', 'only in A 8', 'only in B 15', 'duplicate keys 2', 'agree 105'];
      say(JSON.stringify(got) === JSON.stringify(want), 'groups: names, counts and order', JSON.stringify(got));
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dl-csv')]);
      const lines = readFileSync(await d.path(), 'utf8').trim().split('\n');
      const differences = lines.slice(1).map((l) => Number(l.split(',').at(-1)));
      say(lines.length === 20, 'groups: the CSV has 19 rows', lines.length - 1);
      say(differences.every((d, i) => i === 0 || Math.abs(d) <= Math.abs(differences[i - 1])) && differences[0] === 1900, 'groups: largest difference first', differences.join(' '));
      await page.locator('#groups button').nth(1).click();
      await page.waitForFunction(() => /first 100 of 160/.test(document.querySelector('#preview-note').textContent)).then(() => say(true, 'groups: the dates list has 160 rows'), () => say(false, 'groups: the dates list has 160 rows', 'it does not'));
    },
    async phone() {
      const page = await reconciled(390, 844);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      say(wide <= 390, 'phone: does not scroll sideways', wide);
    },
    async report() {
      const page = await reconciled();
      const names = (await pills(page)).map((t) => t.replace(/ \d+$/, '').replace(/^./, (c) => c.toUpperCase()));
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#dl-xlsx')]);
      const book = strFromU8(unzipSync(new Uint8Array(readFileSync(await d.path())))['xl/workbook.xml']);
      const sheets = [...book.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
      say(JSON.stringify(sheets) === JSON.stringify(['Summary', ...names]), 'report: a sheet for each group', sheets.join(', '));
    },
  };
  // Two at a time: each loads its own copy of the engine.
  const queue = only.split(',');
  const worker = async () => { for (let name; (name = queue.shift()); ) await checks[name]().catch((e) => say(false, name, e.message.split('\n')[0])); };
  await Promise.all([worker(), worker()]);
  await browser.close();
  process.exit(bad ? 1 : 0);
}
main();
