# Shared market-intelligence integration

## Responsibility split

- `mofid-ai-trader` remains the producer of cross-asset research context through its read-only `/trading-context` endpoint.
- This repository remains the personal portfolio policy and risk-allocation layer.
- Mofid and Tabdeal keep independent market-data, account, fee, liquidity, order and execution adapters. A global macro context is not a substitute for venue-local confirmation.
- The shared context is research evidence only. It is never a BUY/SELL instruction or an execution authorization.

## Read-only client

`src/shared-market-context-client.mjs` reads the producer endpoint using the base URL supplied at runtime through `SHARED_MARKET_INTELLIGENCE_URL`. Do not commit the Worker URL, credentials, API tokens, or account data to this public repository.

The client:
- accepts HTTPS endpoints only;
- validates service identity, schema version, purpose and timestamps;
- rejects context older than 30 minutes by default or more than five minutes in the future;
- requires fresh monitor, quote, news, calendar and independent primary-source quality checks before marking context `READY`;
- treats AI interpretation as supplemental, not a required source of truth;
- rejects any upstream payload that claims order authority;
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

## Not yet connected to execution

This is an integration boundary and tested client, not a live deployment. No Mofid or Tabdeal order path consumes this client yet. Before either adapter uses it, add venue-specific freshness checks, persist the exact context version used for each paper decision, and validate the combined system prospectively. No order placement, transfer, withdrawal or leverage change is enabled by this integration.
