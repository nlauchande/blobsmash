import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, expect } from '../lib/check.mjs';
import { choose, combine, download, filter, match, offlineReady } from '../lib/app.mjs';
import { ORDERS, customerOf } from '../lib/data.mjs';
import { readCsv, readPdf } from '../lib/read.mjs';

// ── Offline ─────────────────────────────────────────────────────────────────────────────────────

for (const type of ['csv', 'xlsx', 'json', 'parquet']) {
  check(`filter/offline-${type}`, `Filter: after opening one .${type} online, opens .${type} files with no network`, async ({ page, site }) => {
    await page.goto('filter.html');
    await offlineReady(page);
    await filter.open(page, `orders.${type}`);
    await site.down();
    await page.reload();
    await filter.open(page, `orders.${type}`);
    await filter.rule(page, 0, 'active', 'is yes');
    await filter.count(page, 234);
    expect(readCsv((await download(page, '#dl-csv')).path).length).toBe(235);
  });
}

check('match/offline', 'Match: after one use online, matches CSV files with no network', async ({ page, site }) => {
  await page.goto('match.html');
  await offlineReady(page);
  await match.open(page, 'sales.csv', 'customers.csv');
  await site.down();
  await page.reload();
  await match.open(page, 'sales.csv', 'customers.csv');
  await match.run(page);
  expect((await match.groups(page)).matched).toBe(ORDERS.filter(customerOf).length);
});

check('combine/offline', 'Combine: after one visit, combines PDFs with no network', async ({ page, site, trouble }) => {
  await page.goto('combine.html');
  await offlineReady(page);
  await site.down();
  await page.reload();
  await combine.add(page, 'a.pdf', 'b.pdf');
  expect((await readPdf((await combine.merge(page)).path)).length).toBe(5);
  expect(trouble).toEqual([]);
});

check('combine/offline-previews', 'Combine: after one visit, draws PDF previews with no network', async ({ page, site, trouble }) => {
  await page.goto('combine.html');
  await offlineReady(page);
  await site.down();
  await page.reload();
  await combine.add(page, 'a.pdf');
  expect((await combine.thumb(page, 'a.pdf')).ink).toBeGreaterThan(0.01);
  expect(trouble).toEqual([]);
});

check('home/offline', 'Home: every page opens with no network', async ({ page, site }) => {
  await page.goto('./');
  await offlineReady(page);
  await site.down();
  for (const [task, h1] of [['filter', 'Find the rows'], ['match', 'Match two files'], ['combine', 'Smash your files']]) {
    await page.locator(`.tasks a[href*=${task}]`).click();
    await expect(page.locator('h1')).toContainText(h1);
    await page.locator('.back').click();
    await expect(page.locator('h1')).toContainText('What do you need');
  }
});

// ── A new version ───────────────────────────────────────────────────────────────────────────────

for (const name of ['home', 'combine']) {
  check(`${name}/update`, `${name} page: offers a new version, and Reload switches to it`, async ({ page, site, trouble }) => {
    await page.goto({ home: './', combine: 'combine.html' }[name]);
    await offlineReady(page);
    await expect(page.locator('#update')).toBeHidden();
    const cache = () => page.evaluate(() => caches.keys());
    const [before] = await cache();
    site.version = 2;
    await page.reload();
    await expect(page.locator('#update')).toBeVisible({ timeout: 30_000 });
    await Promise.all([page.waitForEvent('load'), page.locator('#reload').click()]);
    await expect(page.locator('#update')).toBeHidden();
    await expect.poll(cache).toEqual([before.replace(/-1$/, '-2')]);
    expect(trouble).toEqual([]);
  });
}

// ── The first visit, and the next ───────────────────────────────────────────────────────────────

check('filter/next-day', 'Filter: quit the browser, lose the network, start again: CSV, JSON and Parquet still open', async ({ site, playwright, browserName }) => {
  // A real profile on disk and a new browser process, so nothing left in memory can help.
  const profile = mkdtempSync(join(tmpdir(), 'blobsmash-profile-'));
  const start = () => playwright[browserName].launchPersistentContext(profile, { baseURL: site.url, locale: 'en-US' });
  try {
    let context = await start();
    let page = await context.newPage();
    await page.goto('filter.html');
    await offlineReady(page);
    for (const type of ['csv', 'json', 'parquet']) await filter.open(page, `orders.${type}`);
    await context.close();
    await site.down();
    context = await start();
    page = await context.newPage();
    await page.goto('filter.html');
    for (const type of ['csv', 'json', 'parquet']) {
      await filter.open(page, `orders.${type}`);
      await filter.rule(page, 0, 'active', 'is yes');
      await filter.count(page, 234);
    }
    await context.close();
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}, { limits: { 'webkit-18': 'this Linux build keeps nothing in the Cache API when its profile is on disk' } });

check('filter/first-use-slow-network', 'Filter: a file opened while the site is still being kept for offline: the engine is kept too', async ({ page, site }) => {
  // On a slow line the service worker is still fetching its list when the first file is opened.
  // One late file is enough; more would use up the browser's connections.
  site.slow = /\/78-H\.bcmap$/;
  await page.goto('filter.html');
  await filter.open(page, 'orders.csv');
  await offlineReady(page);
  const engine = () => page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).filter((r) => /duckdb.*\.wasm$/.test(r.url)).length);
  await expect.poll(engine, { message: 'the engine is in the offline copy', timeout: 5000 }).toBe(1);
  await site.down();
  await page.reload();
  await filter.open(page, 'orders.csv');
});

check('filter/engine-out-of-reach', 'Filter: with no network and no engine kept yet, the page says so', async ({ page, site }) => {
  await page.goto('filter.html');
  await offlineReady(page);
  await site.down();
  // Not context.setOffline(): in WebKit that also cuts off what the service worker would answer.
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false }));
  await choose(page, '#choose', 'orders.csv');
  await expect(page.locator('#status')).toContainText('needs to be online once', { timeout: 10_000 });
});
