// node drop_and_size.cjs <base url> <out folder made by make_folder.py>
// A real folder drop (files handed to the page by the browser itself, so the entries API is used),
// then one 150,000-row CSV, timed from choosing it to seeing the findings.
const { chromium } = require('playwright');
const { join } = require('node:path');

const [base, out] = process.argv.slice(2);
let failed = 0;
const check = (what, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}  ${detail}`);
};
const settle = async (page) => {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !document.querySelector('main.dx').classList.contains('is-busy') && !document.getElementById('found').hidden, null, { timeout: 240000 });
};
const cards = (page) => page.locator('.dx__file').evaluateAll((els) => els.map((e) => `${e.dataset.file} | ${e.querySelector('.fx__meta').textContent}`));

(async () => {
  const browser = await chromium.launch();
  console.log('Chromium', browser.version(), '·', new Date().toISOString());
  const page = await browser.newPage();
  await page.goto(`${base}/detective.html`);
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: [join(out, 'June handover')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 400, data });
  await settle(page);
  const dropped = await cards(page);
  check('a dropped folder is walked to the bottom', dropped.length === 7 && dropped.some((c) => c.startsWith('old stuff/deeper/products.parquet')), dropped.map((c) => c.split(' | ')[0]).join(', '));
  check('and the other files are listed', (await page.locator('#others li').count()) === 7);

  const big = await browser.newPage();
  await big.goto(`${base}/detective.html`);
  const status = ['Shipped', 'Pending', 'shipped', 'Returned '];
  let text = 'order_id,customer_id,order_date,status,total,notes,email,city\n';
  const two = (n) => String(n).padStart(2, '0');
  for (let i = 1; i <= 150000; i++) {
    const [d, m] = [(i % 28) + 1, (i % 12) + 1];
    text += `${i},C${i % 20000},${i % 3 ? `2025-${two(m)}-${two(d)}` : `${d}/${m}/2025`},${status[i % 4]},"R ${i % 9000},${two(i % 90)}",some note ${i % 77},p${i}@x.com,City ${i % 40}\n`;
  }
  const buffer = Buffer.from(text);
  const started = Date.now();
  await big.locator('#file-picker').setInputFiles({ name: 'orders.csv', mimeType: 'text/csv', buffer });
  await settle(big);
  console.log(`      ${(buffer.length / 1e6).toFixed(1)} MB, 150,000 rows, 8 columns: ${((Date.now() - started) / 1000).toFixed(1)} s, query engine start included`);
  const [card] = await cards(big);
  const steps = await big.locator('.dx__steps li label').allTextContents();
  check('all rows read', /150,000 rows/.test(card), card);
  check('counts are of every row, not a sample', steps.some((s) => /Order|order_date/.test(s) && /50,000 cells/.test(s)) && steps.some((s) => /total/.test(s) && /150,000 cells/.test(s)), steps.join(' | '));
  console.log(failed ? `FAILED ${failed}` : 'ALL CHECKS PASS');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
