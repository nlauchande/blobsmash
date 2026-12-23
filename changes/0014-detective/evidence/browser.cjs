// Drives the built site: node browser.cjs <base url> <out folder made by make_folder.py> [stop-server pid]
// Drops the folder's files through the folder picker, uses the page as a person would, saves the
// downloads for check_downloads.py, logs every request, then goes offline and does it again.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync, readdirSync, readFileSync, statSync } = require('node:fs');
const { join, relative } = require('node:path');

const [base, out] = process.argv.slice(2);
const folder = join(out, 'June handover');
const shots = join(out, 'shots');
mkdirSync(join(out, 'downloads'), { recursive: true });
mkdirSync(shots, { recursive: true });
let failed = 0;
const check = (what, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${detail ? `  ${detail}` : ''}`);
};
const idle = (page) => page.waitForFunction(() => !document.querySelector('main.dx').classList.contains('is-busy') && !document.getElementById('found').hidden, null, { timeout: 240000 });
const settle = async (page) => {
  await page.waitForTimeout(250);
  await idle(page);
  await page.waitForTimeout(150);
};
async function saveDownload(page, click, as) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  await d.saveAs(join(out, 'downloads', as));
  return d.suggestedFilename();
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

(async () => {
  const browser = await chromium.launch();
  console.log('Chromium', browser.version(), '·', new Date().toISOString());
  const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 1200, height: 900 }, colorScheme: 'light', acceptDownloads: true });
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  context.on('request', (r) => requests.push({ method: r.method(), url: r.url(), body: r.postData()?.length ?? 0 }));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(`${base}/detective.html`);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.screenshot({ path: join(shots, 'start-light.png') });

  // A real folder drop: the entries API can't be scripted with files from disk, so drop is checked
  // with a synthetic DataTransfer of two files, and the folder goes through the folder picker.
  const started = Date.now();
  await page.locator('#folder-picker').setInputFiles(folder);
  await settle(page);
  const took = ((Date.now() - started) / 1000).toFixed(1);
  const cards = await page.locator('.dx__file').evaluateAll((els) => els.map((e) => ({ path: e.dataset.file, meta: e.querySelector('.fx__meta').textContent })));
  console.log(`folder read in ${took} s`);
  for (const c of cards) console.log('  ', c.path, '|', c.meta);
  check('seven tables read: CSV, two sheets, JSON, two Parquet, UTF-16 CSV', cards.length === 7, String(cards.length));
  const others = await page.locator('#others li').allTextContents();
  for (const o of others) console.log('   left alone:', o);
  check('seven files left alone, each with a reason; .DS_Store ignored', others.length === 7 && !others.some((o) => o.includes('DS_Store')), String(others.length));
  const meta = (part) => cards.find((c) => c.path.includes(part))?.meta ?? '';
  check('subjects', /Looks like customers/.test(meta('customers')) && /orders/.test(meta('Orders')) && /payments/.test(meta('payments')) && /products/.test(meta('products')));

  const joins = () => page.locator('.dx__join').evaluateAll((els) => els.map((e) => e.querySelector('h3').textContent));
  const found = await joins();
  for (const j of found) console.log('   join:', j);
  check('no join on payment_id, a tempting 1..n', !found.some((j) => /payment_id/.test(j)));
  check('the two Parquet files join on sku, though one is read right after the other and after a damaged one', found.some((j) => /products · sku/.test(j) && /stock · sku/.test(j)));
  check('one question asked, about the meetings', (await page.locator('.dx__badge--ask').count()) === 1 && (await page.locator('.dx__question legend').textContent()).includes('held on'));

  // A switch undoes a step, and switching back redoes it.
  const customers = page.locator('.dx__file[data-file="customers list.csv"]');
  if (!(await customers.evaluate((e) => e.open))) await customers.locator('summary').click();
  await page.waitForTimeout(400);
  const cell = () => customers.locator('.fx__table tbody tr').nth(1).locator('td').nth(4).textContent();
  const cleaned = await cell();
  await customers.locator('[data-step^="date-"] input').click();
  await settle(page);
  await page.waitForTimeout(400);
  const undone = await cell();
  const focus = await page.evaluate(() => document.activeElement?.closest('[data-step]')?.dataset.step ?? '');
  await customers.locator('[data-step^="date-"] input').click();
  await settle(page);
  await page.waitForTimeout(400);
  check('date switch: cleaned → original → cleaned again', /^\d{4}-/.test(cleaned) && /\//.test(undone) && (await cell()) === cleaned, `${cleaned} → ${undone} → ${await cell()}`);
  check('keyboard focus stays on the switch', focus.startsWith('date-'), focus);

  // Accept two joins, reject the rest.
  for (const [i, title] of (await joins()).entries()) {
    const yes = /customers list/.test(title) || (/Orders/.test(title) && /payments/.test(title));
    await page.locator('.dx__join').nth(i).locator(`[data-answer="${yes ? 'yes' : 'no'}"]`).click();
    await settle(page);
  }
  console.log('  ', await page.locator('#joined-note').textContent());
  await page.screenshot({ path: join(shots, 'found-light.png'), fullPage: true });
  await saveDownload(page, () => page.locator('#dl-all').click(), 'detective.zip');
  const names = [await saveDownload(page, () => page.locator('#dl-report').click(), 'report.html'), await saveDownload(page, () => page.locator('#dl-joined').click(), 'joined.csv'), await saveDownload(page, () => customers.locator('button', { hasText: 'cleaned CSV' }).click(), 'customers.csv')];
  check('single downloads', names.join(', ') === 'detective-report.html, joined.csv, customers list-cleaned.csv', names.join(', '));

  // Dark and phone, same page.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: join(shots, 'found-dark.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(200);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  check('no sideways scroll at 375 px', wide <= 375, `${wide} px`);
  await page.screenshot({ path: join(shots, 'found-phone-dark.png'), fullPage: true });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: join(shots, 'found-phone-light.png'), fullPage: true });

  // Requests: same origin, GET, no bodies, and no file content or name in an address.
  const away = requests.filter((r) => !r.url.startsWith(base) && !r.url.startsWith('blob:') && !r.url.startsWith('data:'));
  check('every request stays on this origin', away.length === 0, `${requests.length} requests, ${away.map((r) => r.url).join(' ') || 'none elsewhere'}`);
  check('no request carries a body or is anything but GET', requests.every((r) => r.method === 'GET' && r.body === 0));
  const local = walk(folder).map((p) => relative(folder, p).split('/').at(-1));
  check('no file name appears in any address', !requests.some((r) => local.some((n) => decodeURIComponent(r.url).includes(n))));
  writeFileSync(join(out, 'requests.json'), JSON.stringify(requests, null, 1));
  // Files the page couldn't read are logged on purpose; anything else is a fault.
  const faults = errors.filter((e) => !/broken\.xlsx|damaged\.parquet|bad\.json|empty\.csv|readme\.txt/.test(e));
  check('no errors on the page besides the unreadable files it reported', faults.length === 0, faults.join(' | ').slice(0, 400));

  // Offline, in a fresh tab, after that first use. Two files arrive by a scripted drop.
  await context.setOffline(true);
  const off = await context.newPage();
  await off.goto(`${base}/detective.html`);
  const files = ['customers list.csv', 'payments.json', 'old stuff/deeper/products.parquet'].map((p) => ({ name: p.split('/').at(-1), data: [...readFileSync(join(folder, p))] }));
  await off.evaluate((list) => {
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File([new Uint8Array(f.data)], f.name));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, files);
  await settle(off);
  const offCards = await off.locator('.dx__file .fx__meta').allTextContents();
  check('offline, by drop: CSV, JSON and Parquet all work', offCards.length === 3, offCards.join(' | '));

  console.log(failed ? `FAILED ${failed}` : 'ALL CHECKS PASS');
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
