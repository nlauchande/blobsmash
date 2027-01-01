/**
 * Turns the guides in docs/help/ into pages of the site, when the site is built (and by the dev
 * server). The Markdown files are the only source: README.md becomes help.html, find-rows.md
 * becomes help-find-rows.html. Visitors get plain HTML; the Markdown reader stays here.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Marked, type Tokens } from 'marked';
import type { Plugin } from 'vite';

export interface HelpPage {
  file: string;
  title: string;
  html: string;
}

const ROOT = join(import.meta.dirname, '..');
const START = 'README.md';
const SITE = 'https://blobsmash.com/';

/** The clips, in public/help/. Each is shown under the heading of its guide with this id, or under the title. */
const CLIPS: Record<string, { clip: string; under?: string; shows: string }[]> = {
  'find-rows.md': [{ clip: 'find-rows', shows: 'finding the large unpaid orders' }],
  'match-two-files.md': [
    { clip: 'add-details', under: 'add-details-from-another-file', shows: 'adding customer names to orders' },
    { clip: 'compare-two-lists', under: 'compare-two-lists', shows: 'finding customers who don’t get the newsletter' },
    { clip: 'reconcile', under: 'reconcile-two-files', shows: 'checking invoices against a bank statement' },
  ],
  'combine-files.md': [{ clip: 'combine-files', shows: 'combining three months of sales' }],
  'predict-a-column.md': [{ clip: 'predict-a-column', shows: 'predicting who will renew' }],
  'find-odd-rows.md': [{ clip: 'find-odd-rows', shows: 'finding two mistakes in a list of expenses' }],
};

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** GitHub's rule for heading ids, so a link works there and here. */
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .replace(/ /g, '-');

const pageOf = (guide: string) => (guide === START ? 'help.html' : `help-${guide.replace(/\.md$/, '.html')}`);

const plain = (tokens: Tokens.Generic[]): string => tokens.map((t) => (t.tokens ? plain(t.tokens) : String(t.text ?? t.raw))).join('');

interface Guide {
  name: string;
  title: string;
  tokens: Tokens.Generic[];
  ids: Set<string>;
}

function readGuide(dir: string, name: string): Guide {
  const tokens = new Marked().lexer(readFileSync(join(dir, name), 'utf8')) as Tokens.Generic[];
  const headings = tokens.filter((t) => t.type === 'heading');
  const titles = headings.filter((t) => t.depth === 1);
  if (titles.length !== 1) throw new Error(`docs/help/${name}: a guide needs exactly one title (a line starting with “# ”), and this has ${titles.length}.`);
  return { name, title: plain(titles[0]!.tokens!), tokens, ids: new Set(headings.map((t) => slug(plain(t.tokens!)))) };
}

/** Where a link in a guide goes on the site. Throws when that doesn't exist. */
function siteLink(href: string, from: Guide, guides: Map<string, Guide>, dir: string): { href: string; download?: boolean } {
  if (href.startsWith(SITE) || href === SITE.slice(0, -1)) return { href: `./${href.slice(SITE.length)}` };
  if (/^https:\/\//.test(href)) return { href };
  const broken = (what: string) => new Error(`docs/help/${from.name} links to ${href}, but there is no such ${what}.`);
  const [path = '', id] = href.split('#');
  const target = path ? guides.get(path) : from;
  if (target) {
    if (id !== undefined && !target.ids.has(id)) throw broken('heading');
    return { href: `${path ? `./${pageOf(path)}` : ''}${id === undefined ? '' : `#${id}`}` };
  }
  if (!/^samples\/[\w.-]+$/.test(path) || !existsSync(join(dir, path))) throw broken('file');
  return { href: `./help/${path}`, download: true };
}

function clipHtml({ clip, shows }: { clip: string; shows: string }): string {
  return (
    `<figure class="hp__clip"><video controls muted playsinline preload="none" width="1280" height="720" poster="./help/${clip}.jpg" aria-label="Clip without sound: ${escape(shows)}">` +
    `<source src="./help/${clip}.mp4" type="video/mp4" /></video>` +
    `<figcaption>Watch: ${escape(shows)}. No sound; the steps are also written below.</figcaption></figure>\n`
  );
}

/** The header or footer of an existing page, so all pages share them. A tool opens Help in a new tab, to keep its file open; help pages needn't. */
function shared(tag: 'header' | 'footer'): string {
  return new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`).exec(readFileSync(join(ROOT, 'combine.html'), 'utf8'))![0].replace('href="./help.html" target="_blank" rel="noopener"', 'href="./help.html"');
}

function render(guide: Guide, guides: Map<string, Guide>, dir: string): string {
  const clips = [...(CLIPS[guide.name] ?? [])];
  const marked = new Marked({
    renderer: {
      // Guides are words, not markup: HTML in one is shown as it was typed.
      html: ({ text }) => escape(text),
      heading({ tokens, depth }) {
        const id = slug(plain(tokens));
        const at = clips.findIndex((c) => c.under === id);
        const clip = at < 0 ? '' : clipHtml(clips.splice(at, 1)[0]!);
        return `<h${depth} id="${escape(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n${clip}`;
      },
      link({ href, tokens }) {
        const to = siteLink(href, guide, guides, dir);
        return `<a href="${escape(to.href)}"${to.download ? ' download' : ''}${/^https:/.test(to.href) ? ' rel="noopener"' : ''}>${this.parser.parseInline(tokens)}</a>`;
      },
      table(token) {
        const row = (cells: Tokens.TableCell[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="hp__table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`;
      },
    },
  });

  // A tool's guide opens with its title, a line on what it does, then a paragraph that starts with
  // the link to the tool. That link becomes the button, and a clip for the whole guide follows it.
  let body = '';
  let buttonDone = false;
  for (const token of guide.tokens) {
    const first = token.type === 'paragraph' ? (token.tokens?.[0] as Tokens.Generic | undefined) : undefined;
    const html = marked.parser([token as Tokens.Generic] as Parameters<typeof marked.parser>[0]);
    if (!buttonDone && first?.type === 'link' && String(first.href).startsWith(SITE)) {
      buttonDone = true;
      const whole = clips.findIndex((c) => !c.under);
      body += html.replace('<p><a ', '<p class="hp__open"><a class="btn btn--primary" ').replace('</a> · ', '</a> ');
      if (whole >= 0) body += clipHtml(clips.splice(whole, 1)[0]!);
    } else body += html;
  }
  if (clips.length) throw new Error(`docs/help/${guide.name}: found no place for the clip ${clips[0]!.clip}.`);
  return body;
}

/** Every guide as a page. Throws, naming the guide, when a link goes nowhere. */
export function helpPages(dir: string): HelpPage[] {
  const names = readdirSync(dir).filter((name) => name.endsWith('.md'));
  const guides = new Map(names.map((name) => [name, readGuide(dir, name)]));
  // The list follows the order of the links on the start page; anything it doesn't name comes last.
  const start = names.includes(START) ? readFileSync(join(dir, START), 'utf8') : '';
  const place = (name: string) => (name === START ? -1 : start.includes(`](${name}`) ? start.indexOf(`](${name}`) : Infinity);
  const order = [...names].sort((a, b) => place(a) - place(b) || a.localeCompare(b));
  return order.map((name) => {
    const guide = guides.get(name)!;
    const body = render(guide, guides, dir);
    const list = order
      .map((other) => `<li><a href="./${pageOf(other)}"${other === name ? ' aria-current="page"' : ''}>${escape(guides.get(other)!.title)}</a></li>`)
      .join('\n            ');
    const about = guide.tokens.find((t) => t.type === 'paragraph');
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(guide.title)} — blobsmash help</title>
    <meta name="description" content="${escape(plain(about?.tokens ?? []))}" />
    <meta name="color-scheme" content="light dark" />
    <meta name="referrer" content="no-referrer" />
    <meta name="theme-color" content="#f3f3f9" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#15141b" media="(prefers-color-scheme: dark)" />
    <link rel="icon" href="./favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />
    <link rel="manifest" href="./manifest.webmanifest" />
  </head>
  <body>
    ${shared('header')}

    <main class="hp">
      <article class="hp__guide">
${body}      </article>
      <nav class="hp__list" aria-label="Guides">
        <p>Guides</p>
        <ul>
            ${list}
        </ul>
      </nav>
    </main>

    ${shared('footer')}

    <script type="module" src="/src/help.ts"></script>
  </body>
</html>
`;
    return { file: pageOf(name), title: guide.title, html };
  });
}

/** Adds the help pages and their sample files to the build, and serves them in development. */
export function help(): Plugin {
  const dir = join(ROOT, 'docs', 'help');
  const samples = join(dir, 'samples');
  const isHelp = (id: string) => /^help(-[\w-]+)?\.html$/.test(basename(id));
  const pageFor = (id: string) => helpPages(dir).find((p) => p.file === basename(id))?.html;
  return {
    name: 'blobsmash:help',
    config: () => ({
      build: { rollupOptions: { input: Object.fromEntries(helpPages(dir).map(({ file }) => [file.replace('.html', ''), join(ROOT, file)])) } },
    }),
    resolveId: (id) => (isHelp(id) ? join(ROOT, basename(id)) : undefined),
    load: (id) => (isHelp(id) ? pageFor(id) : undefined),
    generateBundle() {
      for (const name of readdirSync(samples)) this.emitFile({ type: 'asset', fileName: `help/samples/${name}`, source: readFileSync(join(samples, name)) });
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        const sample = /^\/help\/samples\/([\w-]+\.csv)$/.exec(path)?.[1];
        if (sample && existsSync(join(samples, sample))) return void response.end(readFileSync(join(samples, sample)));
        const html = isHelp(path) ? pageFor(path) : undefined;
        if (!html) return next();
        response.setHeader('Content-Type', 'text/html');
        response.end(await server.transformIndexHtml(path, html));
      });
    },
  };
}
