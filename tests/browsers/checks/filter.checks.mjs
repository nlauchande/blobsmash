import { check, expect } from '../lib/check.mjs';
import { download, drop, filter } from '../lib/app.mjs';
import { COLUMNS, MEDIUM_ROWS, order, SMALL } from '../lib/data.mjs';
import { readCsv, readJsonLines, readXlsx } from '../lib/read.mjs';

const same = (a, b) => String(a ?? '').toLowerCase() === b.toLowerCase();
/** A row as the text an exported file should hold. */
const asText = (row) => COLUMNS.map((c) => (row[c] === null ? '' : String(row[c])));
/** Rows read back from a file, numbers in one spelling (12 and 12.0 are the same amount). */
const tidy = (rows) => rows.map((row) => row.map((v, i) => (COLUMNS[i] === 'amount' && v !== '' ? String(Number(v)) : String(v))));

for (const file of ['orders.csv', 'orders.parquet', 'orders.json', 'orders.jsonl', 'orders.xlsx']) {
  const type = file.split('.')[1];
  check(`filter/open-${type}`, `Filter: open .${type}, five kinds of condition, preview and CSV`, async ({ page, trouble }) => {
    await page.goto('filter.html');
    await filter.open(page, file);
    await expect(page.locator('#file-meta')).toContainText('700 rows · 6 columns');
    expect(await page.locator('#chips li').evaluateAll((l) => l.map((c) => c.dataset.family))).toEqual(['number', 'text', 'number', 'date', 'boolean', 'text']);
    await filter.count(page, 700);

    const conditions = [
      ['city', 'is', ['são paulo'], (r) => same(r.city, 'São Paulo')],
      ['city', 'is one of', ['maputo, 東京'], (r) => ['Maputo', '東京'].includes(r.city)],
      ['city', 'contains', ['"the"'], (r) => r.city.includes('"The"')],
      ['amount', 'between', ['100', '250.5'], (r) => r.amount >= 100 && r.amount <= 250.5],
      ['joined', 'is after', ['2022-06-30'], (r) => r.joined > '2022-06-30'],
      ['active', 'is yes', [], (r) => r.active],
      ['note', 'is empty', [], (r) => r.note === null],
    ];
    for (const [column, op, values, keep] of conditions) {
      await filter.rule(page, 0, column, op, ...values);
      await filter.count(page, SMALL.filter(keep).length);
    }

    await filter.rule(page, 0, 'amount', '>', '300');
    await filter.rule(page, 1, 'joined', 'is before', '2022-01-01');
    await filter.rule(page, 2, 'active', 'is no');
    const all = SMALL.filter((r) => r.amount > 300 && r.joined < '2022-01-01' && !r.active);
    await filter.count(page, all.length);
    const shown = await page.locator('#preview tbody tr').evaluateAll((rows) => rows.map((r) => [...r.cells].map((c) => c.textContent)));
    expect(tidy(shown)).toEqual(all.slice(0, 100).map(asText));

    const csv = await download(page, '#dl-csv');
    expect(csv.name).toBe('orders-filtered.csv');
    const [header, ...rows] = readCsv(csv.path);
    expect(header).toEqual(COLUMNS);
    expect(tidy(rows)).toEqual(all.map(asText));

    await page.locator('#match').selectOption('any');
    await filter.count(page, SMALL.filter((r) => r.amount > 300 || r.joined < '2022-01-01' || !r.active).length);
    expect(trouble).toEqual([]);
  });
}

check('filter/export', 'Filter: Excel and JSON downloads hold the right rows and take the typed name', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await filter.open(page, 'orders.parquet');
  await filter.rule(page, 0, 'city', 'starts with', 'smith');
  const kept = SMALL.filter((r) => r.city.startsWith('Smith'));
  await filter.count(page, kept.length);
  await page.locator('#filename').fill('my: rows/é');

  const xlsx = await download(page, '#dl-xlsx');
  expect(xlsx.name).toBe('my rowsé.xlsx');
  const [sheet] = readXlsx(xlsx.path);
  expect(sheet.name).toBe('Filtered');
  expect(sheet.rows[0]).toEqual(COLUMNS);
  // A row whose last cell is empty may leave it out.
  expect(tidy(sheet.rows.slice(1).map((r) => [...r, ...Array(6 - r.length).fill('')]))).toEqual(kept.map(asText));

  const json = await download(page, '#dl-json');
  expect(json.name).toBe('my rowsé.jsonl');
  expect(readJsonLines(json.path)).toEqual(kept);
  expect(trouble).toEqual([]);
});

check('filter/nested-json', 'Filter: records inside a JSON object, with dotted columns', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await filter.open(page, 'nested.json');
  await expect(page.locator('#file-meta')).toContainText('Rows from “data”');
  await filter.rule(page, 0, 'address.city', 'is', 'Maputo');
  await filter.count(page, SMALL.slice(0, 50).filter((r) => r.city === 'Maputo').length);
  expect(trouble).toEqual([]);
});

check('filter/excel-sheets', 'Filter: a real Excel file, and choosing another sheet', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await filter.open(page, 'orders.xlsx');
  await page.locator('#sheet').selectOption({ label: 'Other (2 rows)' });
  await filter.count(page, 2);
  await expect(page.locator('#preview tbody')).toHaveText(/1one2two/);
  await filter.open(page, 'sales.xlsx'); // re-saved by LibreOffice, see tests/fixtures/README.md
  await expect(page.locator('#file-meta')).toContainText('rows · ');
  expect(trouble).toEqual([]);
});

check('filter/bad-files', 'Filter: an empty or broken file gives a message, and the page carries on', async ({ page }) => {
  await page.goto('filter.html');
  const attempt = async (file, message) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#choose').click()]);
    await chooser.setFiles((await import('../lib/data.mjs')).dataPath(file));
    await expect(page.locator('#status')).toHaveText(message, { timeout: 30_000 });
    await expect(page.locator('#status')).toHaveClass(/is-error/);
  };
  await attempt('broken.xlsx', 'That doesn’t look like an .xlsx workbook.');
  await attempt('broken.parquet', /^Couldn’t read broken\.parquet: .*(magic bytes|parquet)/i);
  await attempt('empty.csv', /That file has no rows|Couldn’t read empty\.csv/);
  await filter.open(page, 'orders.csv');
  await filter.count(page, 700);
});

for (const type of ['csv', 'parquet']) {
  check(
    `filter/medium-${type}`,
    `Filter: 1,000,000 rows of .${type}, filtered and downloaded`,
    async ({ page, trouble, note }) => {
      await page.goto('filter.html');
      await filter.open(page, `medium.${type}`, 120_000);
      await filter.count(page, MEDIUM_ROWS, 60_000);
      note((await page.locator('#file-meta').textContent()).split(' · ').at(-1));
      const every = Array.from({ length: MEDIUM_ROWS }, (_, i) => order(i));
      const keep = (r) => r.city === 'Kraków' && r.amount >= 900 && r.joined < '2021-01-01';
      const kept = every.filter(keep);
      await filter.rule(page, 0, 'city', 'is', 'kraków');
      await filter.rule(page, 1, 'amount', '≥', '900');
      await filter.rule(page, 2, 'joined', 'is before', '2021-01-01');
      await filter.count(page, kept.length, 60_000);
      const csv = await download(page, '#dl-csv', 120_000);
      expect(tidy(readCsv(csv.path).slice(1))).toEqual(kept.map(asText));
      // Everything: a download of tens of megabytes built in memory.
      await page.locator('#rules .icon-btn').last().click();
      await page.locator('#rules .icon-btn').last().click();
      await filter.rule(page, 0, 'amount', '≥', '0');
      await filter.count(page, MEDIUM_ROWS, 60_000);
      const whole = readCsv((await download(page, '#dl-csv', 120_000)).path);
      expect(whole.length).toBe(MEDIUM_ROWS + 1);
      expect(tidy([whole[1], whole[777_778], whole.at(-1)])).toEqual([every[0], every[777_777], every.at(-1)].map(asText));
      expect(trouble).toEqual([]);
    },
    { timeout: 360_000 },
  );
}

check('filter/drop', 'Filter: drop a file on the page', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await drop(page, 'main', 'orders.csv');
  await expect(page.locator('#file-name')).toHaveText('orders.csv', { timeout: 30_000 });
  await filter.count(page, 700);
  expect(trouble).toEqual([]);
});

check('filter/keyboard', 'Filter: set a condition and download with the keyboard only', async ({ page, trouble }) => {
  await page.goto('filter.html');
  await filter.open(page, 'orders.csv');
  await filter.count(page, 700);
  await page.locator('#add').focus();
  await page.keyboard.press('Enter');
  const column = page.locator('#rules > li').nth(1).locator('[data-role=column]');
  await expect(column).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type('12');
  await filter.count(page, 1);
  // Typing must not lose the caret: the rule is not redrawn under the person's hands.
  await page.keyboard.type('3');
  await filter.count(page, 1);
  await expect(page.locator('#preview tbody td').first()).toHaveText('123');
  await page.locator('#dl-csv').focus();
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Space')]);
  expect(readCsv(await file.path()).length).toBe(2);
  expect(trouble).toEqual([]);
});
