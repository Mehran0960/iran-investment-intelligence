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

Migration `migrations/0002_mofid_research_snapshots.sql` adds the read-only Mofid research tables documented in `docs/MOFID-RESEARCH-SNAPSHOT-INGESTION.md`: flow scan runs, asset-class summaries, instrument watchlist observations, daily opportunity runs and ranked research candidates. These tables are seeded with the 2026-12-14 successful Mofid scans; recurring automated publication is not yet enabled. All order-authority flags remain false.\n\nExisting tables and workers are not replaced.

## Collection workflow
- GitHub Actions workflow: `.github/workflows/iran-market-eod-collector.yml`.
- Schedule: 14:10 Tehran time, Saturday through Wednesday (10:40 UTC); manual dispatch is also enabled. GitHub Actions supplies the daily trigger because the Cloudflare Workers Free cron-trigger quota is already consumed; no additional Cloudflare Cron was added.
- The workflow obtains a short-lived GitHub OIDC token and calls the Cloudflare Worker. The Worker validates issuer/signature, audience, exact repository and owner IDs, owner actor ID, main branch, exact workflow path, event type and token age; each token ID is consumed once in D1.
- The Worker's `workers.dev` subdomain is enabled only to receive this authenticated request. `GET /health` discloses only service health; `POST /run` rejects requests without a valid OIDC token. No D1 API token or personal account data is exposed to GitHub.
- The Worker uses TSETMC `ClosingPrice/GetInstrmentsHistoryInDay/{YYYYMMDD}`, validates at least 25 records with positive closing prices, refuses collection before 14:00 Tehran time, normalizes Rial prices, and writes snapshots, daily bars, market breadth, and a source-run audit row.
- Raw snapshots retain multiple instrument classes, but market breadth is calculated only from eligible common-share and fund-unit identifiers; derivatives and debt securities are excluded. Percent change is set to null when the previous/closing price is an invalid placeholder (≤1 Rial).
- The collector is idempotent per Tehran trade date: after a successful run, additional calls for that date return `ALREADY_COLLECTED`. If both TSETMC mirrors fail validation, it records a `NO_DATA` source-run row and writes no price rows.
- The previous `CLOUDFLARE_API_TOKEN` GitHub secret is no longer used by this workflow; the Worker writes through its D1 binding.

## First end-to-end validation
- Trade date: 2026-12-14.
- Source: `tsetmc-cdn-eod-history`.
- Raw TSETMC records persisted: 2,621.
- D1 verification: 2,621 rows in `iran_eod_snapshots`, 2,621 current-session rows in `iran_daily_bars`, one market-context row, and one successful source-run audit row.
- After instrument and invalid-price filtering, the 2026-12-14 market context contains 921 eligible share/fund instruments: 648 advancers, 264 decliners, and 9 unchanged. 219 records with invalid price bases have no calculated percent change.
- The GitHub Actions-to-Worker bridge also completed successfully. This confirms one successful session, not yet long-term source reliability.

### Current feed freshness — 2026-12-28

- Before the authenticated scheduler deployment, the D1 audit contained six successful EOD runs; the latest trade date was **2026-12-14**. The market snapshot is therefore stale until a newer successful run is recorded.
- The OIDC-protected collector, one-use token table and GitHub schedule are now deployed. The first post-deployment manual run is still required to prove a live TSETMC fetch and D1 write.
- Until a recent same-day snapshot exists and passes the quality gates, downstream research must continue to report `DATA_INSUFFICIENT`; no trade signal or order price should be generated.

## Known limitations
- TSETMC CDN endpoints are public but undocumented/unstable; official `webgw.tse.ir` has been observed to be unreachable from some non-Iran egress locations.
- Current Worker `mofid-market-monitor` only collects intraday data during the Tehran equity session and currently records upstream 530/timeouts; this EOD workflow is a separate GitHub-runner route.
- A preliminary historical load currently contains 4,624 daily bars across only five sessions (2026-11-17 through 2026-12-13). This is far short of the 60-120-session target; historical endpoint availability was intermittent, so do not treat this sample as a sufficient trend history.
- No public historical-write endpoint is left enabled. The remaining backfill must be run through an authenticated/controlled pipeline.
- Full intraday order-book history and Codal filings are not yet integrated.
- The EOD source must pass repeated validation before signals can be labelled executable. The first Mofid flow/daily-scan seed is research-only and does not change this gate.
- Daily prices are Rial. Convert to Toman only in the final presentation, retaining raw Rial values.

## Operational decision rule
No buy/sell instruction is produced unless the underlying data are fresh, complete enough, timestamped, unit-checked, and cross-validated. If those gates fail, report `DATA_INSUFFICIENT` and do not issue an order price.


## Mofid research integration (read-only)

- The shared D1 database now includes additive Mofid research tables for after-hours historical ClientType flow, asset-class summaries, instrument watchlists, daily opportunity runs and ranked research candidates. Schema: `migrations/0002_mofid_research_snapshots.sql`.
- Cloudflare Worker `mofid-cross-asset-watch` version **44** exposes `GET /mofid-research`. The endpoint has been verified with HTTP 200 and currently reads the 2026-12-14 seed: 1 flow run, 7 class summaries, 41 instrument observations, 1 daily run and 2 non-paper-eligible research candidates.
- Mofid publishes the daily scan and after-hours flow report as public JSON snapshots. The flow report uses the GitHub Contents API body upload to avoid Git CLI argument limits for the full 110-instrument report. The next publication run is being verified.
- The Worker imports these reports on its existing 15-minute full collection cycle. The first scheduled post-deployment D1 refresh has not yet been observed; do not describe the recurring sync as long-term proven until it appears in the source audit/scan tables.
- The Mofid-only endpoint is intentionally separate from shared `/trading-context`; Tabdeal receives no Tehran-equity flow labels or Mofid candidates.
- These are research snapshots, not orders. No private account data is imported; every record keeps live-order and broker-order authority disabled. The 110/110 success metric describes the selected turnover-weighted sample, not the entire market.
- Mofid's after-hours flow scan is scheduled at 18:45 Tehran, followed by its daily opportunity review at 19:00 Tehran.


### Mofid ingestion verified — 2026-12-14 20:30 UTC

After the first scheduled attempt rejected seven explicitly incomplete ClientType rows, Mofid Worker version 46 was deployed. The 20:30 UTC full collection returned `flow.status=SYNCED` for the latest 110-observation report and `daily.status=UNCHANGED`. D1 now verifies two flow runs, 14 asset-class summaries, 151 instrument observations (41 initial-seed rows + 110 latest rows), two daily runs and four candidate rows.

The latest `/mofid-research` response is HTTP 200 and remains research-only. The shared `/trading-context` response remains independent of Tehran equity/fund flow data. No private broker data or orders are involved. One automatic sync confirms the integration path works; continue monitoring several consecutive sessions before treating the feed as operationally reliable.
