# Shared market-intelligence integration

## Responsibility split

- `mofid-ai-trader` produces the cross-asset research context through its read-only `/trading-context` endpoint.
- Mofid and Tabdeal already have their own venue-side read-only adapters to this producer. Their market-data, account, fee, liquidity, paper-ledger and execution controls remain separate.
- This repository is the portfolio policy and risk-allocation layer. Its client is an optional read-only adapter for future cross-venue portfolio research, not a replacement for the existing Mofid or Tabdeal adapters.
- Global context is evidence only. It is never a BUY/SELL instruction, price feed, or execution authorization.

## Producer contract

`src/shared-market-context-client.mjs` consumes the existing producer schema: `schema_version`, `service`, `as_of_ms`, `status`, `freshness.quality_checks`, `market_regime`, and `decision_authority`. It intentionally does not require a separate purpose field that the deployed producer does not publish.

The client:
- accepts HTTPS endpoints only;
- validates service identity, schema version, timestamp and explicit no-order authority;
- rejects context older than 30 minutes by default or more than five minutes in the future;
- requires fresh monitor, quote, news, calendar and independent primary-source checks before marking context `READY`;
- treats AI interpretation as supplemental, not a required source of truth;
- returns `DEGRADED`, `STALE` or `UNAVAILABLE` without authorizing action when a gate fails.

Example:

```js
import { fetchSharedMarketContext } from "./shared-market-context-client.mjs";

const result = await fetchSharedMarketContext({
  baseUrl: process.env.SHARED_MARKET_INTELLIGENCE_URL
});

if (result.canInformResearch) {
  // Use as one research input alongside fresh venue-local data.
} else {
  // Keep the system in WAIT / research-only mode.
}
```

## Deployment and execution boundary

This repository's client is not yet wired into an automated portfolio action or any order path. The deployed Mofid and Tabdeal Workers independently consume the same producer through Cloudflare service bindings. No new Cron, credential, network egress or venue integration is required for that existing connection.

No order placement, transfer, withdrawal or leverage change is enabled by this adapter. Before portfolio-level automation consumes it, persist the exact context version used for each paper decision and validate its incremental value prospectively against venue-local-only baselines.
