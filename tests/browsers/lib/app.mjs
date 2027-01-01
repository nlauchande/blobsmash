// Driving the pages the way a person does.
import { basename } from 'node:path';
import { expect } from './check.mjs';
import { dataPath } from './data.mjs';
import { fixturePath } from './read.mjs';

const pathOf = (file) => (file.includes('/') ? file : /^(aes|rc4|restricted|sales\.xlsx|small|landscape|sideways|two-tone)/.test(file) && file !== 'sales.csv' ? fixturePath(file) : dataPath(file));

/** Clicks a button that opens the file picker and picks files in it. */
export async function choose(page, button, ...files) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(button).click()]);
  await chooser.setFiles(files.map(pathOf));
}

/** Clicks a download button; gives the saved path and the suggested name. */
export async function download(page, button, timeout = 60_000) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout }), page.locator(button).click()]);
  return { path: await file.path(), name: file.suggestedFilename() };
}

/** Drops files on an element with real File objects in a DataTransfer. */
export async function drop(page, selector, ...files) {
  const { readFileSync } = await import('node:fs');
  const payload = files.map((f) => ({ name: basename(pathOf(f)), data: readFileSync(pathOf(f)).toString('base64') }));
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const { name, data: b64 } of list) data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name));
    return data;
  }, payload);
  await page.dispatchEvent(selector, 'dragenter', { dataTransfer: transfer });
  await expect(page.locator('#overlay')).toBeVisible();
  await page.dispatchEvent(selector, 'dragover', { dataTransfer: transfer });
  await page.dispatchEvent(selector, 'drop', { dataTransfer: transfer });
  await expect(page.locator('#overlay')).toBeHidden();
}

/** Waits until the service worker has kept its copy of the site and is in charge of this page. */
export async function offlineReady(page) {
  // Not waitForFunction: older Playwright builds it with eval, which the page's CSP rightly blocks.
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state), { timeout: 30_000 }).toBe('activated');
}

// ── Filter ──────────────────────────────────────────────────────────────────────────────────────

export const number = (n) => n.toLocaleString('en-US');

export const filter = {
  async open(page, file, timeout = 60_000) {
    await choose(page, (await page.locator('#work').isVisible()) ? '#another' : '#choose', file);
    await expect(page.locator('#file-name')).toHaveText(basename(file), { timeout });
    await expect(page.locator('#status')).toHaveText('');
  },
  /** Fills rule `index` (added if it isn't there yet). */
  async rule(page, index, column, op, ...values) {
    const rules = page.locator('#rules > li');
    if ((await rules.count()) <= index) await page.locator('#add').click();
    const rule = rules.nth(index);
    await rule.locator('[data-role=column]').selectOption(column);
    await rule.locator('[data-role=op]').selectOption({ label: op });
    for (const [i, value] of values.entries()) await rule.locator('input').nth(i).fill(value);
  },
  async count(page, matched, timeout = 30_000) {
    await expect(page.locator('#count strong')).toHaveText(number(matched), { timeout });
    await expect(page.locator('main.fx')).not.toHaveClass(/is-busy/, { timeout });
  },
};

// ── Match ───────────────────────────────────────────────────────────────────────────────────────

export const match = {
  async open(page, a, b, timeout = 60_000) {
    await choose(page, '#slot-a [data-choose]', a);
    await expect(page.locator('#slot-a [data-name]')).toHaveText(basename(a), { timeout });
    await choose(page, '#slot-b [data-choose]', b);
    await expect(page.locator('#work')).toBeVisible({ timeout });
  },
  goal: (page, goal) => page.locator('.mx__goals label', { has: page.locator(`[value=${goal}]`) }).click(),
  async keys(page, a, b) {
    await page.getByLabel('Key column 1 in A').selectOption(a);
    await page.getByLabel('Key column 1 in B').selectOption(b);
  },
  async run(page, timeout = 60_000) {
    await page.locator('#run').click();
    await expect(page.locator('#status')).toHaveText(/^Matched in/, { timeout });
  },
  groups: async (page) =>
    Object.fromEntries((await page.locator('.mx__group').evaluateAll((all) => all.map((g) => [g.querySelector('span').textContent, Number(g.querySelector('b').textContent.replace(/\D/g, ''))])))),
};

// ── Combine ─────────────────────────────────────────────────────────────────────────────────────

export const combine = {
  async add(page, ...files) {
    const before = await page.locator('#files > li').count();
    await choose(page, '#choose', ...files);
    await expect(page.locator('#files > li')).toHaveCount(before + files.length);
    await expect(page.locator('#files > li[data-status=checking]')).toHaveCount(0, { timeout: 30_000 });
  },
  names: (page) => page.locator('#files .file__name').allTextContents(),
  row: (page, name) => page.locator('#files > li', { has: page.getByTitle(name, { exact: true }) }),
  async merge(page) {
    const file = await download(page, '#merge');
    await expect(page.locator('#status')).toContainText('Combined', { timeout: 30_000 });
    return file;
  },
  /** What a row's thumbnail shows: its size, the share of it that isn't near white, and its corner colours. */
  async thumb(page, name) {
    const canvas = combine.row(page, name).locator('.file__thumb canvas');
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    return canvas.evaluate((c) => {
      const { width, height } = c;
      const { data } = c.getContext('2d').getImageData(0, 0, width, height);
      const at = (x, y) => [...data.slice((Math.floor(y * height) * width + Math.floor(x * width)) * 4).slice(0, 3)];
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] + data[i + 1] + data[i + 2] < 600) ink++;
      return { width, height, ink: ink / (width * height), corners: { topLeft: at(0.1, 0.1), topRight: at(0.9, 0.1), bottomLeft: at(0.1, 0.9), bottomRight: at(0.9, 0.9) } };
    });
  },
};
