// Acceptance tests for change 0026: a query engine someone has used stays available offline.
// They run src/sw.ts itself, with stand-ins for the browser's storage and network.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { transformWithOxc } from 'vite';
import { keepEngineFile } from '../../../src/filter/engine-file';
import { precacheManifest } from '../../../tools/pwa';

const SITE = 'https://site.test/';
const ENGINE = './assets/duckdb-eh-abc.wasm';
const source = join(import.meta.dirname, '..', '..', '..', 'src', 'sw.ts');
const { code } = await transformWithOxc(readFileSync(source, 'utf8'), source, { lang: 'ts' });

const address = (what: string | URL | Request) => new URL(what instanceof Request ? what.url : what, SITE).href;

let stores: Map<string, Map<string, Response>>;
let downloads: string[];
let online: boolean;
let full: boolean;

async function get(what: string | URL | Request): Promise<Response> {
  if (!online) throw new TypeError('Failed to fetch');
  downloads.push(address(what));
  return new Response(`body of ${address(what)}`);
}

class Store {
  constructor(private readonly kept: Map<string, Response>) {}
  async match(what: string | Request) {
    return this.kept.get(address(what))?.clone();
  }
  async keys() {
    return [...this.kept.keys()].map((url) => new Request(url));
  }
  async put(what: string | Request, response: Response) {
    if (full) throw new DOMException('Full', 'QuotaExceededError');
    this.kept.set(address(what), response);
  }
  async add(what: string | Request) {
    await this.put(what, await get(what));
  }
  async addAll(list: (string | Request)[]) {
    await Promise.all(list.map((what) => this.add(what)));
  }
}

const caches = {
  open: async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return new Store(stores.get(name)!);
  },
  keys: async () => [...stores.keys()],
  delete: async (name: string) => stores.delete(name),
  match: async (what: string | Request) => {
    for (const kept of stores.values()) if (kept.has(address(what))) return kept.get(address(what))!.clone();
    return undefined;
  },
};

/** One version of the site's service worker, and ways to send it what a browser would. */
function version(name: string, engines: string[]) {
  const handlers = new Map<string, (event: unknown) => void>();
  const self = {
    addEventListener: (kind: string, handler: (event: unknown) => void) => handlers.set(kind, handler),
    registration: { scope: SITE },
    location: new URL(SITE),
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const precache = { version: name, files: ['./', './filter.html'], optional: {}, engines };
  new Function('PRECACHE', 'self', 'caches', 'fetch', code)(precache, self, caches, get);
  const send = async (kind: string, event: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    handlers.get(kind)!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (answer = p) });
    await Promise.all(waits);
    return answer;
  };
  return {
    install: () => send('install'),
    activate: () => send('activate'),
    start: async () => {
      await send('install');
      await send('activate');
    },
    fetch: (path: string) => send('fetch', { request: new Request(address(path)) }) as Promise<Response>,
    tell: (data: unknown) => send('message', { data, ports: [] }),
  };
}

const engineDownloads = () => downloads.filter((url) => url.endsWith('.wasm'));
const stored = () => [...stores.values()].flatMap((kept) => [...kept.keys()]).filter((url) => url.endsWith('.wasm'));

beforeEach(() => {
  stores = new Map();
  downloads = [];
  online = true;
  full = false;
});

describe('a new version of the site', () => {
  it('1. keeps an engine someone has used, without downloading it again', async () => {
    const old = version('one', [ENGINE]);
    await old.start();
    await old.fetch(ENGINE);
    const next = version('two', [ENGINE]);
    await next.start();
    expect(engineDownloads()).toHaveLength(1);
    expect([...stores.keys()]).toEqual(['blobsmash-two']);
    online = false;
    expect(await (await next.fetch(ENGINE)).text()).toContain('duckdb-eh-abc.wasm');
  });

  it('2. drops an engine it no longer uses, and downloads none for people without one', async () => {
    const old = version('one', [ENGINE]);
    await old.start();
    await old.fetch(ENGINE);
    await version('two', ['./assets/duckdb-eh-new.wasm']).start();
    expect(stored()).toEqual([]);
    expect(engineDownloads()).toHaveLength(1);
  });

  it('3. still takes over when the engine can’t be copied', async () => {
    const old = version('one', [ENGINE]);
    await old.start();
    await old.fetch(ENGINE);
    const next = version('two', [ENGINE]);
    await next.install();
    full = true;
    await expect(next.activate()).resolves.not.toThrow();
    expect([...stores.keys()]).toEqual(['blobsmash-two']);
  });
});

describe('a file opened before the site is saved', () => {
  /** What the page sees as navigator.serviceWorker. */
  const container = (worker: ReturnType<typeof version>, controlled: boolean) => {
    const told: Promise<unknown>[] = [];
    const active = { postMessage: (data: unknown) => void told.push(worker.tell(data)) };
    const serviceWorker = { controller: controlled ? active : null, ready: Promise.resolve({ active }) };
    return { serviceWorker: serviceWorker as unknown as ServiceWorkerContainer, told };
  };

  it('4. keeps the engine once the service worker is ready, so it opens offline', async () => {
    const worker = version('one', [ENGINE]);
    await worker.start();
    const { serviceWorker, told } = container(worker, false);
    await keepEngineFile(address(ENGINE), serviceWorker);
    await Promise.all(told);
    online = false;
    expect(await (await worker.fetch(ENGINE)).text()).toContain('duckdb-eh-abc.wasm');
  });

  it('5. downloads nothing more when the page is connected, or for a file that isn’t an engine file', async () => {
    const worker = version('one', [ENGINE]);
    await worker.start();
    const before = downloads.length;
    const connected = container(worker, true);
    await keepEngineFile(address(ENGINE), connected.serviceWorker);
    const other = container(worker, false);
    await keepEngineFile(address('./assets/other.wasm'), other.serviceWorker);
    await keepEngineFile('https://elsewhere.test/assets/duckdb-eh-abc.wasm', other.serviceWorker);
    await Promise.all([...connected.told, ...other.told]);
    expect(downloads).toHaveLength(before);
    await expect(keepEngineFile(address(ENGINE), undefined)).resolves.toBeUndefined();
  });
});

describe('the build', () => {
  it('6. lists its engine files and still leaves them out of the first visit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'blobsmash-0026-'));
    try {
      for (const file of ['index.html', 'assets/duckdb-eh-abc.wasm', 'duckdb-ext/v1/wasm_eh/json.duckdb_extension.wasm', 'pdfjs/wasm/jbig2.wasm']) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), file);
      }
      const { files, engines } = precacheManifest(dir);
      expect(engines).toEqual([ENGINE, './duckdb-ext/v1/wasm_eh/json.duckdb_extension.wasm']);
      expect(files).toEqual(['./', './pdfjs/wasm/jbig2.wasm']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
