import { check, expect } from '../lib/check.mjs';
import { download, drop, match, number } from '../lib/app.mjs';
import { BANK, CUSTOMERS, customerOf, dataPath, LEDGER, MEDIUM_ROWS, order, ORDERS, RECONCILED, SMALL, toCsv } from '../lib/data.mjs';
import { readCsv, readXlsx } from '../lib/read.mjs';
import { writeFileSync } from 'node:fs';

const found = ORDERS.filter(customerOf);
const HEADER = ['order_no', 'customer_id', 'total', 'full_name', 'town'];
/** Every order with its customer's name and town, or blanks: what "Add details" should give. */
const DETAILS = ORDERS.map((o) => [o.order_no, o.customer_id, String(o.total), customerOf(o)?.full_name ?? '', customerOf(o)?.town ?? '']);
const byFirst = (rows) => [...rows].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const tidy = (rows) => byFirst(rows.map((r) => r.map((v, i) => (i === 2 ? String(Number(v)) : String(v)))));

for (const [other, label] of [['customers.csv', 'CSV'], ['customers.parquet', 'Parquet'], ['customers.xlsx', 'Excel']]) {
  check(`match/lookup-${label.toLowerCase()}`, `Match: add details from ${label} to a CSV, with untidy keys`, async ({ page, trouble }) => {
    await page.goto('match.html');
    await match.open(page, 'sales.csv', other);
    // "00007" finds "7" and " 8 " finds "00008" because keys are cleaned.
    await expect(page.getByLabel('Key column 1 in A')).toHaveValue('customer_id');
    await expect(page.getByLabel('Key column 1 in B')).toHaveValue('id');
    await expect(page.locator('#match-count strong')).toHaveText(`${found.length} of ${ORDERS.length}`);
    await match.run(page);
    expect(await match.groups(page)).toEqual({ 'rows kept': 300, matched: found.length, 'not found': 300 - found.length });
    const csv = await download(page, '#dl-csv');
    expect(csv.name).toBe('sales-with-customers.csv');
    const [header, ...rows] = readCsv(csv.path);
    expect(header).toEqual(HEADER);
    expect(tidy(rows)).toEqual(byFirst(DETAILS));
    const xlsx = await download(page, '#dl-xlsx');
    expect(xlsx.name).toBe('sales-with-customers.xlsx');
    const [sheet] = readXlsx(xlsx.path);
    expect(sheet.name).toBe('Matched');
    expect(sheet.rows[0]).toEqual(HEADER);
    expect(tidy(sheet.rows.slice(1).map((r) => [...r, ...Array(5 - r.length).fill('')]))).toEqual(byFirst(DETAILS));
    expect(trouble).toEqual([]);
  });
}

check('match/exact-keys', 'Match: with key cleaning off, only identical keys match', async ({ page, trouble }) => {
  await page.goto('match.html');
  await match.open(page, 'sales.csv', 'customers.csv');
  await expect(page.locator('#match-count')).toContainText(`${found.length} of 300`);
  await page.locator('#clean').uncheck();
  // DuckDB reads "00007" as text and " 8 " as text, so nothing is identical.
  await expect(page.locator('#match-count')).toContainText('0 of 300');
  await page.locator('#clean').check();
  await expect(page.locator('#match-count')).toContainText(`${found.length} of 300`);
  expect(trouble).toEqual([]);
});

check('match/compare', 'Match: compare two lists, look at one group, download it', async ({ page, trouble }) => {
  await page.goto('match.html');
  await match.open(page, 'sales.csv', 'customers.parquet');
  await match.goal(page, 'compare');
  await match.run(page);
  const used = new Set(ORDERS.map((o) => Number(o.customer_id)));
  const unused = CUSTOMERS.filter((c) => !used.has(Number(c.id)));
  expect(await match.groups(page)).toEqual({ rows: 300 + unused.length, 'in both': found.length, 'only in A': 300 - found.length, 'only in B': unused.length });
  await page.locator('.mx__group', { hasText: 'only in B' }).click();
  await expect(page.locator('#view-title')).toHaveText(`${unused.length} only in B`);
  await expect(page.locator('#preview tbody tr')).toHaveCount(unused.length);
  const csv = await download(page, '#dl-csv');
  expect(csv.name).toBe('sales-vs-customers.csv');
  const [header, ...rows] = readCsv(csv.path);
  const name = header.indexOf('full_name');
  expect(rows.map((r) => r[name]).sort()).toEqual(unused.map((c) => c.full_name).sort());
  const xlsx = await download(page, '#dl-xlsx');
  expect(readXlsx(xlsx.path)[0].rows.length).toBe(unused.length + 1);
  expect(trouble).toEqual([]);
});

check('match/reconcile', 'Match: reconcile amounts and dates, and the Excel report', async ({ page, trouble }) => {
  await page.goto('match.html');
  await match.open(page, 'ledger.csv', 'bank.csv');
  await match.goal(page, 'reconcile');
  await match.keys(page, 'invoice', 'invoice');
  await expect(page.locator('#dup-warn')).toContainText('1 key appears more than once');
  await match.run(page);
  const groups = await match.groups(page);
  expect(groups).toEqual({ agree: RECONCILED.agree, differ: RECONCILED.differ, 'only in A': RECONCILED.only_a, 'only in B': RECONCILED.only_b, 'duplicate keys': groups['duplicate keys'] });
  const sum = (rows) => rows.reduce((t, r) => t + r.amount, 0);
  const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2 });
  const [a, b] = [sum(LEDGER), sum(BANK)];
  await expect(page.locator('#totals')).toContainText(money(a));
  await expect(page.locator('#totals')).toContainText(money(b));
  await expect(page.locator('#groups-note')).toContainText(`= ${money(a - b)}.`);
  // The first line that differs is INV-6, 5 more in the bank file.
  await expect(page.locator('#preview tbody tr', { hasText: 'INV-6' })).toHaveText(/INV-6amount105(\.0)?110(\.0)?5\.0/);

  const report = await download(page, '#dl-xlsx');
  expect(report.name).toBe('ledger-reconciliation.xlsx');
  const sheets = readXlsx(report.path);
  expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Agree', 'Differ', 'Only in A', 'Only in B', 'Duplicate keys']);
  expect(sheets.slice(1, 5).map((s) => s.rows.length - 1)).toEqual([RECONCILED.agree, RECONCILED.differ, RECONCILED.only_a, RECONCILED.only_b]);
  expect(sheets[0].rows[0]).toEqual(['Reconciliation of', 'ledger.csv', 'with', 'bank.csv']);
  const differ = Object.fromEntries(sheets[2].rows.slice(1).map((r) => [r[0], [r[1], String(r[4])]]));
  expect(differ['INV-12']).toEqual(['amount', '5']);
  expect(differ['INV-15']).toEqual(['date', '2 days']);
  expect(trouble).toEqual([]);
});

check('match/swap', 'Match: swap A and B', async ({ page, trouble }) => {
  await page.goto('match.html');
  await match.open(page, 'sales.csv', 'customers.parquet');
  await page.locator('#swap').click();
  await expect(page.locator('#slot-a [data-name]')).toHaveText('customers.parquet');
  await expect(page.locator('#slot-b [data-name]')).toHaveText('sales.csv');
  const matched = CUSTOMERS.filter((c) => ORDERS.some((o) => Number(o.customer_id) === Number(c.id))).length;
  await expect(page.locator('#match-count strong')).toHaveText(`${matched} of ${CUSTOMERS.length}`);
  await match.run(page);
  expect(trouble).toEqual([]);
});

check('match/drop', 'Match: drop two files at once; the bigger one goes first', async ({ page, trouble }) => {
  await page.goto('match.html');
  await drop(page, 'main', 'customers.csv', 'sales.csv');
  await expect(page.locator('#slot-a [data-name]')).toHaveText('sales.csv', { timeout: 30_000 });
  await expect(page.locator('#slot-b [data-name]')).toHaveText('customers.csv', { timeout: 30_000 });
  await expect(page.locator('#work')).toBeVisible();
  expect(trouble).toEqual([]);
});

check('match/keyboard', 'Match: choose a goal and run with the keyboard only', async ({ page, trouble }) => {
  await page.goto('match.html');
  await match.open(page, 'sales.csv', 'customers.csv');
  await page.locator('input[value=lookup]').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('input[value=compare]')).toBeChecked();
  await page.locator('#run').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveText(/^Matched in/, { timeout: 30_000 });
  await page.locator('.mx__group', { hasText: 'only in A' }).focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#view-title')).toHaveText(`${300 - found.length} only in A`);
  expect(trouble).toEqual([]);
});

check(
  'match/medium',
  'Match: 1,000,000 rows of Parquet against 700 rows of CSV, downloaded',
  async ({ page, trouble, note }) => {
    writeFileSync(dataPath('labels.csv'), toCsv(SMALL.map((r) => ({ id: r.id * 1000, label: `L${r.id}` }))));
    await page.goto('match.html');
    await match.open(page, 'medium.parquet', 'labels.csv', 120_000);
    await match.keys(page, 'id', 'id');
    await expect(page.locator('#match-count strong')).toHaveText(`700 of ${number(MEDIUM_ROWS)}`, { timeout: 120_000 });
    await match.run(page, 180_000);
    note(await page.locator('#status').textContent());
    expect((await match.groups(page)).matched).toBe(700);
    const rows = readCsv((await download(page, '#dl-csv', 180_000)).path);
    expect(rows.length).toBe(MEDIUM_ROWS + 1);
    const label = rows[0].indexOf('label');
    const labelled = rows.slice(1).filter((r) => r[label] !== '');
    expect(labelled.length).toBe(700);
    expect(labelled.every((r) => Number(r[0]) === 1000 * Number(r[label].slice(1)) && r[1] === order(Number(r[0]) - 1).city)).toBe(true);
    expect(trouble).toEqual([]);
  },
  { timeout: 460_000 },
);
