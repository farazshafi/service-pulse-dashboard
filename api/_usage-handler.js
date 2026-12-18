import { readFile } from 'node:fs/promises';
import { dashboardFor, prepareDataset } from '../dashboard.js';

const source = new URL('../data/service-usage.json', import.meta.url);
const dataset = prepareDataset(JSON.parse(await readFile(source, 'utf8')));

export function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export function methodNotAllowed(response) {
  response.setHeader('Allow', 'GET');
  return json(response, 405, { error: 'Only GET is supported.' });
}

export function serveUsage(request, response, endpoint) {
  if (request.method !== 'GET') return methodNotAllowed(response);

  const url = new URL(request.url, 'http://localhost');
  const service = url.searchParams.get('service')?.trim().toLowerCase() || null;
  if (service && !dataset.services.includes(service)) {
    return json(response, 400, { error: 'Unknown service.' });
  }
  if (endpoint === 'dashboard') return json(response, 200, dashboardFor(dataset, service));

  const records = service ? dataset.records.filter(row => row.service === service) : dataset.records;
  return json(response, 200, { records });
}
