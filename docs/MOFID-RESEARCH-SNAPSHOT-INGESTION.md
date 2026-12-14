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

## Automation boundary

The 2026-12-14 seed was transferred from the successful GitHub Actions artifacts and verified in D1. **Recurring automatic publication from the Mofid workflow into these tables is not yet enabled.** The next integration step must provide an authenticated or otherwise controlled ingestion path, preserve scan provenance/idempotency, and test that failed or duplicate deliveries cannot overwrite valid evidence. Until that is done, treat these rows as an initial central snapshot, not a continuous Mofid feed.
