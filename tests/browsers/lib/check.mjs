// What every check shares: a site to talk to, a page that records trouble, and the rule for known breaks.
import { test as base, expect } from '@playwright/test';
import { COLUMNS } from './columns.mjs';
import { KNOWN, verdict } from './known.mjs';
import { Site } from './site.mjs';

export { expect };

const PORT = Number(process.env.CHECKS_PORT ?? 5213);
const COLUMN = process.env.CHECKS_COLUMN ?? '';
const known = KNOWN.filter((k) => k.columns.includes(COLUMN));

const test = base.extend({
  site: async ({}, use, info) => {
    const site = new Site(PORT + info.parallelIndex, COLUMNS[COLUMN]?.standIn);
    await site.up();
    await use(site);
    await site.down();
  },
  baseURL: async ({ site }, use) => use(site.url),
  /** Everything that went wrong on the page: console errors, uncaught errors, CSP reports, other sites. */
  trouble: async ({ context, site }, use) => {
    const trouble = [];
    const add = (line) => {
      if (!known.some((k) => k.trouble?.test(line))) trouble.push(line);
    };
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP blocked ${e.violatedDirective}: ${e.blockedURI}`));
    });
    context.on('console', (message) => message.type() === 'error' && add(`console: ${message.text()}`));
    context.on('weberror', (error) => add(`uncaught: ${error.error()}`));
    context.on('request', (request) => {
      if (/^(https?|wss?):/.test(request.url()) && !request.url().startsWith(site.url)) add(`other site: ${request.url()}`);
    });
    await use(trouble);
  },
});

/**
 * One line of the report. `id` is `tool/name` and must be unique.
 *
 * - `limits`: columns whose Playwright build can't do this at all, with the reason. Those cells are
 *   reported as "not testable", never as a pass.
 * - A break listed in known.mjs must fail, and with the error recorded there. If it passes, the check
 *   turns red so the entry gets removed; if it fails some other way, that is red too.
 */
export function check(id, title, run, { limits = {}, timeout } = {}) {
  if (process.env.CHECKS_KNOWN && !KNOWN.some((k) => k.checks.includes(id))) return;
  test(title, { annotation: { type: 'id', description: id } }, async ({ page, context, site, trouble, browserName, browser, playwright }, info) => {
    if (timeout) test.setTimeout(timeout);
    const record = (type, description) => info.annotations.push({ type, description });
    record('version', browser.version());
    if (limits[COLUMN]) return record('limit', limits[COLUMN]);
    const expected = known.find((k) => k.checks.includes(id));
    try {
      await run({ page, context, site, trouble, browserName, playwright, note: (text) => record('note', text) });
    } catch (error) {
      const message = String(error?.message ?? error).replace(/\u001b\[[\d;]*m/g, '');
      if (verdict(expected, message) === 'known break') {
        record('known', expected.id);
        record('error', message.slice(0, 600));
        return;
      }
      if (trouble.length) error.message += `\nPage trouble: ${trouble.join('\n')}`;
      throw error;
    }
    if (verdict(expected) === 'fixed') throw new Error(`Known break "${expected.id}" no longer happens in ${COLUMN}. Take it out of lib/known.mjs.`);
  });
}
