import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { test } from 'node:test';
import { prepareDataset } from '../dashboard.js';
import { createDashboardServer } from '../server.js';

test('cleans the supplied export without inventing data for missing readings', () => {
  const source = JSON.parse(readFileSync(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
  const dataset = prepareDataset(source);
  assert.equal(dataset.inputCount, 241);
  assert.equal(dataset.records.length, 239);
  assert.equal(dataset.services.length, 8);
  assert.deepEqual(dataset.issueCounts, { duplicates: 1, ambiguous: 1, missingLatency: 2, flaggedCost: 1 });

  const on = (service, date) => dataset.records.filter(row => row.service === service && row.date === date);
  assert.equal(on('payments-api', '2026-10-12').length, 1);
  assert.deepEqual(on('payments-api', '2026-10-19').map(row => row.requests), [95398]);
  assert.equal(on('web-gateway', '2026-10-19').length, 0);
  assert.equal(on('media-resize', '2026-10-05')[0].p95_ms, null);
  assert.equal(on('media-resize', '2026-10-05')[0].errors, 584);
  assert.equal(on('search', '2026-10-09')[0].cost_usd, -130.28);
});

test('serves a latest-day review and recalculates it for the selected service', async t => {
  const server = createDashboardServer().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Morning overview/);

  const all = await (await fetch(`${origin}/api/dashboard`)).json();
  assert.equal(all.date, '2026-10-30');
  assert.equal(all.summary.errors, 12884);
  assert.equal(all.summary.requests, 1693167);
  assert.equal(all.serviceRows.length, 8);
  assert.equal(all.worsening.service, 'search');
  const search = await (await fetch(`${origin}/api/dashboard?service=search`)).json();
  assert.equal(search.serviceRows.length, 1);
  assert.equal(search.summary.errorRate, 9911 / 276439);
  assert.equal(search.comparison.errorRate.toFixed(6), '0.023146');
  assert.equal(search.latencyFocus.p95, 1389);
  assert.equal(search.latencyFocus.baseline.medianP95, 1019);
  assert.equal(search.baselineFrom, '2026-10-23');
  assert.equal(search.baselineTo, '2026-10-29');
  assert.equal(search.series.length, 8);
  const raw = await (await fetch(`${origin}/api/usage?service=web-gateway`)).json();
  assert.equal(raw.records.length, 29);
  const unknown = await fetch(`${origin}/api/dashboard?service=unknown`);
  assert.equal(unknown.status, 400);
  await unknown.json();
});
