// Records frames of a film for stand-in.py. No browser: the painter draws on tests/film/recorder.ts.
//
//   node changes/0016-data-film/frames.mjs file.csv frames.json [wide|tall] [light|dark] [step in seconds]
//
// Without a step it takes two moments of every scene.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createServer } from 'vite';

const [, , file, out, shape = 'wide', mode = 'light', step, reduced] = process.argv;
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
try {
  const load = (path) => server.ssrLoadModule(path);
  const [{ readGrid }, { buildModel }, { tell }, { makePainter }, { Recorder }] = await Promise.all(
    ['/src/film/read.ts', '/src/film/model.ts', '/src/film/story.ts', '/src/film/paint.ts', '/tests/film/recorder.ts'].map(load),
  );
  const read = readGrid(basename(file), new Uint8Array(readFileSync(file)));
  if (typeof read === 'string') throw new Error(read);
  const model = buildModel(read.grid);
  if ('problem' in model) throw new Error(model.problem);
  const { film } = tell(model, basename(file));
  const [W, H] = shape === 'tall' ? [720, 1080] : [1280, 720];
  const times = step
    ? Array.from({ length: Math.ceil(film.dur / Number(step)) }, (_, i) => [`f${String(i).padStart(5, '0')}`, i * Number(step)])
    : film.scenes.flatMap((s, i) => [[`${i + 1}-${s.id}-a`, s.start + 0.45], [`${i + 1}-${s.id}-b`, s.start + s.dur * 0.55], [`${i + 1}-${s.id}-c`, s.start + s.dur - 0.7]]);
  const painter = makePainter();
  const frames = times.map(([name, t]) => {
    const canvas = new Recorder();
    painter.draw(canvas.ctx, film, t, { W, H, dark: mode === 'dark', reduced: reduced === 'reduced', paused: false });
    return { name, W, H, ops: canvas.ops };
  });
  writeFileSync(out, JSON.stringify(frames));
  console.log(`${film.story}: ${frames.length} frames, ${film.dur} s`);
} finally {
  await server.close();
}
