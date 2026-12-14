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
- `iran_daily_bars`: daily OHLCV-like rows sourced from TSETMC's date-scoped daily-history endpoint.
- `iran_market_daily_context`: breadth and index context.
- `iran_codal_filings`: reserved for normalized Codal disclosures.
- `iran_source_runs`: source-health audit trail.

Existing tables and workers are not replaced.

## Collection workflow
- GitHub Actions workflow: `.github/workflows/iran-market-eod-collector.yml`.
- Schedule: 14:00 Tehran time, Saturday through Wednesday; manual dispatch is also enabled. The 30-minute post-close buffer is intended to include the closing-trade phase and allow final daily records to settle.
- The workflow invokes the Cloudflare Worker `iran-market-eod-collector`; the Worker has a direct D1 binding and writes to the database without exposing a D1 API token to GitHub.
- The Worker uses TSETMC `ClosingPrice/GetInstrmentsHistoryInDay/{YYYYMMDD}`, validates at least 25 records with positive closing prices, refuses collection before 14:00 Tehran time, normalizes Rial prices, and writes snapshots, daily bars, market breadth, and a source-run audit row.
- The collector is idempotent per Tehran trade date: after a successful run, additional calls for that date return `ALREADY_COLLECTED`.
- The Cloudflare account has reached its Workers Free cron-trigger limit, so GitHub Actions provides the daily trigger. No additional Cloudflare cron was added.
- The previous `CLOUDFLARE_API_TOKEN` GitHub secret is no longer used by this workflow; the Worker writes through its D1 binding.

## First end-to-end validation
- Trade date: 2026-12-14.
- Source: `tsetmc-cdn-eod-history`.
- Valid instruments persisted: 2,621.
- D1 verification: 2,621 rows in `iran_eod_snapshots`, 2,621 in `iran_daily_bars`, one market-context row, and one successful source-run audit row.
- The GitHub Actions-to-Worker bridge also completed successfully. This confirms one successful session, not yet long-term source reliability.

## Known limitations
- TSETMC CDN endpoints are public but undocumented/unstable; official `webgw.tse.ir` has been observed to be unreachable from some non-Iran egress locations.
- Current Worker `mofid-market-monitor` only collects intraday data during the Tehran equity session and currently records upstream 530/timeouts; this EOD workflow is a separate GitHub-runner route.
- This first collector captures one EOD row per instrument per session. It does not backfill 60-120 historical sessions, full intraday order-book history, or Codal filings yet.
- The EOD source must pass repeated validation before signals can be labelled executable.
- Daily prices are Rial. Convert to Toman only in the final presentation, retaining raw Rial values.

## Operational decision rule
No buy/sell instruction is produced unless the underlying data are fresh, complete enough, timestamped, unit-checked, and cross-validated. If those gates fail, report `DATA_INSUFFICIENT` and do not issue an order price.
