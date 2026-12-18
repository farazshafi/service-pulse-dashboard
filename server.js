import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { dashboardFor, prepareDataset } from './dashboard.js';

const source = new URL('./data/service-usage.json', import.meta.url);
const dataset = prepareDataset(JSON.parse(await readFile(source, 'utf8')));
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export function createDashboardServer() {
  return createServer(async (request, response) => {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return json(response, 405, { error: 'Only GET is supported.' });
    }
    const url = new URL(request.url, 'http://localhost');
    const service = url.searchParams.get('service')?.trim().toLowerCase() || null;
    if (url.pathname === '/api/dashboard' || url.pathname === '/api/usage') {
      if (service && !dataset.services.includes(service)) {
        return json(response, 400, { error: 'Unknown service.' });
      }
      if (url.pathname === '/api/dashboard') return json(response, 200, dashboardFor(dataset, service));
      const records = service ? dataset.records.filter(row => row.service === service) : dataset.records;
      return json(response, 200, { records });
    }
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
