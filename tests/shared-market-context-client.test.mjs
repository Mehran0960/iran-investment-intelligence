import test from "node:test";
import assert from "node:assert/strict";
import { fetchSharedMarketContext } from "../src/shared-market-context-client.mjs";

const NOW = 1_800_000_000_000;

function payload(overrides = {}) {
  return {
    schema_version: 1,
    service: "mofid-cross-asset-watch",
    as_of_ms: NOW - 60_000,
    status: "RESEARCH_CONTEXT_READY",
    freshness: { quality_checks: {
      monitor: true, quotes: true, news: true, calendar: true,
      primary_sources: true, ai: false
    }},
    market_regime: { status: "RESEARCH_CONTEXT_ONLY", direction: "MIXED" },
    decision_authority: {
      buy_sell_instruction: null, order_authorized: false,
      live_orders_enabled: false, probability: null
    },
    ...overrides
  };
}

function mockFetch(body, { ok = true } = {}) {
  return async (url, init) => {
    assert.equal(url, "https://market.example/trading-context");
    assert.equal(init.method, "GET");
    assert.equal(init.headers.accept, "application/json");
    assert.equal(init.redirect, "error");
    return { ok, json: async () => body };
  };
}

test("accepts the actual producer contract without granting trading authority", async () => {
  const result = await fetchSharedMarketContext({
    baseUrl: "https://market.example", fetchImpl: mockFetch(payload()), nowMs: NOW
  });
  assert.equal(result.status, "READY");
  assert.equal(result.canInformResearch, true);
  assert.equal(result.context.decision_authority.order_authorized, false);
});

test("keeps a fresh but incomplete context visible as degraded", async () => {
  const result = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({
      status: "DEGRADED",
      freshness: { quality_checks: { monitor: true, quotes: false } }
    })),
    nowMs: NOW
  });
  assert.equal(result.status, "DEGRADED");
  assert.equal(result.canInformResearch, false);
  assert.ok(result.context);
});

test("rejects stale context and hides it from downstream research", async () => {
  const result = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({ as_of_ms: NOW - 31 * 60_000 })),
    nowMs: NOW
  });
  assert.equal(result.status, "STALE");
  assert.equal(result.context, null);
  assert.equal(result.canInformResearch, false);
});

test("rejects timestamps too far in the future", async () => {
  const result = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({ as_of_ms: NOW + 6 * 60_000 })),
    nowMs: NOW
  });
  assert.equal(result.reason, "INVALID_CONTEXT_TIMESTAMP");
  assert.equal(result.context, null);
});

test("rejects any upstream attempt to claim order authority", async () => {
  const result = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({ decision_authority: {
      buy_sell_instruction: "BUY", order_authorized: true,
      live_orders_enabled: true, probability: null
    }})),
    nowMs: NOW
  });
  assert.equal(result.reason, "DECISION_AUTHORITY_CONTRACT_VIOLATION");
  assert.equal(result.context, null);
});

test("rejects malformed producer identity and authority payloads", async () => {
  const badService = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({ service: "other-worker" })),
    nowMs: NOW
  });
  const badAuthority = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: mockFetch(payload({ decision_authority: {
      buy_sell_instruction: null, order_authorized: false,
      live_orders_enabled: false, probability: 0.9
    }})),
    nowMs: NOW
  });
  assert.equal(badService.reason, "INVALID_CONTEXT_CONTRACT");
  assert.equal(badAuthority.reason, "DECISION_AUTHORITY_CONTRACT_VIOLATION");
});

test("fails closed on source errors and invalid URLs", async () => {
  const failed = await fetchSharedMarketContext({
    baseUrl: "https://market.example",
    fetchImpl: async () => { throw new Error("network down"); },
    nowMs: NOW
  });
  const invalid = await fetchSharedMarketContext({
    baseUrl: "http://market.example", fetchImpl: mockFetch(payload()), nowMs: NOW
  });
  assert.equal(failed.reason, "SOURCE_REQUEST_FAILED");
  assert.equal(invalid.reason, "INVALID_BASE_URL");
  assert.equal(failed.canInformResearch, false);
  assert.equal(invalid.canInformResearch, false);
});
