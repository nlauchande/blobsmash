// The saved web page carries the painter as text. Minifying could break that by moving something
// outside the function, so this builds html.ts minified, as production does, and runs the result.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build, createServer } from 'vite';

const out = mkdtempSync(join(tmpdir(), 'data-film-'));
await build({ configFile: false, publicDir: false, logLevel: 'error', build: { outDir: out, target: 'es2022', minify: true, rollupOptions: { input: 'src/film/html.ts', preserveEntrySignatures: 'strict', output: { format: 'es', entryFileNames: 'html.mjs' } } } });
const { filmHtml } = await import(pathToFileURL(join(out, 'html.mjs')).href);

const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
const { Desk } = await server.ssrLoadModule('/src/film/desk.ts');
const { Recorder } = await server.ssrLoadModule('/tests/film/recorder.ts');
const { film } = new Desk().open('made-up-bakery-sales.csv', new Uint8Array(readFileSync('src/film/sample.csv')));
await server.close();

const html = filmHtml(film);
writeFileSync(join(out, 'film.html'), html);
const canvas = new Recorder();
const parts = {};
const element = () => ({ append() {}, replaceChildren() {}, getContext: () => canvas });
const frames = [];
runInNewContext(/<script>\n([\s\S]*?)\n<\/script>/.exec(html)[1], {
  document: { getElementById: (id) => (parts[id] ??= element()), createElement: element },
  matchMedia: () => ({ matches: false }), innerWidth: 1200, window: {}, performance: { now: () => 0 }, requestAnimationFrame: (f) => frames.push(f),
});
parts.play.onclick();
for (let i = 1; frames.length; i++) frames.shift()(i * 100);
if (parts.play.textContent !== 'Play again') throw new Error('The saved film did not play to its end.');
console.log(`minified film plays to its end: ${canvas.texts.length} pieces of text drawn, ${Math.round(html.length / 1024)} KB, ${join(out, 'film.html')}`);
