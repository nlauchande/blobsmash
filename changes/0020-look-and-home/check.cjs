// Checks rows 6 to 11 of spec.md in a browser, on the built site.
// npx vite preview --port 4173, then: node check.cjs http://localhost:4173 [checks, comma separated]
// SHOTS=<folder> also saves pictures of the pages.
const browserType = require('playwright')[process.env.BROWSER || 'chromium'];
const [, , url, only = 'drop,noworker,once,offline,pages,edge'] = process.argv;
const CSV = ['bank.csv', 'id,amount\n1,10.5\n2,20\n'];
const OTHER = ['erp.csv', 'id,amount\n1,10.5\n3,30\n4,40\n'];
let bad = 0;
const say = (ok, what, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : `: ${got}`}`); };

async function main() {
  const browser = await browserType.launch();
  const open = async (path, { width = 1280, height = 800, scheme = 'light', worker = true } = {}) => {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, serviceWorkers: worker ? 'allow' : 'block', deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => say(false, 'page error', e.message));
    page.on('request', (r) => { if (/^http/.test(r.url()) && !r.url().startsWith(url)) say(false, 'a request leaves the site', r.url()); });
    await page.goto(`${url}/${path}`);
    if (worker) await page.waitForFunction(() => navigator.serviceWorker.controller);
    return page;
  };
  const drop = (page, ...files) =>
    page.evaluate((files) => {
      const dataTransfer = new DataTransfer();
      for (const [name, text] of files) dataTransfer.items.add(new File([text], name));
      for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, files);
  const task = (page, name) => page.locator('.tasks a', { hasText: name });
  const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  const offered = (page) => page.locator('.tasks li:visible span').evaluateAll((all) => all.map((e) => e.firstChild.textContent).join(', '));
  const checks = {
    async drop() {
      const page = await open('');
      const tasks = async (name, done) => {
        await page.goto(`${url}/`);
        await drop(page, CSV);
        await task(page, name).click();
        await page.waitForURL((u) => !/files=|\/$/.test(u.href));
        const got = await page.locator(done).first().textContent();
        say(got.includes('bank.csv'), `drop: ${name} opens with the file`, got);
      };
      await tasks('Find rows', '#file-name:not(:empty)');
      await tasks('Match two', '#slot-a [data-name]:not(:empty)');
      await tasks('Predict', '#file-name:not(:empty)');
      await tasks('Combine', '#files li');
      await page.goto(`${url}/`);
      await drop(page, CSV, OTHER);
      await task(page, 'Match two').click();
      await page.waitForSelector('#work:not([hidden])');
      say((await page.locator('#slot-a [data-name]').textContent()) === 'erp.csv' && (await page.locator('#slot-b [data-name]').textContent()) === 'bank.csv', 'drop: two files fill both sides of Match, the bigger first', 'they do not');
      await page.goto(`${url}/`);
      const all = await offered(page);
      await drop(page, ['invoice-list.parquet', 'x']);
      await shot(page, 'home-drop');
      say(!(await offered(page)).includes('Combine') && (await page.locator('#got-text').textContent()) === 'invoice-list.parquet opens with these', 'drop: only the tasks that fit', await offered(page));
      await page.click('#got-clear');
      say((await offered(page)) === all && !(await page.locator('#got').isVisible()), 'drop: Clear brings the list back', await offered(page));
      await drop(page, ['notes.docx', 'x']);
      say((await offered(page)) === all && /can’t be opened/.test(await page.locator('#got-text').textContent()), 'drop: a file that fits nothing', await page.locator('#got-text').textContent());
      await drop(page, CSV);
      const [tab] = await Promise.all([page.context().waitForEvent('page'), task(page, 'Find rows').click({ modifiers: ['ControlOrMeta'] })]);
      say((await tab.locator('#file-name:not(:empty)').textContent()) === 'bank.csv', 'drop: it opens in a new tab too', 'it does not');
    },
    async noworker() {
      for (const [name, where] of [['Find rows', '#status'], ['Match two', '#status'], ['Predict', '#status'], ['Combine', '#status']]) {
        const page = await open('', { worker: false });
        await drop(page, CSV);
        await task(page, name).click();
        const got = await page.locator(`${where}:not(:empty)`).textContent();
        say(/Choose it again here/.test(got), `noworker: ${name} asks for the file again`, got);
      }
    },
    async once() {
      const page = await open('');
      await drop(page, CSV);
      await task(page, 'Find rows').click();
      await page.waitForSelector('#preview td');
      say(!/files=|bank/.test(page.url()), 'once: the link has no trace of the file', page.url());
      const kept = await page.evaluate(async () => {
        const names = [];
        for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) names.push(r.url);
        return { odd: names.filter((n) => /files=|bank/.test(n)), databases: (await indexedDB.databases()).length, storage: localStorage.length + sessionStorage.length };
      });
      say(JSON.stringify(kept) === '{"odd":[],"databases":0,"storage":0}', 'once: nothing is stored', JSON.stringify(kept));
      await page.reload();
      say((await page.locator('#drop').isVisible()) && (await page.locator('#status').textContent()) === '', 'once: a reload opens an empty page', 'it does not');
    },
    async offline() {
      const page = await open('');
      await drop(page, CSV);
      await task(page, 'Find rows').click();
      await page.waitForSelector('#preview td');
      await page.context().setOffline(true);
      await page.goto(`${url}/`);
      say(await page.evaluate(() => document.fonts.load('700 20px Gabarito').then((f) => f.length === 1)), 'offline: the heading font loads', 'it does not');
      await drop(page, CSV);
      await task(page, 'Find rows').click();
      say(await page.waitForSelector('#preview td').then(() => true, () => false), 'offline: Find rows opens a dropped file', 'it does not');
    },
    async pages() {
      for (const scheme of ['light', 'dark']) {
        for (const width of [1280, 390]) {
          const page = await open('', { scheme, width, height: width === 390 ? 844 : 800, worker: false });
          for (const path of ['', 'filter.html', 'match.html', 'combine.html', 'learn.html']) {
            await page.goto(`${url}/${path}`);
            await page.evaluate(() => document.fonts.ready);
            const got = await page.evaluate(() => [document.documentElement.scrollWidth, document.fonts.check('800 20px Gabarito'), getComputedStyle(document.querySelector('h1')).fontFamily.startsWith('Gabarito')].join());
            say(got === `${width},true,true`, `pages: ${path || 'home'}, ${scheme}, ${width} px`, got);
            await shot(page, `${path.replace('.html', '') || 'home'}-${scheme}-${width}`);
          }
          await page.close();
        }
      }
    },
    async edge() {
      const page = await open('match.html', { worker: false });
      const csv = ([name, text]) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
      await page.setInputFiles('#picker-a', csv(CSV));
      await page.setInputFiles('#picker-b', csv(OTHER));
      await page.waitForSelector('#work:not([hidden])');
      await page.click('.mx__goals label:has([value=reconcile])');
      await page.click('#run');
      await page.waitForSelector('#circles svg');
      const look = (selector) => page.locator(selector).evaluate((e) => { const s = getComputedStyle(e); return [s.stroke, parseFloat(s.strokeWidth) >= 2].join(); });
      say((await look('.mx__circle-both')) === 'rgb(243, 243, 249),true', 'edge: the circles of Match', await look('.mx__circle-both'));
      await page.goto(`${url}/`);
      say((await look('.tasks a[href*=match] .tasks__picture path')) === 'rgb(255, 255, 255),true', 'edge: the Match picture', await look('.tasks a[href*=match] .tasks__picture path'));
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
