import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { json, methodNotAllowed } from './api/_usage-handler.js';
import dashboard from './api/dashboard.js';
import usage from './api/usage.js';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);

export function createDashboardServer() {
  return createServer(async (request, response) => {
    if (request.method !== 'GET') return methodNotAllowed(response);
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/dashboard') return dashboard(request, response);
    if (url.pathname === '/api/usage') return usage(request, response);
    if (!assets.has(url.pathname)) return json(response, 404, { error: 'Not found.' });

    const [file, type] = assets.get(url.pathname);
    try {
      const body = await readFile(new URL(`./public/${file}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': type });
      response.end(body);
    } catch (error) {
      console.error(error);
      json(response, 500, { error: 'Could not read the page.' });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  const server = createDashboardServer();
  server.listen(port, host, () => console.log(`Service dashboard running at http://${host}:${server.address().port}`));
}
