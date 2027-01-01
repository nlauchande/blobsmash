// A static server for the built site (dist/), so a check can take the site offline or publish a
// "new version" without touching the machine's network. It answers byte ranges, as GitHub Pages does.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

export const ROOT = join(import.meta.dirname, '..', '..', '..');
export const DIST = process.env.CHECKS_DIST ?? join(ROOT, 'dist');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt',
  '.webmanifest': 'application/manifest+json',
};

export class Site {
  /** Paths asked for, in order, for checks about what came from the network. */
  requests = [];
  version = 1;
  sockets = new Set();
  /** Paths matching this are answered ten seconds late. */
  slow;

  /** `standIn`: a global that DuckDB's worker needs and this browser build lacks (see columns.mjs). */
  constructor(port, standIn) {
    this.standIn = standIn;
    this.port = port;
    this.url = `http://localhost:${port}/`;
  }

  async up() {
    if (this.server) return;
    this.server = createServer((request, response) => this.answer(request, response));
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, '127.0.0.1', resolve);
    });
  }

  /** Stops answering: every request the browser sends now fails, as with no network. */
  async down() {
    const { server } = this;
    if (!server) return;
    this.server = undefined;
    const closed = new Promise((resolve) => server.close(resolve));
    for (const socket of this.sockets) socket.destroy();
    await closed;
  }

  async answer(request, response) {
    const path = decodeURIComponent(new URL(request.url, this.url).pathname);
    this.requests.push(path);
    if (this.slow?.test(path)) await new Promise((r) => setTimeout(r, 10_000));
    let file = join(DIST, normalize(path));
    if (path.endsWith('/')) file = join(file, 'index.html');
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    // no-cache: the browser asks again every time, so only the service worker can make the site
    // work offline. (GitHub Pages lets the browser reuse a file for ten minutes, which would hide a gap.)
    const headers = { 'content-type': type, 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    if (path === '/sw.js') {
      // A later deploy: a different list version is a new worker with a new cache.
      const body = readFileSync(file, 'utf8').replace(/"version":"(\w+)"/, (_, v) => `"version":"${v}-${this.version}"`);
      response.writeHead(200, headers).end(body);
      return;
    }
    if (this.standIn && /\/duckdb-browser-eh\.worker-[^/]+\.js$/.test(path) && statSync(file).size > 10_000) {
      response.writeHead(200, headers).end(`globalThis.${this.standIn} ??= class {};\n${readFileSync(file, 'utf8')}`);
      return;
    }
    const { size } = statSync(file);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : size - Number(range[2]);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      response.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      createReadStream(file, { start, end }).pipe(response);
      return;
    }
    response.writeHead(200, { ...headers, 'content-length': size });
    createReadStream(file).pipe(response);
  }
}
