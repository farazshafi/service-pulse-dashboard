const $ = selector => document.querySelector(selector);
const filter = $('#service-filter');
const status = $('#load-status');
const retry = $('#retry');
const dashboard = $('#dashboard');
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
});
const asDate = date => new Date(`${date}T00:00:00Z`);
const dateLabel = date => shortDate.format(asDate(date));
const rangeLabel = (from, to) => `${dateLabel(from)}–${dateLabel(to)}`;
const percent = value => value === null ? '—' : `${(value * 100).toFixed(2)}%`;
const milliseconds = value => value === null ? '—' : `${number.format(value)} ms`;
const difference = value => value === null ? '—' : `${value < 0 ? '−' : '+'}${Math.abs(value * 100).toFixed(2)} pp`;
const WORSENING = 0.0025;

let pending;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function metric(title, value, detail, comparison, tone = '') {
  const card = element('article', 'metric panel');
  card.append(element('h2', '', title), element('p', 'metric-value', value), element('p', 'metric-detail', detail));
  if (comparison) card.append(element('p', `metric-comparison ${tone}`, comparison));
  return card;
}

function renderAttention(data) {
  const box = $('#attention');
  const row = data.worsening;
  box.hidden = !row;
  box.replaceChildren();
  if (!row) return;

  const marker = element('span', 'focus-mark', '↗');
  marker.setAttribute('aria-hidden', 'true');
  const message = element('div', 'focus-message');
  const detail = `${percent(row.errorRate)} error rate vs ${percent(row.baseline.errorRate)} over the prior seven days`;
  const impact = data.service ? `${number.format(row.errors)} recorded errors` : `${Math.round(100 * row.errors / data.summary.errors)}% of recorded errors`;
  message.append(
    element('h2', '', `${row.service} is getting worse`),
    element('p', '', `${detail}. ${number.format(row.errors)} errors on ${dateLabel(data.date)}.`)
  );
  box.append(marker, message);
  if (!data.service) {
    const button = element('button', 'focus-button', `Review ${row.service} →`);
    button.type = 'button';
    button.addEventListener('click', () => selectService(row.service));
    box.append(button);
  }
  box.append(element('p', 'focus-impact', impact));
}

function renderMetrics(data) {
  const { summary, comparison, latencyFocus, service } = data;
  const rateChange = summary.errorRate === null || comparison.errorRate === null
    ? null : summary.errorRate - comparison.errorRate;
  const latency = latencyFocus?.p95 ?? null;
  const priorLatency = latencyFocus?.baseline.medianP95 ?? null;
  const latencyTitle = service ? 'Daily p95 latency' : `${latencyFocus.service} p95 latency`;
  $('#metrics').replaceChildren(
    metric('Error rate', percent(summary.errorRate), `${percent(comparison.errorRate)} prior seven days`,
      rateChange === null ? '' : `${difference(rateChange)} vs baseline`, rateChange > 0 ? 'warm' : ''),
    metric('Recorded errors', summary.observed ? number.format(summary.errors) : '—',
      `Across ${number.format(summary.requests)} requests`, `${summary.observed}/${summary.expected} service readings`),
    metric(latencyTitle, milliseconds(latency),
      `${milliseconds(priorLatency)} median daily p95`, 'Prior seven days')
  );
}

function renderChart(data) {
  const baseline = data.comparison.errorRate;
  const observedRates = data.series.map(day => day.errorRate).filter(value => value !== null);
  const maxRate = Math.max(0.001, baseline ?? 0, ...observedRates);
  const step = maxRate > 0.02 ? 0.01 : maxRate > 0.008 ? 0.005 : maxRate > 0.003 ? 0.0025 : 0.001;
  const top = Math.ceil(maxRate / step) * step;
  const ticks = Math.round(top / step);
  const chart = $('#chart');
  const graph = element('div', 'chart-graph');
  graph.setAttribute('role', 'img');
  graph.setAttribute('aria-label', data.series.map(day =>
    `${dateLabel(day.date)} ${day.errorRate === null ? 'unavailable' : percent(day.errorRate)}`).join(', ') +
    `. Prior seven-day weighted error rate ${percent(baseline)}.`);
  for (let tick = 0; tick <= ticks; tick++) {
    const line = element('div', 'chart-gridline');
    line.style.bottom = `${100 * tick / ticks}%`;
    line.append(element('span', '', percent(tick * step)));
    graph.append(line);
  }
  const bars = element('div', 'chart-bars');
  for (const day of data.series) {
    const isLatest = day.date === data.date;
    const isPartial = day.observed < day.expected;
    const column = element('div', 'chart-column');
    const bar = element('div', `chart-bar${isLatest ? ' latest' : ''}${isPartial ? ' partial' : ''}`);
    bar.style.height = `${100 * (day.errorRate ?? 0) / top}%`;
    bar.title = `${dateLabel(day.date)} · ${percent(day.errorRate)} · ${day.observed}/${day.expected} service readings`;
    if (isLatest && day.errorRate !== null) bar.append(element('span', 'bar-value', percent(day.errorRate)));
    const label = element('span', isLatest ? 'chart-date chart-date-latest' : 'chart-date',
      `${asDate(day.date).getUTCDate()}${isPartial ? '*' : ''}`);
    column.append(bar, label);
    bars.append(column);
  }
  graph.append(bars);
  if (baseline !== null) {
    const line = element('div', 'baseline-line');
    line.style.bottom = `${100 * baseline / top}%`;
    graph.append(line);
  }
  chart.replaceChildren(graph);
  $('#chart-range').textContent = `${rangeLabel(data.baselineFrom, data.date)} · ${data.service ?? 'All services'}`;
  const legend = $('#chart-legend');
  legend.replaceChildren(element('span', 'legend-latest', 'Latest day'), element('span', 'legend-baseline', `${percent(baseline)} baseline`));
  const note = $('#chart-note');
  note.hidden = !data.series.some(day => day.observed < day.expected);
  note.textContent = '* Incomplete service coverage';
}

function renderTable(data) {
  $('#service-title').textContent = data.service ? `${data.service} daily readings` : 'Service breakdown';
  $('#table-description').textContent = data.service
    ? `${rangeLabel(data.baselineFrom, data.date)} · Latest day first`
    : `${dateLabel(data.date)} · Ranked by recorded errors`;
  const table = element('table');
  const thead = table.createTHead();
  const header = thead.insertRow();
  const labels = data.service
    ? ['Date', 'Requests', 'Errors', 'Error rate', 'Daily p95']
    : ['Service', 'Errors', 'Error rate', 'Daily p95'];
  labels.forEach(label => {
    const th = element('th', '', label);
    th.scope = 'col';
    header.append(th);
  });
  const body = table.createTBody();

  if (data.service) {
    for (const day of [...data.series].reverse()) {
      const tr = body.insertRow();
      if (day.date === data.date) tr.className = 'highlight-row';
      tr.insertCell().textContent = dateLabel(day.date);
      tr.insertCell().textContent = day.observed ? number.format(day.requests) : '—';
      tr.insertCell().textContent = day.observed ? number.format(day.errors) : '—';
      tr.insertCell().textContent = percent(day.errorRate);
      tr.insertCell().textContent = milliseconds(day.p95);
    }
  } else {
    for (const row of data.serviceRows) {
      const tr = body.insertRow();
      if (row.service === data.worsening?.service) tr.className = 'highlight-row';
      const button = element('button', 'service-link', row.service);
      button.type = 'button';
      button.addEventListener('click', () => selectService(row.service));
      tr.insertCell().append(button);
      tr.insertCell().textContent = row.observed ? number.format(row.errors) : '—';
      const rate = tr.insertCell();
      rate.append(element('span', '', percent(row.errorRate)));
      if (row.rateChange >= WORSENING) rate.append(element('span', 'rate-increase', ` ${difference(row.rateChange)}`));
      tr.insertCell().textContent = milliseconds(row.p95);
    }
  }
  $('#service-table').replaceChildren(table);
}

const issueText = {
  duplicate: 'Removed one exact duplicate.',
  ambiguous: 'Excluded the conflicting row with a different service label.',
  missingDay: 'No confirmed reading for this service and day.',
  missingLatency: 'Daily p95 latency unavailable. Requests and errors retained.',
  flaggedCost: 'Negative cost flagged for review. Requests, errors, and latency retained.'
};

function renderNotes(data) {
  const { quality, comparison } = data;
  $('#coverage').textContent = `${quality.observed} of ${quality.expected} service-day readings in the export · ${rangeLabel(quality.from, quality.to)}. Prior seven days in this view: ${comparison.observed} of ${comparison.expected} readings.`;
  $('#quality-notes').replaceChildren(...quality.notes.map(note => element('li', '',
    `${dateLabel(note.date)} · ${note.service} · ${issueText[note.kind]}`)));
}

function render(data) {
  $('#review-date').textContent = longDate.format(asDate(data.date));
  $('#description').textContent = `Latest service health compared with ${rangeLabel(data.baselineFrom, data.baselineTo)}.`;
  if (filter.options.length === 1) {
    for (const service of data.services) filter.add(new Option(service, service));
  }
  filter.value = data.service ?? '';
  renderAttention(data);
  renderMetrics(data);
  renderChart(data);
  renderTable(data);
  renderNotes(data);
}

async function load(service) {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  status.hidden = false;
  status.textContent = 'Loading service data…';
  retry.hidden = true;
  dashboard.hidden = true;
  try {
    const query = service ? `?${new URLSearchParams({ service })}` : '';
    const response = await fetch(`/api/dashboard${query}`, { signal: request.signal });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`The dashboard API did not return JSON (HTTP ${response.status}).`);
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (request.signal.aborted) return;
    render(data);
    dashboard.hidden = false;
    filter.disabled = false;
    status.hidden = true;
  } catch (error) {
    if (request.signal.aborted) return;
    status.textContent = `Could not load service data. ${error.message}`;
    retry.hidden = false;
    filter.disabled = false;
  }
}

function selectedService() {
  return new URLSearchParams(location.search).get('service') ?? '';
}

function selectService(service) {
  const url = new URL(location.href);
  if (service) url.searchParams.set('service', service);
  else url.searchParams.delete('service');
  history.pushState(null, '', url);
  filter.value = service;
  filter.focus({ preventScroll: true });
  load(service);
}

filter.addEventListener('change', () => selectService(filter.value));
retry.addEventListener('click', () => load(selectedService()));
window.addEventListener('popstate', () => load(selectedService()));
load(selectedService());
