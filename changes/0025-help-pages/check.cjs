// Checks rows 7 to 10 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [examples,offline,pages]
// SHOTS=<folder> also saves pictures of the help pages.
const { chromium } = require('playwright');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const [, , url, only = 'examples,offline,pages'] = process.argv;
const HELP = join(__dirname, '..', '..', 'docs', 'help');
const sample = (name) => join(HELP, 'samples', `${name}.csv`);
const guide = (name) => readFileSync(join(HELP, `${name}.md`), 'utf8').replace(/\*\*/g, '');
let bad = 0;
const say = (ok, what, got = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };
/** The page shows `shown`, and the guide says `told`. */
const same = (name, page, shown, told = shown) => {
  const flat = page.replace(/\s+/g, ' ');
  say(flat.includes(shown), `${name}: the site shows “${shown}”`, flat.slice(0, 200));
  say(guide(name).includes(told), `${name}: the guide says “${told}”`, 'not in the guide');
};
const PAGES = readdirSync(HELP).filter((f) => f.endsWith('.md')).map((f) => (f === 'README.md' ? 'help.html' : `help-${f.replace('.md', '.html')}`));

async function main() {
  const browser = await chromium.launch();
  const open = async (options = {}) => {
    const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 1280, height: 900 }, ...options });
    context.setDefaultTimeout(20000);
    const page = await context.newPage();
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    page.on('request', (r) => { if (/^http/.test(r.url()) && !r.url().startsWith(url)) say(false, 'a request leaves the site', r.url()); });
    return page;
  };
  const two = async (page, a, b, goal) => {
    await page.goto(`${url}/match.html`);
    await page.setInputFiles('#picker-a', sample(a));
    await page.waitForSelector('#slot-a [data-filled]:not([hidden])');
    await page.setInputFiles('#picker-b', sample(b));
    await page.waitForSelector('#work:not([hidden])');
    if (goal) await page.check(`input[value=${goal}]`, { force: true });
  };
  const match = async (page) => { await page.click('#run'); await page.waitForSelector('#result:not([hidden])'); };
  const shows = (page, selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s).innerText.includes(t), [selector, text]);
  const rule = (page, n) => page.locator(`#rules li:nth-child(${n}) :is(select, input)`);

  const examples = [
    async (page) => {
      await page.goto(`${url}/filter.html`);
      await page.setInputFiles('#picker', sample('orders'));
      await page.waitForSelector('#work:not([hidden])');
      await rule(page, 1).nth(0).selectOption('status');
      await rule(page, 1).nth(1).selectOption({ label: 'is' });
      await rule(page, 1).nth(2).fill('unpaid');
      await shows(page, '#count', '30 of');
      same('find-rows', await page.innerText('#count'), '30 of 300 rows match');
      same('README', await page.innerText('#count'), '30 of 300 rows match');
      await page.click('#add');
      await rule(page, 2).nth(0).selectOption('amount');
      await rule(page, 2).nth(1).selectOption({ label: '≥' });
      await rule(page, 2).nth(2).fill('1000');
      await shows(page, '#count', '13 of');
      same('find-rows', await page.innerText('#count'), '13 of 300', '13 rows');
      await page.selectOption('#match', 'any');
      await shows(page, '#count', '128 of');
      same('find-rows', await page.innerText('#count'), '128 of 300', '128 rows');
    },
    async (page) => {
      await two(page, 'orders', 'customers');
      await page.locator('#keys select').nth(0).selectOption('customer');
      await page.locator('#keys select').nth(1).selectOption('customer_id');
      await shows(page, '#match-count', '294');
      same('match-two-files', await page.innerText('#match-count'), '294 of 300 rows in A (98%) find a match in B.');
      await match(page);
      same('match-two-files', await page.innerText('#groups'), '6 not found', 'Six of them');
    },
    async (page) => {
      await two(page, 'customers', 'newsletter', 'compare');
      say((await page.locator('#keys select').nth(0).inputValue()) === 'email', 'match-two-files: email is chosen already');
      await match(page);
      const circles = (await page.innerText('#groups')).replace(/\s+/g, ' ');
      for (const [shown, told] of [['Only in A 25', '25 customers'], ['In both 35', '35 who do'], ['Only in B 10', '10 readers']]) same('match-two-files', circles, shown, told);
    },
    async (page) => {
      await two(page, 'invoices', 'bank', 'reconcile');
      const setup = await page.locator('#keys select, #checks select, #checks input').evaluateAll((all) => all.map((e) => e.value).join(' '));
      say(setup === 'invoice reference amount amount 0.01 date date 0', 'match-two-files: invoice, reference and the checks are chosen already', setup);
      await match(page);
      same('match-two-files', await page.innerText('#gap'), 'B is lower than A by 9,929.79');
      same('match-two-files', await page.innerText('#gap'), '3 rows are only in A');
      const groups = await page.innerText('#groups');
      for (const [name, n] of [['Different amount', 2], ['Different date', 1], ['Only in A', 3], ['Only in B', 1], ['Agree', 74]]) same('match-two-files', groups, `${name} ${n}`, `${name} (${n})`);
    },
    async (page) => {
      await page.goto(`${url}/combine.html#csv`);
      await page.setInputFiles('#picker', ['jan', 'feb', 'mar'].map((m) => sample(`sales-${m}`)));
      await shows(page, '#merge', '3 CSVs');
      same('combine-files', await page.innerText('#merge'), 'Combine 3 CSVs & download');
      await page.click('#merge');
      await shows(page, '#status', '60 rows');
      same('combine-files', await page.innerText('#status'), '60 rows');
    },
    async (page) => {
      await page.goto(`${url}/learn.html`);
      await page.setInputFiles('#picker', sample('members-last-year'));
      await page.waitForSelector('#work:not([hidden])');
      await page.selectOption('#target', 'renewed');
      await page.waitForFunction(() => !document.querySelector('#train').disabled);
      await page.click('#train');
      await page.waitForSelector('#result:not([hidden])');
      const result = (await page.innerText('#result')).replace(/[“”]/g, '"');
      same('predict-a-column', result, 'Right 83% of the time');
      same('predict-a-column', result, 'on 160 rows it had never seen. Always guessing "true" would be right 68% of the time.');
      same('predict-a-column', result, '89%', '89% of the members who renewed');
      same('predict-a-column', result, '68.6%', '69% of those who left');
      await page.setInputFiles('#apply-picker', sample('members-this-year'));
      await page.waitForSelector('#filled:not([hidden])');
      same('predict-a-column', await page.innerText('#apply-status'), '120 rows', '120 members');
    },
    async (page) => {
      await page.goto(`${url}/odd.html`);
      await page.setInputFiles('#picker', sample('expenses'));
      await page.waitForSelector('#result:not([hidden])');
      const result = (await page.innerText('#result')).replace(/[“”]/g, '"');
      for (const text of ['1 of 600 rows stands out', '"amount" is 4315.6. Rows like this are usually around 440.6.', '"category" is "Fuel". Rows like this usually say "Electricity".', 'These 100 rows']) same('find-odd-rows', result, text);
    },
  ];

  const checks = {
    examples: () => Promise.all(examples.map(async (run) => { const page = await open(); await run(page).catch((e) => say(false, 'example', e.message)); await page.context().close(); })),
    async offline() {
      const page = await open();
      await page.goto(`${url}/`);
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await page.context().setOffline(true);
      for (const name of PAGES) {
        const response = await page.goto(`${url}/${name}`);
        const title = await page.innerText('h1');
        say(response.ok() && title !== 'What do you need to do?', `${name} opens offline`, title);
        const broken = await page.evaluate(async () => {
          const wanted = [...document.querySelectorAll('a[download]')].map((a) => a.href).concat([...document.querySelectorAll('video')].map((v) => v.poster));
          const got = await Promise.all(wanted.map((u) => fetch(u).then((r) => r.ok && !/html/.test(r.headers.get('content-type')), () => false)));
          return wanted.filter((_, i) => !got[i]);
        });
        say(!broken.length, `${name}: samples and still pictures open offline`, broken.join(' '));
      }
      await page.goto(`${url}/help-find-rows.html`);
      await page.evaluate(() => void document.querySelector('video').play().catch(() => {}));
      await shows(page, 'figcaption', 'needs a connection');
      say(true, 'a clip that can’t load says so');
      await page.context().close();
    },
    async pages() {
      for (const [look, options] of [['light', {}], ['dark', { colorScheme: 'dark' }], ['phone', { viewport: { width: 390, height: 800 } }]]) {
        const page = await open({ serviceWorkers: 'block', ...options });
        const clips = [];
        page.on('request', (r) => { if (r.url().endsWith('.mp4')) clips.push(r.url()); });
        for (const name of [...PAGES, 'index.html', 'filter.html', 'match.html']) {
          await page.goto(`${url}/${name}`, { waitUntil: 'networkidle' });
          const [wide, csp] = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? '']);
          say(wide <= 0, `${name}, ${look}: nothing scrolls sideways`, `${wide} px`);
          say(csp.includes("connect-src 'self'"), `${name}, ${look}: has the security policy`, csp);
          if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name.replace('.html', '')}-${look}.png`), fullPage: name.startsWith('help') });
        }
        say(!clips.length, `${look}: no clip is loaded before play`, clips.join(' '));
        if (look === 'light') {
          await page.goto(`${url}/help-find-rows.html`);
          await page.evaluate(() => document.querySelector('video').play());
          await page.waitForFunction(() => document.querySelector('video').currentTime > 0.2);
          say(true, 'a clip plays');
          const [file] = await Promise.all([page.waitForEvent('download'), page.click('a[download]')]);
          say(file.suggestedFilename() === 'orders.csv', 'a sample file downloads', file.suggestedFilename());
        }
        await page.context().close();
      }
    },
  };
  await Promise.all(only.split(',').map((name) => checks[name]().catch((e) => say(false, name, e.message))));
  await browser.close();
  console.log(bad ? `${bad} BAD` : 'All good');
  process.exitCode = bad ? 1 : 0;
}
main();
