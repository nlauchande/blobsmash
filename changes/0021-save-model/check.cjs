// Checks rows 8 to 11 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173
// SHOTS=<folder> also saves pictures.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const [, , url] = process.argv;
const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const TOWNS = ['Durban', 'Paarl', '<b>Beira</b>'];
const row = (i) => `${20 + ((i * 7) % 50)},${TOWNS[i % 3]},${i % 11 ? (i * 13) % 100 : ''},2026-${String(1 + (i % 12)).padStart(2, '0')}-15`;
const left = (i) => ((i * 7) % 50 > 25) !== (i % 3 === 1) ? 'yes' : 'no';
const N = 600;
const TRAIN = file('customers.csv', ['age,town,spend,joined,left', ...Array.from({ length: N }, (_, i) => `${row(i)},${left(i)}`)].join('\n'));
const OTHER = file('new.csv', ['age,town,spend,joined', ...Array.from({ length: 200 }, (_, i) => row(i * 3 + 1)), '44,Maputo,5,2026-01-01'].join('\n'));
const SHORT = file('short.csv', ['age,town,joined', '30,Durban,2026-01-15'].join('\n'));
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function main() {
  const browser = await chromium.launch();
  const asked = [];
  const context = async (options = {}) => {
    const c = await browser.newContext({ locale: 'en-GB', viewport: { width: 1100, height: 900 }, ...options });
    c.setDefaultTimeout(20000);
    c.on('request', (r) => asked.push(r.url()));
    return c;
  };
  const open = async (c) => {
    const page = await c.newPage();
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    await page.goto(`${url}/learn.html`);
    return page;
  };
  const got = async (page, selector) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
    return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
  };
  const train = async (page) => {
    await page.setInputFiles('#picker', TRAIN);
    await page.selectOption('#target', 'left');
    await page.click('#train:not([disabled])');
    await page.waitForSelector('#result:not([hidden])');
  };
  const fill = async (page, f = OTHER) => {
    await page.setInputFiles('#apply-picker', f);
    await page.waitForSelector('#filled:not([hidden])');
    return (await got(page, '#dl-csv')).text;
  };
  const load = async (page, text, name = 'left-model.blobsmash') => page.setInputFiles('#model-picker', { name, mimeType: '', buffer: Buffer.from(text) });
  const text = (page, selector) => page.textContent(selector);
  const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  const sideways = async (page, what) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    say(over <= 0, `looks: ${what} does not scroll sideways`, over);
  };

  // 8. Saved in one tab, opened in another.
  const first = await open(await context());
  await train(first);
  const headline = await text(first, '#headline');
  say(/no rows/.test(await text(first, '#model-holds')) && /Durban, Paarl|Paarl, Durban|Durban/.test(await text(first, '#model-values-list')), 'roundtrip: the values inside are listed before saving', await text(first, '#model-values-list'));
  const model = await got(first, '#save-model');
  say(model.name === 'left-model.blobsmash', 'roundtrip: the file name', model.name);
  const before = await fill(first);
  const second = await open(await context());
  await load(second, model.text);
  await second.waitForSelector('#opened:not([hidden])');
  say((await text(second, '#opened-headline')) === headline, 'roundtrip: the same score is shown', await text(second, '#opened-headline'));
  say(/Trained on \d+ \w+ \d{4} on \d+ rows of customers\.csv/.test(await text(second, '#opened-when')), 'roundtrip: when and on what it was trained', await text(second, '#opened-when'));
  say(!(await second.locator('#file-card, #target-card, #result, #keep').evaluateAll((all) => all.some((e) => e.offsetParent))), 'roundtrip: nothing about training shows');
  const after = await fill(second);
  say(before === after && after.split('\n').length > 200, 'roundtrip: the download is the same, byte for byte', `${before.length} and ${after.length}`);

  // 9. A file that lacks a column, and files that are not models.
  await second.setInputFiles('#apply-picker', SHORT);
  await second.waitForFunction(() => /has no column “spend”/.test(document.querySelector('#apply-status').textContent));
  say(true, 'missing: the message names the column');
  for (const [what, broken] of [['cut short', model.text.slice(0, -50)], ['not a model', '{"a":1}'], ['edited', model.text.replace('"kind":"', '"kind":"x')]]) {
    await load(second, broken);
    await second.waitForFunction(() => /isn’t a model file, or it is damaged/.test(document.querySelector('#status').textContent));
    say(await second.isVisible('#drop') && !(await second.isVisible('#work')), `refused: ${what}, back on the first screen`);
  }
  await load(second, model.text.replace('"version":1', '"version":2'));
  await second.waitForFunction(() => /newer version/.test(document.querySelector('#status').textContent));
  await load(second, model.text);
  await second.waitForSelector('#opened:not([hidden])');
  await second.click('#learn-instead');
  say(await second.isVisible('#choose') && !(await second.isVisible('#opened')), 'starting afresh shows the first screen');
  await train(second);
  say((await text(second, '#headline')) === headline, 'and training works again, with the same score');
  await second.evaluate((t) => {
    const data = new DataTransfer();
    data.items.add(new File([t], 'x.BLOBSMASH'));
    document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
  }, model.text);
  await second.waitForSelector('#opened:not([hidden])');
  say(!(await second.isVisible('#file-card')), 'a model dropped on the page replaces what was there');
  say(!(await second.locator('main b', { hasText: 'Beira' }).count()), 'names from a file are shown as text');

  // 10. Offline after one use.
  const c = await context();
  const third = await open(c);
  await train(third);
  await fill(third);
  await third.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (k) => !!(await (await caches.open(k)).match(new URL('./learn.html', location.href)))))).some(Boolean));
  await c.setOffline(true);
  await third.reload();
  await load(third, model.text);
  await third.waitForSelector('#opened:not([hidden])');
  say((await fill(third)) === before, 'offline: a saved model opens and fills in a file');
  await third.click('#learn-instead');
  await train(third);
  say((await got(third, '#save-model')).text === model.text, 'offline: saving gives the same file');
  say(asked.every((u) => /^(blob:|data:)/.test(u) || u.startsWith(url)), 'no request left the site', asked.find((u) => !u.startsWith(url)));

  // 11. Looks.
  for (const [what, options] of [['light', {}], ['dark', { colorScheme: 'dark' }], ['phone', { viewport: { width: 390, height: 844 } }]]) {
    const page = await open(await context(options));
    await sideways(page, `${what}, first screen`);
    await shot(page, `first-${what}`);
    await train(page);
    await page.click('#model-values summary');
    await sideways(page, `${what}, save card`);
    await shot(page, `save-${what}`);
    await load(page, model.text);
    await page.waitForSelector('#opened:not([hidden])');
    await sideways(page, `${what}, opened`);
    await shot(page, `opened-${what}`);
  }
  await browser.close();
}
main().catch((e) => say(false, 'stopped', e.message)).finally(() => { console.log(bad ? `${bad} failed` : 'all ok'); process.exit(bad ? 1 : 0); });
