// Opens files one after another on the built site and reads the downloads back.
// node check.cjs <site url> <folder with first|same|smaller|larger .parquet|.csv|.jsonl> [checks, comma separated]
const browserType = require('playwright')[process.env.BROWSER || 'chromium'];
const { readFileSync } = require('node:fs');
const [, , url, data, only = 'parquet,csv,jsonl,replace,swap,differ'] = process.argv;
const N = { first: ['AAA', 5000], same: ['BBB', 5000], smaller: ['CCC', 300], larger: ['DDD', 20000] };
const file = (n, ext) => `${data}/${n}.${ext}`;
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function csv(page, button = '#dl-csv') {
  try {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }), page.click(button, { timeout: 3000 })]);
    return readFileSync(await d.path(), 'utf8').trim().split('\n');
  } catch {
    return `no download; the page says "${(await page.locator('#status').textContent()).slice(0, 120)}"`;
  }
}
const holds = (rows, tag, n) => Array.isArray(rows) && rows.length === n + 1 && rows.slice(1).every((r) => r.includes(`${tag}-`));
const brief = (rows) => (Array.isArray(rows) ? `${rows.length - 1} rows, first ${rows[1]}` : rows);

async function filter(browser, ext) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${url}/filter.html`);
  // Only two for JSON: a third JSON file in one tab runs out of memory, before and after this change.
  for (const n of ext === 'jsonl' ? ['first', 'smaller'] : ['first', 'smaller', 'larger', 'same', 'first']) {
    await page.setInputFiles('input[type=file]', file(n, ext));
    await page.waitForFunction((name) => document.querySelector('main').innerText.includes(name), `${n}.${ext}`, { timeout: 30000 });
    await page.waitForFunction(() => !/Opening|Reading/.test(document.querySelector('#status').textContent) && document.querySelector('#dl-csv').offsetParent, null, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(700);
    const rows = await csv(page);
    say(holds(rows, ...N[n]), `Filter ${ext}: ${n}`, brief(rows));
  }
}

async function match(browser, how) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${url}/match.html`);
  const open = async (side, n) => {
    await page.setInputFiles(`#picker-${side}`, file(n, 'parquet'));
    await page.waitForFunction(([s, name]) => document.querySelector(`#slot-${s}`).innerText.includes(name), [side, `${n}.parquet`], { timeout: 30000 });
    await page.waitForTimeout(1500);
  };
  const run = async (goal) => {
    await page.click(`.mx__goals label:has([value=${goal}])`);
    await page.getByLabel('Key column 1 in A').selectOption('id');
    await page.getByLabel('Key column 1 in B').selectOption('id');
    await page.click('#run', { timeout: 10000 });
    await page.waitForFunction(() => /^Matched in|rror|big/.test(document.querySelector('#status').textContent), null, { timeout: 8000 }).catch(() => {});
  };
  // "Add details" gives every row of A with B's columns, so the first `who` is A's and the last is B's.
  const sides = (rows, a, b, n) => Array.isArray(rows) && rows.length === n + 1 && rows.slice(1, 200).every((r) => r.includes(`${a}-`) && r.includes(`${b}-`) && r.indexOf(a) < r.indexOf(b));
  await open('a', 'first');
  await open('b', 'same');
  try {
    if (how === 'replace') {
      await run('lookup');
      say(sides(await csv(page), 'AAA', 'BBB', 5000), 'Match: first against same');
      await open('a', 'smaller');
      await run('lookup');
      const rows = await csv(page);
      say(sides(rows, 'CCC', 'BBB', 300), 'Match: A replaced by smaller', brief(rows));
      await open('b', 'larger');
      await run('lookup');
      const more = await csv(page);
      say(sides(more, 'CCC', 'DDD', 300), 'Match: then B replaced by larger', brief(more));
    } else if (how === 'swap') {
      await open('b', 'smaller');
      await page.click('#swap');
      await page.waitForTimeout(3000);
      await run('lookup');
      const rows = await csv(page);
      say(Array.isArray(rows) && rows.length === 301 && rows[1].indexOf('CCC') >= 0 && rows[1].indexOf('CCC') < rows[1].indexOf('AAA'), 'Match: A and B swapped', brief(rows));
    }
  } catch (e) {
    say(false, `Match: ${how}`, `${e.message.split('\n')[0]}; the page says "${await page.locator('#status').textContent()}"`);
  }
}

/** Fresh page: only the "differ" download is in play. */
async function differ(browser) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${url}/match.html`);
  await page.setInputFiles('#picker-a', file('first', 'parquet'));
  await page.setInputFiles('#picker-b', file('larger', 'parquet'));
  await page.waitForSelector('#work:not([hidden])', { timeout: 10000 });
  await page.click('.mx__goals label:has([value=reconcile])');
  await page.getByLabel('Key column 1 in A').selectOption('id');
  await page.getByLabel('Key column 1 in B').selectOption('id');
  await page.waitForTimeout(1000);
  await page.click('#run');
  await page.waitForFunction(() => /^Matched in/.test(document.querySelector('#status').textContent), null, { timeout: 10000 });
  const groups = (await page.locator('#groups').innerText()).replace(/\s+/g, ' ');
  const rows = await csv(page);
  // `amount` differs where id % 3 is 1 or 2: 3,333 of the first 5,000 ids. Names always differ if they are checked.
  const amount = Array.isArray(rows) ? rows.slice(1).filter((r) => /,"?amount"?,/.test(r)) : [];
  say(amount.length === 3333 && amount.every((r) => Number(r.split(',')[0]) % 3 !== 0), `Match: "differ" CSV (${groups})`, brief(rows));
}

(async () => {
  const browser = await browserType.launch();
  const checks = { parquet: filter, csv: filter, jsonl: filter, replace: match, swap: match, differ };
  await Promise.all(only.split(',').map((name) => checks[name](browser, name)));
  await browser.close();
  console.log(bad ? `${bad} BAD` : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
