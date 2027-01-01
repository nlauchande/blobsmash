// Records the help clips from the built site and the sample files, into public/help/.
// npx vite preview --port 4173, then: node clips.mjs http://localhost:4173 [clip names]. Needs Playwright and ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , url, ...only] = process.argv;
const ROOT = join(import.meta.dirname, '..', '..');
const sample = (name) => join(ROOT, 'docs', 'help', 'samples', `${name}.csv`);
const OUT = join(ROOT, 'public', 'help');
mkdirSync(OUT, { recursive: true });

/** What each clip shows. `say` is the line at the bottom, `at` moves the pointer, `click` also clicks, `still` picks the still picture. */
const CLIPS = {
  'find-rows': ['filter.html', 'Which large orders are still unpaid?', async (d) => {
    await d.say('Open your file');
    await d.at('#choose');
    await d.add('#picker', 'orders', '#work');
    await d.say('Pick a column, a condition and a value');
    const rule = (n, i) => `#rules li:nth-child(${n}) :is(select, input) >> nth=${i}`;
    await d.pick(rule(1, 0), 'status');
    await d.pick(rule(1, 1), { label: 'is' });
    await d.type(rule(1, 2), 'unpaid');
    await d.say('30 of 300 orders are unpaid');
    await d.at('#count', 1600);
    await d.say('Add another condition: 1000 or more');
    await d.click('#add');
    await d.pick(rule(2, 0), 'amount');
    await d.pick(rule(2, 1), { label: '≥' });
    await d.type(rule(2, 2), '1000');
    await d.say('13 rows match. Download just those');
    await d.at('#count', 1400);
    d.still();
    await d.at('#dl-csv', 2000);
  }],
  'add-details': ['match.html', 'Add customer names to a list of orders', async (d) => {
    await d.two('orders', 'customers', 'Add the orders, then the customers');
    await d.say('Choose the column the two files share');
    await d.pick('#keys select >> nth=0', 'customer');
    await d.pick('#keys select >> nth=1', 'customer_id');
    await d.say('294 of 300 orders find their customer');
    await d.at('#match-count', 1900);
    await d.say('Keep the columns you want');
    await d.at('#bring', 1300);
    await d.say('Click Match files');
    await d.click('#run', '#result');
    await d.say('294 orders now show the customer’s name and city');
    await d.at('#preview', 2300);
    d.still();
    await d.say('Download the new file. Your originals don’t change.');
    await d.at('#dl-csv', 2200);
  }],
  'compare-two-lists': ['match.html', 'Which customers don’t get the newsletter?', async (d) => {
    await d.two('customers', 'newsletter', 'Add your customers, then the newsletter list');
    await d.say('Choose Compare two lists');
    await d.goal('compare');
    await d.say('The email columns are already chosen');
    await d.at('#keys', 1500);
    await d.say('Click Match files');
    await d.click('#run', '#result');
    await d.say('25 customers don’t get the newsletter');
    await d.at('#circles', 2400);
    d.still();
    await d.say('Click a group to see its rows');
    await d.click('#groups button:has-text("Only in A")');
    await d.wait(1600);
    await d.say('Download that group');
    await d.at('#dl-csv', 2000);
  }],
  reconcile: ['match.html', 'Do your invoices match the bank?', async (d) => {
    await d.two('invoices', 'bank', 'Add your invoices, then the bank statement');
    await d.say('Choose Reconcile');
    await d.goal('reconcile');
    await d.say('It pairs invoice numbers with bank references');
    await d.at('#match-count', 1500);
    await d.say('and checks that amounts and dates agree');
    await d.at('#checks', 1500);
    await d.say('Click Match files');
    await d.click('#run', '#result');
    await d.say('The bank is 9,929.79 short, mainly 3 unpaid invoices');
    await d.at('#gap b', 2800);
    d.still();
    await d.say('Click a group to see its rows');
    await d.click('#groups button:has-text("Only in A")');
    await d.wait(1700);
    await d.say('Download a report. Nothing was uploaded.');
    await d.at('#dl-xlsx', 2200);
  }],
  'combine-files': ['combine.html', 'Turn three months of sales into one file', async (d) => {
    await d.say('Choose what to combine');
    await d.click('label[data-kind="csv"]');
    await d.say('Add the files together');
    await d.at('#choose');
    await d.add('#picker', ['sales-jan', 'sales-feb', 'sales-mar'], '#queue');
    await d.say('They are listed by name. Move January to the top');
    await d.wait(900);
    await d.click('[data-action="up"] >> nth=1');
    await d.wait(1500);
    d.still();
    await d.say('Name the file, then combine');
    await d.type('#filename', 'sales-q1');
    await d.click('#merge');
    await d.say('60 rows in one file, with the columns lined up by name');
    await d.at('#status', 3000);
  }],
  'predict-a-column': ['learn.html', 'Which gym members will renew?', async (d) => {
    await d.say('Open last year’s members, where you know the answer');
    await d.at('#choose');
    await d.add('#picker', 'members-last-year', '#work');
    await d.say('Choose the column to predict');
    await d.pick('#target', 'renewed');
    await d.wait(700);
    await d.say('It learns from the other columns, on your device');
    await d.click('#train', '#result');
    await d.say('Right 83% of the time. Always guessing “true” gets 68%');
    await d.at('#compared', 2800);
    d.still();
    await d.say('Now open this year’s members');
    await d.at('#apply-choose');
    await d.add('#apply-picker', 'members-this-year', '#filled');
    await d.say('Each one gets a guess, and how sure it is');
    await d.at('#preview', 2400);
    await d.say('Download the result');
    await d.at('#dl-csv', 1800);
  }],
  'find-odd-rows': ['odd.html', 'Is anything wrong in this list of expenses?', async (d) => {
    await d.say('Open your file. The check starts by itself');
    await d.at('#choose');
    await d.add('#picker', 'expenses', '#result');
    await d.say('The oddest rows come first, each with a reason');
    await d.at('#headline', 1500);
    await d.say('4315.60 at Fresh Market, where about 440 is usual');
    await d.at('#preview tbody tr:nth-child(1) td:nth-child(2)', 2600);
    d.still();
    await d.say('and an electricity bill filed under fuel');
    await d.at('#preview tbody tr:nth-child(2) td:nth-child(2)', 2400);
    await d.say('Odd isn’t always wrong: you decide. Download the list');
    await d.at('#dl-csv', 2400);
  }],
};

/** The pointer and the line at the bottom, on top of the page. */
const overlay = (first) =>
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      #clip-pointer { position: fixed; z-index: 99999; left: 0; top: 0; transform: translate(900px, 600px); transition: transform .55s cubic-bezier(.4, 0, .2, 1); pointer-events: none; filter: drop-shadow(0 2px 3px #0005) }
      #clip-pointer svg { transition: transform .12s } #clip-pointer.down svg { transform: scale(.8) }
      #clip-line { position: fixed; z-index: 99998; inset: auto 0 0; padding: 16px 40px; background: #15141b; color: #fff; font: 600 24px/1.3 Gabarito, sans-serif; text-align: center }
      body { padding-bottom: 70px }`;
    const pointer = Object.assign(document.createElement('div'), { id: 'clip-pointer' });
    pointer.innerHTML = '<svg width="26" height="33" viewBox="0 0 22 28"><path d="M2 2l0 21 5.5-5 3.8 8.3 3.4-1.5-3.8-8.2 7.6-.3z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.head.append(style);
    document.body.append(pointer, Object.assign(document.createElement('div'), { id: 'clip-line', textContent: first }));
  });

async function record(name, [path, first, steps]) {
  const frames = mkdtempSync(join(tmpdir(), 'clip-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: 'en-GB', colorScheme: 'light' });
  await context.addInitScript(overlay, first);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const wait = (ms) => page.waitForTimeout(ms);
  const shots = [];
  let still = 0;
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(frames, `${String(shots.length).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    shots.push({ file, at: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const d = {
    wait,
    still: () => (still = shots.length - 1),
    say: (text) => page.evaluate((t) => void (document.getElementById('clip-line').textContent = t), text),
    async at(selector, rest = 0) {
      const target = page.locator(selector).first();
      const moved = await target.evaluate((e) => {
        const box = e.getBoundingClientRect();
        const off = box.top < 20 || Math.min(box.bottom, box.top + 120) > 630;
        if (off) scrollBy({ top: box.top - 300, behavior: 'smooth' });
        return off;
      });
      if (moved) await wait(550);
      const box = await target.boundingBox();
      await page.evaluate(([x, y]) => void (document.getElementById('clip-pointer').style.transform = `translate(${x}px, ${y}px)`), [box.x + Math.min(box.width / 2, 160), box.y + Math.min(box.height * 0.7, 60)]);
      await wait(600 + rest);
    },
    async press() {
      await page.evaluate(() => {
        const pointer = document.getElementById('clip-pointer');
        pointer.classList.add('down');
        setTimeout(() => pointer.classList.remove('down'), 160);
      });
      await wait(150);
    },
    async click(selector, until) {
      await d.at(selector);
      await d.press();
      await page.locator(selector).first().click();
      if (until) await page.waitForSelector(`${until}:not([hidden])`);
      await wait(300);
    },
    async add(picker, names, until) {
      await d.press();
      await page.setInputFiles(picker, [names].flat().map(sample));
      await page.waitForSelector(`${until}:not([hidden])`);
      await wait(700);
    },
    async pick(selector, value) {
      await d.at(selector);
      await d.press();
      await page.locator(selector).selectOption(value);
      await wait(350);
    },
    async type(selector, text) {
      await d.at(selector);
      await page.locator(selector).fill('');
      await page.locator(selector).pressSequentially(text, { delay: 90 });
      await wait(500);
    },
    async two(a, b, line) {
      await d.say(line);
      await d.at('#slot-a [data-choose]');
      await d.add('#picker-a', a, '#slot-a [data-filled]');
      await d.at('#slot-b [data-choose]');
      await d.add('#picker-b', b, '#work');
    },
    async goal(value) {
      await d.at(`input[value=${value}] + span`);
      await d.press();
      await page.check(`input[value=${value}]`, { force: true });
      await wait(700);
    },
  };
  await page.goto(`${url}/${path}`, { waitUntil: 'networkidle' });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080 });
  await wait(1600);
  await steps(d);
  await cdp.send('Page.stopScreencast');
  await browser.close();

  const list = shots.map(({ file, at }, i) => `file '${file}'\nduration ${Math.max(0.01, (shots[i + 1]?.at ?? at + 1.5) - at).toFixed(3)}\n`).join('') + `file '${shots.at(-1).file}'\n`;
  writeFileSync(join(frames, 'list.txt'), list);
  const clip = join(OUT, `${name}.mp4`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', 'scale=1280:720:flags=lanczos,fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '25', '-preset', 'slow', '-movflags', '+faststart', clip]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', shots[still].file, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '5', join(OUT, `${name}.jpg`)]);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clip]));
  rmSync(frames, { recursive: true });
  const size = statSync(clip).size;
  const ok = seconds <= 35 && size <= 1024 ** 2;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${name}: ${seconds.toFixed(1)} s, ${Math.round(size / 1024)} KB`);
  if (!ok) process.exitCode = 1;
}

for (const [name, clip] of Object.entries(CLIPS)) if (!only.length || only.includes(name)) await record(name, clip);
