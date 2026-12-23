// The browser features each tool leans on, tried on their own, so a break in a tool can be told
// apart from a gap in the browser. These record what the build can do; they fail only for what
// the site can't work without.
import { check, expect } from '../lib/check.mjs';

check('platform/features', 'Browser features the tools need', async ({ page, trouble, note }) => {
  await page.goto('filter.html');
  const seen = await page.evaluate(async () => {
    const inWorker = (type, source) =>
      new Promise((resolve) => {
        const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type });
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => resolve(`error: ${e.message}`);
        worker.postMessage(new File(['0123456789'], 'x'));
      });
    return {
      // DuckDB's "eh" build: a module with a tag section and try/catch.
      'wasm exceptions': WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 8, 1, 6, 0, 6, 64, 25, 11, 11])),
      'module worker': await inWorker('module', 'onmessage = () => postMessage(typeof importScripts === "function" ? "yes" : "no"); export {};').then((v) => !String(v).startsWith('error')),
      'FileReaderSync slices': await inWorker('classic', 'onmessage = (e) => postMessage(new TextDecoder().decode(new FileReaderSync().readAsArrayBuffer(e.data.slice(3, 6))));').then((v) => v === '345'),
      'worker canvas to JPEG': await inWorker('classic', 'onmessage = async () => { const c = new OffscreenCanvas(4, 4); c.getContext("2d").fillRect(0, 0, 4, 4); postMessage((await c.convertToBlob({ type: "image/jpeg" })).type); };').then((v) => v === 'image/jpeg'),
      'CSS :has, color-mix, dvh': CSS.supports('selector(:has(a))') && CSS.supports('color', 'color-mix(in srgb, red, blue)') && CSS.supports('height', '1dvh'),
      'CSS text-wrap balance/pretty (cosmetic)': `${CSS.supports('text-wrap', 'balance')}/${CSS.supports('text-wrap', 'pretty')}`,
      'Map.getOrInsertComputed (pdf.js)': typeof Map.prototype.getOrInsertComputed === 'function',
      'Uint8Array.toHex (pdf.js)': typeof Uint8Array.prototype.toHex === 'function',
    };
  });
  note(Object.entries(seen).map(([k, v]) => `${k}: ${v === true ? 'yes' : v === false ? 'no' : v}`).join('; '));
  for (const need of ['wasm exceptions', 'module worker', 'FileReaderSync slices', 'worker canvas to JPEG', 'CSS :has, color-mix, dvh']) expect(seen[need], need).toBe(true);
  expect(trouble).toEqual([]);
});

check('platform/memory', 'How far a wasm memory can grow in one tab (at least 2 GB)', async ({ page, note }) => {
  await page.goto('filter.html');
  const gb = await page.evaluate(() => {
    const memory = new WebAssembly.Memory({ initial: 256, maximum: 65536 });
    try {
      for (;;) memory.grow(1024); // 64 MB at a time, never touched, so this is the limit on address space and not on RAM
    } catch {
      return memory.buffer.byteLength / 2 ** 30;
    }
  });
  note(`${gb.toFixed(2)} GB`);
  expect(gb).toBeGreaterThanOrEqual(2);
});
