/**
 * One browser, one dataset: opens the files in Blobsmash's engine, then runs every
 * question twice, in order. Same output as run.py: one JSON object per line.
 *
 *   node bench/engines/blobsmash.ts groupby|join <rows> <folder>
 *
 * A browser tab can run out of memory where a native process would not. When a
 * question fails, that is recorded, and the next question starts in a new browser
 * with the files opened again, so one failure doesn't hide the answers after it.
 * The failed one is also asked once more, first thing in a new browser.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import { preview } from 'vite';
import { joinNames, sci } from '#bench/generate';
import reference from '../reference.json' with { type: 'json' };
import type { Bench } from '#bench/web/main';

declare const bench: Bench;

const [task, rows, folder] = process.argv.slice(2) as ['groupby' | 'join', string, string];
const n = Number(rows);
const fingerprints = JSON.parse(process.env.FINGERPRINTS ?? 'null') as string[] | null;
const port = Number(process.env.BENCH_PORT ?? 5210);

const names = task === 'groupby' ? { x: `G1_${sci(n)}_1e2_0_0` } : joinNames(n);
const tables = Object.keys(names);
const files = Object.values(names).map((name) => join(folder, `${name}.csv`));

// Playwright is not a dependency of this repo: it is found on NODE_PATH (see README.md).
const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
const site = await preview({ configFile: join(import.meta.dirname, '..', 'vite.config.ts'), preview: { port, strictPort: true }, logLevel: 'error' });

const say = (line: object) => console.log(JSON.stringify(line));
let browser: Browser | undefined;
let page: Page;

async function start(first: boolean) {
  await browser?.close();
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.goto(`http://localhost:${port}/`);
  const boot = await page.evaluate(() => bench.boot());
  await page.setInputFiles('#files', files);
  const opened = await page.evaluate((t) => bench.open(t), tables);
  const [memory] = await page.evaluate(() => bench.memory());
  say({
    event: first ? 'loaded' : 'reloaded',
    seconds: opened.seconds,
    in_rows: opened.in_rows,
    boot_seconds: boot.seconds,
    version: boot.version,
    threads: boot.threads,
    browser: `Chromium ${browser.version()}`,
    ...memory,
  });
}

/** A tab that crashes never answers, so its evaluate() rejects through the crash event. */
function ask(sql: string, check: string, fingerprint?: string) {
  const crashed = new Promise<never>((_, reject) => {
    page.once('crash', () => reject(new Error('The browser tab crashed')));
  });
  return Promise.race([page.evaluate(([a, b, c]) => bench.ask(a!, b!, c), [sql, check, fingerprint]), crashed]);
}

const message = (error: unknown) => (error as Error).message.replace(/^page\.evaluate: (Error: )?/, '').split('\n')[0]!;

let ready = false;
let first = true;
try {
  for (const [i, q] of reference.questions[task].entries()) {
    for (const run of fingerprints ? [1] : [1, 2]) {
      if (!ready) await start(first);
      ready = true;
      first = false;
      try {
        const answer = await ask(q.sql, q.check_sql, fingerprints?.[i]);
        say({ event: 'answer', question: q.question, run, ...answer });
      } catch (error) {
        say({ event: 'failed', question: q.question, run, error: message(error) });
        // Would it have worked in a new browser, with nothing asked before it? Reported, never timed.
        await start(false);
        const alone = await ask(q.sql, q.check_sql).then(
          () => ({ worked: true }),
          (e) => ({ worked: false, error: message(e) }),
        );
        say({ event: 'alone', question: q.question, ...alone });
        ready = false;
        break;
      }
    }
  }
} finally {
  await browser?.close();
  await site.close();
}
