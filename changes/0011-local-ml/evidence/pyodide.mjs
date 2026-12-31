// scikit-learn in WebAssembly (Pyodide), running the same sklearn_models.py as native.py.
//   node pyodide.mjs <folder with node_modules/pyodide> <data> <own results> <out>
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [home, data, own, out] = process.argv.slice(2);
const entry = join(home, 'node_modules/pyodide/pyodide.mjs');
const { loadPyodide } = await import(entry);
mkdirSync(out, { recursive: true });
const cache = join(out, 'packages');
mkdirSync(cache, { recursive: true });

let started = performance.now();
const py = await loadPyodide({ packageCacheDir: cache });
await py.loadPackage('scikit-learn', { messageCallback: () => {} });
const files = new Map();
for (const f of ['pyodide.asm.wasm', 'pyodide.asm.mjs', 'pyodide.mjs', 'pyodide-lock.json']) files.set(f, gzipSync(readFileSync(join(home, 'node_modules/pyodide', f))).length);
files.set('python_stdlib.zip', statSync(join(home, 'node_modules/pyodide/python_stdlib.zip')).size);
for (const f of readdirSync(cache)) files.set(f, statSync(join(cache, f)).size);
for (const [f, size] of files) console.log('size', (size / 1e6).toFixed(2), 'MB', f);
console.log('total over the wire', ([...files.values()].reduce((a, b) => a + b, 0) / 1e6).toFixed(1), 'MB (wasm and scripts gzipped, zips as they are)');
await py.loadPackage('pandas', { messageCallback: () => {} }); // only this script needs it
py.FS.writeFile('/home/pyodide/sklearn_models.py', readFileSync(new URL('./sklearn_models.py', import.meta.url)));
py.runPython('import json, sklearn_models, sklearn; print("scikit-learn", sklearn.__version__)');
console.log('download and start', ((performance.now() - started) / 1000).toFixed(1), 's');
started = performance.now();
for (const [name, spec] of Object.entries(JSON.parse(readFileSync(`${data}/specs.json`, 'utf8')))) {
  py.FS.writeFile('/home/pyodide/d.csv', readFileSync(`${data}/${name}.csv`));
  py.globals.set('spec', JSON.stringify(spec));
  py.globals.set('split', readFileSync(`${own}/${name}.json`, 'utf8'));
  const r = py.runPython(`json.dumps({'hist-gbdt': sklearn_models.run('/home/pyodide/d.csv', json.loads(spec), json.loads(split), 'hist-gbdt')})`);
  writeFileSync(`${out}/${name}.json`, r);
  console.log(name, JSON.parse(r)['hist-gbdt'].seconds.toFixed(2));
}
