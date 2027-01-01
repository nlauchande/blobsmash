// Checks rows 4 to 9 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [checks, comma separated]
// SHOTS=<folder> also saves a picture of the page for each size.
const browserType = require('playwright')[process.env.BROWSER || 'chromium'];
const { readFileSync } = require('node:fs');
const { unzipSync, strFromU8 } = require('fflate');
const [, , url, only = 'wide,columns,phone,rules,downloads,others'] = process.argv;
const csv = (name, lines) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
// 294 rows like the sample bank file. Amounts run from 1000.5 to 59600.5; every tenth has one more digit.
const amount = (n) => (n % 10 ? `${1000 + n * 200}.5` : `${1000 + n * 200}.57`);
const BANK = csv('bank-statement-nov-2026.csv', ['date,description,reference,year,debit_amount', ...Array.from({ length: 294 }, (_, n) => `2026-11-${String(1 + (n % 28)).padStart(2, '0')},PAYMENT INV-${10000 + n},INV-${10000 + n},2026,${amount(n)}`)]);
const WIDE = csv('sixty.csv', [Array.from({ length: 60 }, (_, n) => `a_rather_long_column_name_${n}`).join(','), ...Array.from({ length: 50 }, (_, r) => Array.from({ length: 60 }, (_, n) => r * n).join(','))]);
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function main() {
  const browser = await browserType.launch();
  const open = async (path, width = 1280, height = 800) => {
    const page = await (await browser.newContext({ viewport: { width, height }, locale: 'en-US', serviceWorkers: 'block', deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    await page.goto(`${url}/${path}`);
    return page;
  };
  const find = async (file, ...size) => {
    const page = await open('filter.html', ...size);
    await page.setInputFiles('#picker', file);
    await page.waitForSelector('#preview td');
    return page;
  };
  const over40000 = async (page) => {
    await page.getByLabel('Column', { exact: true }).selectOption('debit_amount');
    await page.getByLabel('Condition', { exact: true }).selectOption('gt');
    await page.getByLabel('Value', { exact: true }).fill('40000');
    await page.waitForFunction(() => /^99 /.test(document.querySelector('#count').textContent));
  };
  const box = (page, selector) => page.locator(selector).boundingBox();
  const shot = (page, name, fullPage) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
  const sideways = async (page, what, width) => {
    const got = await page.evaluate(() => document.documentElement.scrollWidth);
    say(got <= width, `${what}: does not scroll sideways`, got);
  };
  const checks = {
    async wide() {
      const before = await open('filter.html');
      const h1 = (await before.locator('h1').evaluate((e) => parseFloat(getComputedStyle(e).fontSize)));
      const page = await find(BANK);
      await over40000(page);
      await shot(page, 'find-rows-1280');
      for (const selector of ['#rules .fx__rule', '#count', '#preview tbody tr:nth-child(10)', '#dl-csv', '#dl-xlsx', '#dl-json']) {
        const b = await box(page, selector);
        say(b && b.y >= 0 && b.y + b.height <= 800, `wide: ${selector} is in view`, JSON.stringify(b));
      }
      const [rows, tenth, rules, result] = [await box(page, '.fx__table-wrap'), await box(page, '#preview tbody tr:nth-child(10)'), await box(page, '.fx__criteria'), await box(page, '.fx__result')];
      say(tenth.y + tenth.height <= rows.y + rows.height, 'wide: ten rows show in the table', JSON.stringify([rows, tenth]));
      say(rules.x + rules.width <= result.x, 'wide: conditions are beside the rows', JSON.stringify([rules, result]));
      const now = (await page.locator('h1').evaluate((e) => parseFloat(getComputedStyle(e).fontSize)));
      say(now < h1 && !(await page.locator('.intro p').isVisible()), 'wide: the headline is smaller, without its text', `${h1} then ${now}`);
      const cells = await page.locator('#preview tbody tr').first().locator('td').evaluateAll((tds) => tds.slice(-2).map((td) => [td.textContent, td.title]));
      say(JSON.stringify(cells) === '[["2026","2026"],["40,000.50","40000.5"]]', 'wide: a year and an amount', JSON.stringify(cells));
      const count = await page.locator('#count').textContent();
      say(count === '99 of 294 rows match', 'wide: the count, without a time', count);
      for (let i = 0; i < 6; i++) await page.click('#add');
      await page.evaluate(() => scrollTo(0, 400));
      const dl = await box(page, '#dl-csv');
      say(dl.y >= 0 && dl.y + dl.height <= 800, 'wide: the result stays in view with seven conditions', JSON.stringify(dl));
      const narrow = await find(BANK, 960, 800);
      await sideways(narrow, 'wide: at 960 px it', 960);
    },
    async columns() {
      const page = await find(WIDE);
      const b = await box(page, '#rules .fx__rule');
      say(b.y + b.height <= 800, 'columns: the condition is in view', JSON.stringify(b));
      const list = await box(page, '#chips');
      say(list.height <= 260, 'columns: the list scrolls by itself', list.height);
      await sideways(page, 'columns', 1280);
    },
    async phone() {
      const page = await find(BANK, 390, 844);
      await over40000(page);
      await shot(page, 'find-rows-390', true);
      const tops = [];
      for (const s of ['.fx__file', '.fx__criteria', '.fx__cols', '.fx__result']) tops.push((await box(page, s)).y);
      say(tops.every((y, i) => !i || y > tops[i - 1]), 'phone: file, conditions, columns, result', tops.join(' '));
      say(!(await page.locator('#chips').isVisible()), 'phone: the columns are folded', 'they are open');
      await sideways(page, 'phone', 390);
      await page.click('#columns-count');
      await sideways(page, 'phone: with the columns open it', 390);
    },
    async rules() {
      for (const width of [1280, 390]) {
        const page = await find(BANK, width);
        await page.click('#add');
        await page.click('#add');
        const rule = (n) => page.locator('.fx__rule').nth(n);
        await rule(1).getByLabel('Column', { exact: true }).selectOption('debit_amount');
        await rule(1).getByLabel('Condition', { exact: true }).selectOption('between');
        await rule(2).getByLabel('Condition', { exact: true }).selectOption('empty');
        const card = await box(page, '.fx__criteria');
        const ends = await page.locator('#rules :is(select, input, button)').evaluateAll((all) => Math.max(...all.map((e) => e.getBoundingClientRect().right)));
        say(ends < card.x + card.width - 8, `rules: at ${width} px, every field is inside its panel`, `${ends} in ${JSON.stringify(card)}`);
        for (const n of [0, 1, 2]) {
          const fields = await rule(n).locator(n === 2 ? 'select[data-role=op]' : 'input').all();
          const x = await rule(n).getByRole('button').boundingBox();
          const near = await fields.at(-1).boundingBox();
          say(Math.abs(x.y + x.height / 2 - near.y - near.height / 2) < 4 && x.x >= near.x + near.width && x.x - near.x - near.width < 20, `rules: at ${width} px, × ${n + 1} is beside its value`, JSON.stringify([near, x]));
        }
        await rule(1).getByLabel('Value', { exact: true }).fill('abc');
        await rule(1).getByLabel('Upper value').fill('5');
        say((await rule(1).locator('.fx__rule-problem').textContent()) !== '', `rules: at ${width} px, a wrong value is explained`, 'it is not');
      }
    },
    async downloads() {
      const page = await find(BANK);
      await over40000(page);
      const get = async (id) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]); return readFileSync(await d.path()); };
      const lines = (await get('#dl-csv')).toString().trim().split('\n');
      say(lines.length === 100 && lines[1].endsWith('INV-10195,2026,40000.5'), 'downloads: CSV', lines.slice(0, 2).join(' | '));
      const json = (await get('#dl-json')).toString().trim().split('\n');
      say(json.length === 99 && JSON.parse(json[0]).debit_amount === 40000.5, 'downloads: JSON', json[0]);
      const sheet = strFromU8(unzipSync(new Uint8Array(await get('#dl-xlsx')))['xl/worksheets/sheet1.xml']);
      say(/<v>40000\.5<\/v>/.test(sheet) && !/40,000/.test(sheet), 'downloads: Excel', sheet.slice(0, 600));
    },
    async others() {
      const look = async (page) => page.evaluate(() => { const m = document.querySelector('main'); return [m.offsetWidth, getComputedStyle(document.querySelector('#work')).gridTemplateColumns.split(' ').length, document.body.className].join(); });
      const learn = await open('learn.html');
      await learn.setInputFiles('#picker', BANK);
      await learn.waitForSelector('#work:not([hidden])');
      say((await look(learn)) === '1024,1,', 'others: Predict a column is as before', await look(learn));
      const match = await open('match.html');
      await match.setInputFiles('#picker-a', BANK);
      await match.setInputFiles('#picker-b', { ...BANK, name: 'b.csv' });
      await match.waitForSelector('#work:not([hidden])');
      say((await look(match)) === '1024,1,', 'others: Match is as before', await look(match));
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
