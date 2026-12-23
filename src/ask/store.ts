/**
 * Keeps a downloaded model in the browser, in a cache of its own. The site's
 * service worker clears old caches named "blobsmash-…" on every update, so
 * this one is named differently and survives. A model is stored in parts, so
 * an interrupted download carries on where it stopped and no step needs the
 * whole file in memory. Everything comes from this site or from a file the
 * person picks; nothing here can reach another server (see the CSP).
 */
import { MODELS, PART_BYTES, type ModelInfo } from './models';

export const CACHE = 'ask-your-data-model';

export interface Stored {
  id: string;
  name: string;
  bytes: number;
  parts: number;
  /** One of the models listed in models.ts, checked against its hashes. */
  known: boolean;
}

export type Progress = (done: number, total: number) => void;

/** A problem to show as it is. */
export class ModelError extends Error {}

const url = (path: string) => new URL(`./ask-model/${path}`, document.baseURI).href;
const partUrl = (id: string, i: number) => url(`${id}/${i}`);
const META = () => url('stored.json');
const cache = () => caches.open(CACHE);

export const hosted = (m: ModelInfo) => `./models/${m.id}`;

/** The models this site has files for. A site without any is normal: see tools/fetch-model.mjs. */
export async function hostedModels(): Promise<ModelInfo[]> {
  const found = await Promise.all(
    MODELS.map(async (m) => {
      try {
        const response = await fetch(`${hosted(m)}/model.json`, { cache: 'no-store' });
        // Some servers answer a missing file with the home page, so look inside.
        if (!response.ok || !/json/.test(response.headers.get('content-type') ?? '')) return undefined;
        const about = (await response.json()) as { id?: string; parts?: number };
        return about.id === m.id && about.parts === m.sha256.length ? m : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return found.filter((m) => m !== undefined);
}

export async function stored(): Promise<Stored | undefined> {
  // Opening a cache makes it, so look first.
  if (!(await caches.has(CACHE))) return undefined;
  const hit = await (await cache()).match(META());
  if (!hit) return undefined;
  return (await hit.json()) as Stored;
}

export async function remove(): Promise<void> {
  await caches.delete(CACHE);
}

/** The stored model as one file. The browser reads it from disk as it is used. */
export async function open(model: Stored): Promise<Blob> {
  const c = await cache();
  const parts: Blob[] = [];
  for (let i = 0; i < model.parts; i++) {
    const hit = await c.match(partUrl(model.id, i));
    if (!hit) throw new ModelError('Part of the saved model is missing. Remove it and get it again.');
    parts.push(await hit.blob());
  }
  const whole = new Blob(parts);
  if (whole.size !== model.bytes) throw new ModelError('The saved model is not complete. Remove it and get it again.');
  return whole;
}

const hex = (hash: ArrayBuffer) => [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (bytes: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', bytes));

async function room(bytes: number): Promise<void> {
  // Asks the browser not to clear the model when it runs short of space. It may say no.
  await navigator.storage?.persist?.().catch(() => false);
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
  if (quota !== undefined && quota - (usage ?? 0) < bytes) {
    throw new ModelError('There isn’t enough free space in this browser for the model.');
  }
}

/** Saves one part, or explains that storage is full. */
async function put(c: Cache, key: string, bytes: ArrayBuffer): Promise<void> {
  try {
    await c.put(key, new Response(bytes, { headers: { 'content-length': String(bytes.byteLength) } }));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      throw new ModelError('There isn’t enough free space in this browser for the model.');
    }
    throw error;
  }
}

async function finish(model: Stored): Promise<Stored> {
  const c = await cache();
  // One model at a time: clear what an earlier one left behind.
  for (const request of await c.keys()) {
    if (!request.url.startsWith(url(`${model.id}/`)) && request.url !== META()) await c.delete(request);
  }
  await c.put(META(), new Response(JSON.stringify(model), { headers: { 'content-type': 'application/json' } }));
  return model;
}

/** Downloads a model from this site, checking every part against its pinned hash. */
export async function download(m: ModelInfo, progress: Progress, signal: AbortSignal): Promise<Stored> {
  await room(m.bytes);
  const c = await cache();
  let done = 0;
  for (const [i, wanted] of m.sha256.entries()) {
    const size = Math.min(PART_BYTES, m.bytes - i * PART_BYTES);
    if (!(await c.match(partUrl(m.id, i)))) {
      const response = await fetch(`${hosted(m)}/part-${String(i).padStart(2, '0')}.bin`, { signal, cache: 'no-store' });
      if (!response.ok || !response.body) throw new ModelError(`The download failed (${response.status}). Try again: it carries on where it stopped.`);
      const bytes = new Uint8Array(size);
      let at = 0;
      const reader = response.body.getReader();
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        if (at + value.length > size) throw new ModelError('The download is not the file it should be, so it was not kept.');
        bytes.set(value, at);
        at += value.length;
        progress(done + at, m.bytes);
      }
      if (at !== size || (await sha256(bytes.buffer)) !== wanted) {
        throw new ModelError('The download is not the file it should be, so it was not kept.');
      }
      await put(c, partUrl(m.id, i), bytes.buffer);
    }
    done += size;
    progress(done, m.bytes);
  }
  return finish({ id: m.id, name: m.name, bytes: m.bytes, parts: m.sha256.length, known: true });
}

/** Keeps a copy of a model file from disk. A model we know is checked; another GGUF file is taken as it is. */
export async function importFile(file: File, progress: Progress, signal: AbortSignal): Promise<Stored> {
  const magic = new TextDecoder('latin1').decode(await file.slice(0, 4).arrayBuffer());
  if (magic !== 'GGUF') throw new ModelError(`“${file.name}” isn’t a model file this page can use. It needs a .gguf file.`);
  const candidates = MODELS.filter((m) => m.bytes === file.size);
  await room(file.size);
  const parts = Math.ceil(file.size / PART_BYTES);
  // Each file gets its own place, so a half-copied one never mixes with another.
  let match = candidates;
  const id = candidates[0]?.id ?? `file-${file.size}-${file.lastModified}`;
  const c = await cache();
  for (let i = 0; i < parts; i++) {
    signal.throwIfAborted();
    const bytes = await file.slice(i * PART_BYTES, (i + 1) * PART_BYTES).arrayBuffer();
    if (match.length > 0) {
      const hash = await sha256(bytes);
      match = match.filter((m) => m.sha256[i] === hash);
    }
    await put(c, partUrl(id, i), bytes);
    progress(Math.min(file.size, (i + 1) * PART_BYTES), file.size);
  }
  const known = match[0];
  return finish({ id, name: known?.name ?? file.name.replace(/\.gguf$/i, ''), bytes: file.size, parts, known: known !== undefined });
}
