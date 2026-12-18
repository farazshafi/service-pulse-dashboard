const metricFields = ['requests', 'errors', 'p95_ms', 'cost_usd'];

function shiftDate(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function prepareDataset(input) {
  const byServiceDay = new Map();
  const issueCounts = { duplicates: 0, ambiguous: 0, missingLatency: 0, flaggedCost: 0 };
  const services = new Set();
  const dates = new Set();
  const notes = [];

  for (const row of input) {
    const service = row.service.trim().toLowerCase();
    const key = `${row.date}/${service}`;
    const candidates = byServiceDay.get(key) ?? [];
    services.add(service);
    dates.add(row.date);

    const duplicate = candidates.some(candidate =>
      candidate.region === row.region && metricFields.every(field => candidate[field] === row[field]));
    if (duplicate) {
      issueCounts.duplicates++;
      notes.push({ date: row.date, service, kind: 'duplicate' });
      continue;
    }
    candidates.push(row);
    byServiceDay.set(key, candidates);
  }

  const records = [];
  for (const candidates of byServiceDay.values()) {
    const service = candidates[0].service.trim().toLowerCase();
    const canonical = candidates.filter(row => row.service === service);
    const selected = candidates.length === 1 ? candidates[0] : canonical.length === 1 ? canonical[0] : null;
    for (const candidate of candidates) {
      if (candidate !== selected) {
        issueCounts.ambiguous++;
        notes.push({ date: candidate.date, service, kind: 'ambiguous' });
      }
    }
    if (!selected) continue;

    if (selected.p95_ms === null) {
      issueCounts.missingLatency++;
      notes.push({ date: selected.date, service, kind: 'missingLatency' });
    }
    if (selected.cost_usd < 0) {
      issueCounts.flaggedCost++;
      notes.push({ date: selected.date, service, kind: 'flaggedCost' });
    }
    records.push({ ...selected, service });
  }

  const sortedDates = [...dates].sort();
  const sortedServices = [...services].sort();
  const observed = new Set(records.map(row => `${row.date}/${row.service}`));
  const calendar = [];
  for (let date = sortedDates[0]; date <= sortedDates.at(-1); date = shiftDate(date, 1)) {
    calendar.push(date);
  }
  for (const date of calendar) {
    for (const service of sortedServices) {
      if (!observed.has(`${date}/${service}`)) notes.push({ date, service, kind: 'missingDay' });
    }
  }
  notes.sort((a, b) => a.date.localeCompare(b.date));

  return { records, services: sortedServices, dates: calendar, notes, inputCount: input.length, issueCounts };
}

function summarize(rows, expected) {
  const requests = rows.reduce((sum, row) => sum + row.requests, 0);
  const errors = rows.reduce((sum, row) => sum + row.errors, 0);
  return { requests, errors, errorRate: requests > 0 ? errors / requests : null, observed: rows.length, expected };
}

function medianDailyLatency(rows) {
  const values = rows.map(row => row.p95_ms).filter(value => value !== null).sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export function dashboardFor(dataset, service = null) {
  const date = dataset.dates.at(-1);
  const baselineFrom = shiftDate(date, -7);
  const baselineTo = shiftDate(date, -1);
  const scope = service ? [service] : dataset.services;
  const records = dataset.records.filter(row => scope.includes(row.service));
  const latest = records.filter(row => row.date === date);
  const baseline = records.filter(row => row.date >= baselineFrom && row.date <= baselineTo);
  const summary = summarize(latest, scope.length);
  const comparison = summarize(baseline, 7 * scope.length);

  const serviceRows = scope.map(name => {
    const current = latest.find(row => row.service === name);
    const prior = baseline.filter(row => row.service === name);
    const today = summarize(current ? [current] : [], 1);
    const previous = summarize(prior, 7);
    return {
      service: name,
      ...today,
      p95: current?.p95_ms ?? null,
      baseline: { ...previous, medianP95: medianDailyLatency(prior), latencyDays: prior.filter(row => row.p95_ms !== null).length },
      rateChange: today.errorRate === null || previous.errorRate === null ? null : today.errorRate - previous.errorRate
    };
  }).sort((a, b) => b.errors - a.errors || a.service.localeCompare(b.service));

  const worsening = serviceRows.filter(row => row.baseline.observed === 7 && row.rateChange >= 0.0025)
    .sort((a, b) => b.rateChange - a.rateChange)[0] ?? null;
  const latencyFocus = service ? serviceRows[0] : (worsening ?? serviceRows.find(row => row.p95 !== null));

  return {
    date, baselineFrom, baselineTo, service, services: dataset.services,
    summary, comparison, serviceRows, worsening, latencyFocus,
    series: [...Array(8)].map((_, index) => {
      const day = shiftDate(date, index - 7);
      const daily = records.filter(row => row.date === day);
      return { date: day, ...summarize(daily, scope.length), p95: service ? daily[0]?.p95_ms ?? null : null };
    }),
    quality: {
      from: dataset.dates[0], to: date, inputCount: dataset.inputCount,
      observed: dataset.records.length, expected: dataset.dates.length * dataset.services.length,
      issueCounts: dataset.issueCounts, notes: dataset.notes
    }
  };
}
