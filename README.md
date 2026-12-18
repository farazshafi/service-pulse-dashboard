# Service Pulse

Service Pulse is a morning dashboard for an operations lead reviewing the supplied October 2026 usage snapshot. It opens to the latest recorded day, compares error rates with the previous seven calendar days, and lets the lead select an individual service for its daily readings.

## Run it

With Node.js 22 or newer, run `npm start` from this directory and open [the dashboard](http://127.0.0.1:3000). There are no package dependencies. Run `npm test` for the two tests covering the export cleanup and the page and API responses.

## Metrics

- **Error rate** divides recorded errors by recorded requests. The baseline includes the seven days before the latest export date and is weighted by request count. Gaps are included in the coverage counts.
- **Recorded errors** shows the scale of the impact beside the request count. The default service table ranks services by their latest recorded errors.
- **Daily p95 latency** shows a service's latest reading and the median of its available daily p95 readings over the baseline. Daily percentiles cannot be combined into a fleet or period p95 with this export.

The automatic note picks the service with the largest increase of at least 0.25 percentage points over its baseline, among services with seven prior days of data. This is a triage cue. On October 30, search recorded 9,911 of the fleet's 12,884 errors. Its error rate was 3.59%, compared with 2.31% over October 23–29, and its daily p95 reached 1,389 ms.

## Data handling

The source file is preserved under `data/`. The API normalizes service labels and serves 239 observations out of 240 expected service-days after these adjustments.

- Removed the identical October 12 payments record so it contributes once.
- Kept the regular payments row on October 19 and excluded the competing `Payments-API` row from aggregates. Its volume and latency resemble `web-gateway`, but its service identity is unconfirmed. October 19 is surfaced as a gateway coverage gap.
- Kept the October 5 media-resize and October 15 auth-api records with null p95. Missing latency is unavailable and excluded from latency comparisons.
- Flagged the October 9 search cost of −$130.28. The value is preserved in the usage API because it could be a credit. The dashboard uses reliability metrics.

## API

- `GET /api/dashboard` returns the latest day, baseline, service metrics, eight daily chart points, and data quality notes.
- `GET /api/usage` returns the normalized, usable rows from the entire export.
- Both endpoints accept `?service=search` or another recognized service name. An unknown service returns HTTP 400.

## What I would change

With more time, I would use a stable service ID and enforce one row per service, region, and day at ingestion. Conflicting rows could then be flagged for review at the source, where an operator can confirm the identity of the October 19 row.
