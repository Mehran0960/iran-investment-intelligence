# Mofid research snapshots in shared D1

## Purpose

This is a read-only research bridge between the Mofid repository and the shared Iran/global market-intelligence database. It stores public TSETMC-derived flow observations and the Mofid daily opportunity scan. It does not import broker credentials, account holdings, orders, or personal portfolio data.

## Schema

Migration `migrations/0002_mofid_research_snapshots.sql` adds:

- `mofid_flow_scan_runs`: scan date/time, source freshness, selected-universe size and successful history-request coverage.
- `mofid_flow_asset_class_summary`: institutional/real-person flow proxies, turnover denominators and selected-turnover coverage by asset class.
- `mofid_flow_instrument_observations`: qualified multi-session flow watchlist observations keyed by exact TSETMC instrument code.
- `mofid_daily_scan_runs`: daily scanner regime, history coverage, shared-context status and paper-only execution flags.
- `mofid_daily_scan_candidates`: ranked research candidates and their next-session reference bands.

All live-order and broker-order fields are constrained to false/zero. The tables are additive and do not replace the EOD source tables.

## First validated seed

Trade date: **2026-12-14** (23 Azar 1405).

Source reports:
- Mofid after-hours historical capital-flow scan, GitHub Actions run 49221431474, attempt 2.
- Mofid daily opportunity scan (paper only), GitHub Actions run 49219140358, attempt 2.

Both runs completed successfully. The flow report requested historical ClientType data for 110 turnover-weighted instruments; all 110 requests succeeded. That is 100% request success within the selected sample, not 100% coverage of the entire market. Turnover coverage of the selected sample varied by class: equity 57.9%, fixed-income instruments 27.5%, other funds 25.7%, gold funds 93.8%, fixed-income funds 84.4%, energy 100%, and commodities 99.5%.

The first seed stored:
- 1 flow-scan run record and 7 asset-class summaries.
- 41 qualified instrument watchlist rows: the published top-20 accumulation and top-20 distribution lists, plus the Firoozeh candidate's flow observation.
- 1 daily-scan run record and 2 ranked research candidates.

The flow report's market-watch freshness field is `STALE` because the report was generated after the Tehran session had closed. The historical ClientType series covers the completed sessions; stale order-book/quote data is not promoted to live evidence.

## Interpretation safeguards

- Legal-person flow is a proxy for institutional behaviour, not identification of a named fund or investor.
- Real-person counterflow is a cross-check, not additive capital.
- Flow signals are not buy/sell instructions. `order_candidate=false` for every seeded row.
- The daily scanner produced two `momentum_20` research candidates, but zero Paper-eligible candidates. Only `breakout_20` was designated Paper-eligible in that run.
- Shared global context was `RESEARCH_CONTEXT_READY` for research, with global regime `RISK_OFF`; it cannot override local market or strategy gates.
- Live trading remains disabled; no broker account data was used and no broker order was submitted.

## Automation and current operational status

The following read-only path is now implemented:

1. The Mofid daily opportunity workflow publishes `data/latest-daily-opportunity-scan.json` using the GitHub Contents API after validating that live trading and private account data are disabled. The publication has completed successfully.
2. The after-hours flow workflow publishes `data/latest-afterhours-flow-scan.json` through the same Contents API path after validating `DATA_COVERAGE_OK` and no-order flags. The public file is seeded from the verified D1 snapshot; the latest recurring workflow run is still being verified.
3. Cloudflare Worker `mofid-cross-asset-watch` version **46** is deployed with D1/KV/AI bindings intact. On its existing full-collection cycle (15-minute cadence), it fetches these two public reports, validates age/schema/sample bounds/no-order flags, and inserts them into D1 idempotently by scan ID.
4. The Worker exposes `GET https://mofid-cross-asset-watch.m-hoseyni-6966.workers.dev/mofid-research`. The endpoint has been verified with HTTP 200 and returns the seeded flow run, seven asset-class summaries, accumulation/distribution watchlists, the daily run and its two research candidates.

The first verified automatic ingestion totals after the 20:30 UTC cycle are **2 flow runs, 14 asset-class summaries, 151 instrument observations, 2 daily-scan runs and 4 ranked candidate rows**. The 151 flow observation rows are the 41-row initial seed plus the latest complete 110-row report. The latest run is served from `/mofid-research` with every order-authority flag off.

The initial central D1 seed remains:
- 1 flow-scan run, 7 asset-class summaries and 41 watchlist observations.
- 1 daily-scan run and 2 ranked research candidates.

The first post-deployment scheduled refresh has not yet been observed. Until the next full Worker collection cycle reports a successful or idempotent sync, distinguish the verified endpoint/read path and configured automation from a verified recurring ingestion history.

## Interpretation and authority

- The Mofid-specific response is kept separate from shared `/trading-context`; Tabdeal does not inherit Iran-equity flow labels or Mofid candidates.
- All rows remain research-only. The Worker does not update candidate scores, paper eligibility, market regime, broker account state or orders.
- The endpoint always returns `research_only=true`, `affects_trade_direction=false`, `order_authorized=false`, and `live_orders_enabled=false`.
- Legal-person flows are institutional-behaviour proxies, not named-investor attribution; real-person counterflow is a cross-check, not additive capital.
- The 110/110 successful ClientType requests cover the selected turnover-weighted sample only, not the entire market. Class turnover coverage remains uneven.
