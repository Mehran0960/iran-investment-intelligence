# Iran market operations readiness

## Scope
This repository prepares a read-only research and end-of-day data pipeline. It does not place broker orders, log in to Mofid, or enable live execution.

## Data quality gates
- Store source, capture timestamp, trade date, and raw source row with normalized fields.
- Do not use stale or prior-session quotes as a current-session signal.
- Require at least 25 valid same-day instruments before considering an EOD market snapshot usable.
- Reconcile price units (TSETMC values are Rial; Toman = Rial / 10) before producing order prices.
- A single successful fetch is not sufficient to call a source reliable. Require repeated successful runs and cross-check against a second source.
- Treat missing, malformed, partial, or stale responses as data gaps. No synthetic prices or signals.

## Storage
The additive migration `migrations/0001_iran_market_eod.sql` creates:
- `iran_eod_snapshots`: normalized plus raw per-instrument EOD snapshot.
- `iran_daily_bars`: daily OHLCV-like rows sourced from TSETMC market watch.
- `iran_market_daily_context`: breadth and index context.
- `iran_codal_filings`: reserved for normalized Codal disclosures.
- `iran_source_runs`: source-health audit trail.

Existing tables and workers are not replaced.

## Collection workflow
`.github/workflows/iran-market-eod-collector.yml` runs at 13:15 Tehran time on regular market weekdays and can be manually dispatched. It collects same-day TSETMC market-watch rows, saves a JSON artifact, and writes normalized records to D1 only when the `CLOUDFLARE_API_TOKEN` GitHub Actions secret exists.

Required secret:
- `CLOUDFLARE_API_TOKEN`: Cloudflare API token scoped to this account with D1 Edit permission only.

Set it in GitHub repository Settings -> Secrets and variables -> Actions. Never commit it or send it in chat. Without it, collection evidence is still uploaded as an artifact, but D1 remains unchanged.

## Known limitations
- TSETMC CDN endpoints are public but undocumented/unstable; official `webgw.tse.ir` has been observed to be unreachable from some non-Iran egress locations.
- Current Worker `mofid-market-monitor` only collects intraday data during the Tehran equity session and currently records upstream 530/timeouts; this EOD workflow is a separate GitHub-runner route.
- This first collector captures one EOD row per instrument per session. It does not backfill 60-120 historical sessions, full intraday order-book history, or Codal filings yet.
- The EOD source must pass repeated validation before signals can be labelled executable.
- Daily prices are Rial. Convert to Toman only in the final presentation, retaining raw Rial values.

## Operational decision rule
No buy/sell instruction is produced unless the underlying data are fresh, complete enough, timestamped, unit-checked, and cross-validated. If those gates fail, report `DATA_INSUFFICIENT` and do not issue an order price.
