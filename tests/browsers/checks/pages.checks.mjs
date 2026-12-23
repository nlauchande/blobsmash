import { check, expect } from '../lib/check.mjs';
import { choose, combine, filter, match, offlineReady } from '../lib/app.mjs';

const PAGES = { home: './', filter: 'filter.html', match: 'match.html', combine: 'combine.html' };

for (const [name, path] of Object.entries(PAGES)) {
  check(`${name}/load`, `${name} page: loads clean, installs the service worker, nothing from other sites`, async ({ page, trouble }) => {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await offlineReady(page);
    const kept = await page.evaluate(async () => {
      const [name] = await caches.keys();
      return (await (await caches.open(name)).keys()).length;
    });
    expect(kept).toBeGreaterThan(200);
    expect(await page.evaluate(() => fetch('https://example.com/').then(() => 'allowed', () => 'blocked'))).toBe('blocked');
    // The one error allowed is the CSP doing its job on that fetch.
    expect(trouble.filter((t) => !t.includes('example.com') && !/Content.Security.Policy/i.test(t))).toEqual([]);
  });

  check(`${name}/phone`, `${name} page: fits a phone (390 px), light and dark, with files open`, async ({ page, trouble }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    if (name === 'filter') {
      await filter.open(page, 'orders.csv');
      await filter.rule(page, 0, 'amount', 'between', '1', '500');
      await expect(page.locator('#preview tbody tr')).toHaveCount(100);
    }
    if (name === 'match') {
      await match.open(page, 'sales.csv', 'customers.csv');
      await match.goal(page, 'reconcile');
      await match.run(page);
    }
    if (name === 'combine') {
      await combine.add(page, 'a.pdf', 'small.png', 'aes-256.pdf');
    }
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      const { wide, body, ink } = await page.evaluate(() => ({
        wide: document.documentElement.scrollWidth,
        body: getComputedStyle(document.body).backgroundColor,
        ink: getComputedStyle(document.body).color,
      }));
      expect(wide, `page is ${wide}px wide in ${colorScheme}`).toBeLessThanOrEqual(390);
      expect(body).not.toBe(ink);
      if (process.env.CHECKS_SHOTS) await page.screenshot({ path: `${process.env.CHECKS_SHOTS}/${name}-${colorScheme}-${process.env.CHECKS_COLUMN}.png`, fullPage: true });
    }
    expect(trouble).toEqual([]);
  });
}


// ── The demo ────────────────────────────────────────────────────────────────────────────────────

check('home/demo-overlay', 'Home: the demo opens, holds focus, and closes with Escape, Back and the button', async ({ page, trouble }) => {
  await page.goto('./');
  const demo = page.locator('#demo');
  const thumb = page.locator('.demo-thumb');
  await expect(demo).toBeHidden();
  await thumb.focus();
  await page.keyboard.press('Enter');
  await expect(demo).toBeVisible();
  await expect(page.locator('.demo__close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(demo).toBeHidden();
  await expect(thumb).toBeFocused();
  await thumb.click();
  await expect(demo).toBeVisible();
  await page.goBack();
  await expect(demo).toBeHidden();
  await thumb.click();
  await page.locator('.demo__close').click();
  await expect(demo).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe('');
  expect(trouble).toEqual([]);
});

check('home/demo-focus', 'Home: closing the demo gives focus back to the thumbnail after a mouse click', async ({ page }) => {
  await page.goto('./');
  await page.locator('.demo-thumb').click();
  await expect(page.locator('.demo__close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.demo-thumb')).toBeFocused({ timeout: 3000 });
});

check(
  'home/demo-video',
  'Home: the demo video plays, with the service worker in charge',
  async ({ page, trouble }) => {
    await page.goto('./');
    await offlineReady(page);
    await page.reload();
    await page.locator('.demo-thumb').click();
    const state = await page.locator('#demo video').evaluate(async (video) => {
      video.muted = true;
      const failed = new Promise((_, reject) => video.querySelector('source').addEventListener('error', () => reject(new Error('source error')), { once: true }));
      await Promise.race([video.play(), failed]);
      const from = video.currentTime;
      await new Promise((r) => setTimeout(r, 1500));
      const moved = video.currentTime - from;
      video.currentTime = 40; // seeking needs byte ranges
      await new Promise((r) => video.addEventListener('seeked', r, { once: true }));
      return { moved, at: Math.round(video.currentTime), length: Math.round(video.duration) };
    });
    expect(state.moved).toBeGreaterThan(0.3);
    expect(state.length).toBe(51);
    expect(state.at).toBeGreaterThanOrEqual(40);
    expect(trouble).toEqual([]);
  },
);

// ── Coming back to a page ───────────────────────────────────────────────────────────────────────

check('filter/reload-controls', 'Filter: after a reload the controls agree with what the page shows', async ({ page }) => {
  await page.goto('filter.html');
  await filter.open(page, 'orders.csv');
  await page.locator('#show-sql').check();
  await expect(page.locator('#sql-box')).toBeVisible();
  // The page's own reload, as the button does. Older Playwright's reload() skips what the browser remembers.
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => setTimeout(() => location.reload()))]);
  await filter.open(page, 'orders.csv');
  const checked = await page.locator('#show-sql').isChecked();
  expect(await page.locator('#sql-box').isVisible(), `"Show query" is ${checked ? 'ticked' : 'unticked'} but the box isn't`).toBe(checked);
});

check('match/reload-mid-run', 'Match: reloading while a match runs leaves a working button', async ({ page }) => {
  await page.goto('match.html');
  await match.open(page, 'medium.parquet', 'customers.csv', 120_000);
  await match.keys(page, 'id', 'id');
  await expect(page.locator('#match-count strong')).toHaveText(/of 1,000,000/, { timeout: 60_000 });
  await page.locator('#run').click();
  await expect(page.locator('#run')).toBeDisabled();
  await page.reload();
  await match.open(page, 'sales.csv', 'customers.csv');
  await expect(page.locator('#run'), 'the Match button').toBeEnabled({ timeout: 5000 });
  await match.run(page);
});

check('combine/reload-kind', 'Combine: a reload keeps the kind that was chosen', async ({ page }) => {
  await page.goto('combine.html');
  await page.locator('[data-kind=csv]').click();
  await page.reload();
  await expect(page.locator('#kind input[value=csv]')).toBeChecked();
  await choose(page, '#choose', 'north.csv', 'south.csv');
  await expect(page.locator('#merge')).toHaveText('Combine 2 CSVs & download');
  await page.locator('[data-kind=pdf]').click();
  await page.reload();
  await expect(page.locator('#kind input[value=pdf]')).toBeChecked();
  await expect(page.locator('#choose')).toHaveText('Choose files');
});

check('filter/back', 'Filter: go home, come back with the Back button, open another file', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await filter.open(page, 'orders.csv');
  await filter.count(page, 700);
  await page.locator('.back').click();
  await expect(page.locator('h1')).toContainText('What do you need');
  await page.goBack();
  await expect(page.locator('h1')).toContainText('Find the rows');
  await filter.open(page, 'orders.parquet');
  await filter.rule(page, 0, 'active', 'is yes');
  await filter.count(page, 234);
  expect(trouble).toEqual([]);
});
