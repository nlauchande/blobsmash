// What every check shares: a site to talk to, a page that records trouble, and the rule for known breaks.
import { test as base, expect } from '@playwright/test';
import { KNOWN } from './known.mjs';
import { Site } from './site.mjs';

export { expect };

const PORT = Number(process.env.CHECKS_PORT ?? 5213);

export const test = base.extend({
  site: async ({}, use, info) => {
    const site = new Site(PORT + info.parallelIndex);
    await site.up();
    await use(site);
    await site.down();
  },
  baseURL: async ({ site }, use) => use(site.url),
  /** Everything that went wrong on the page: console errors, uncaught errors, CSP reports, other sites. */
  trouble: async ({ context, site }, use) => {
    const trouble = [];
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) =>
        console.error(`CSP blocked ${e.violatedDirective}: ${e.blockedURI}`),
      );
    });
    context.on('console', (message) => {
      if (message.type() === 'error') trouble.push(`console: ${message.text()}`);
    });
    context.on('weberror', (error) => trouble.push(`uncaught: ${error.error()}`));
    context.on('request', (request) => {
      if (/^(https?|wss?):/.test(request.url()) && !request.url().startsWith(site.url)) trouble.push(`other site: ${request.url()}`);
    });
    await use(trouble);
  },
});

/**
 * One line of the report. `id` is `tool/name` and must be unique.
 *
 * - `limits`: browsers whose Playwright build can't do this at all, with the reason. Those cells are
 *   reported as "not testable", never as a pass.
 * - A break listed in known.mjs must fail, and with the error recorded there. If it passes the check
 *   turns red, so the entry gets removed; if it fails some other way that is red too.
 */
export function check(id, title, run, { limits = {}, timeout } = {}) {
  test(title, { annotation: { type: 'id', description: id } }, async ({ page, context, site, trouble, browserName, browser }, info) => {
    if (timeout) test.setTimeout(timeout);
    const limit = limits[browserName];
    if (limit) {
      info.annotations.push({ type: 'limit', description: limit });
      return;
    }
    const known = KNOWN.find((k) => k.check === id && k.browsers.includes(browserName));
    const note = (text) => info.annotations.push({ type: 'note', description: text });
    try {
      await run({ page, context, site, trouble, browserName, browser, note });
    } catch (error) {
      const message = String(error?.message ?? error).replace(/\u001b\[[\d;]*m/g, '');
      if (known && known.error.test(message)) {
        info.annotations.push({ type: 'known', description: known.id }, { type: 'error', description: message.slice(0, 600) });
        return;
      }
      if (trouble.length) error.message += `\nPage trouble: ${trouble.join('\n')}`;
      throw error;
    }
    if (known) throw new Error(`Known break "${known.id}" no longer happens in ${browserName}. Remove it from lib/known.mjs.`);
  });
}
