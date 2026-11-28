// Minimal static file server for local viewer verification (no dependencies).
// Serves `root` with directory index.html, rejects path traversal, GET/HEAD only.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '': 'text/plain; charset=utf-8',
};

export function startStaticServer({ root, port = 0, host = '127.0.0.1', routes = {} }) {
  const base = resolve(root);
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
      const url = new URL(request.url, 'http://local');
      const route = routes[url.pathname];
      if (route) {
        const body = typeof route.body === 'function' ? route.body(url) : route.body;
        response.writeHead(200, { 'content-type': route.type || TYPES['.html'], 'cache-control': 'no-store' });
        response.end(request.method === 'HEAD' ? undefined : body);
        return;
      }
      let path = normalize(join(base, decodeURIComponent(url.pathname)));
      if (path !== base && !path.startsWith(base + sep)) { response.writeHead(403).end(); return; }
      let info = await stat(path).catch(() => null);
      if (info?.isDirectory()) {
        if (!url.pathname.endsWith('/')) { response.writeHead(308, { location: `${url.pathname}/${url.search}` }).end(); return; }
        path = join(path, 'index.html');
        info = await stat(path).catch(() => null);
      }
      if (!info?.isFile()) { response.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
      response.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-store' });
      if (request.method === 'HEAD') { response.end(); return; }
      createReadStream(path).pipe(response);
    } catch (error) {
      response.writeHead(500).end(String(error?.message || error));
    }
  });
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolvePromise({ server, origin: `http://${host}:${address.port}`, close: () => new Promise(done => server.close(done)) });
    });
  });
}
