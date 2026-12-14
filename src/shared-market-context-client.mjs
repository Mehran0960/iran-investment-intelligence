const DEFAULT_MAX_AGE_MS = 30 * 60_000;
const MAX_FUTURE_SKEW_MS = 5 * 60_000;
const REQUIRED_QUALITY_CHECKS = [
  "monitor",
  "quotes",
  "news",
  "calendar",
  "primary_sources"
];

function unavailable(reason) {
  return Object.freeze({
    status: "UNAVAILABLE",
    reason,
    capturedAtMs: null,
    ageMs: null,
    canInformResearch: false,
    context: null
  });
}

/**
 * Read the shared cross-asset research context.
 *
 * This adapter is deliberately read-only. It never interprets headlines as
 * orders, never creates a BUY/SELL instruction, and fails closed on stale,
 * malformed, degraded, or authority-bearing payloads.
 */
export async function fetchSharedMarketContext({
  baseUrl,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS
} = {}) {
  if (typeof fetchImpl !== "function" ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) {
    return unavailable("INVALID_CLIENT_CONFIGURATION");
  }

  let endpoint;
  try {
    endpoint = new URL(baseUrl);
    if (endpoint.protocol !== "https:" || endpoint.username ||
        endpoint.password || endpoint.search || endpoint.hash ||
        (endpoint.pathname !== "/" && endpoint.pathname !== "")) {
      return unavailable("INVALID_BASE_URL");
    }
    endpoint.pathname = "/trading-context";
  } catch {
    return unavailable("INVALID_BASE_URL");
  }

  let response;
  try {
    response = await fetchImpl(endpoint.toString(), {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error"
    });
  } catch {
    return unavailable("SOURCE_REQUEST_FAILED");
  }

  if (!response || response.ok !== true) {
    return unavailable("SOURCE_HTTP_ERROR");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return unavailable("INVALID_JSON");
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      payload.schema_version !== 1 ||
      payload.service !== "mofid-cross-asset-watch" ||
      payload.purpose !== "SHARED_CROSS_ASSET_RESEARCH_CONTEXT_ONLY") {
    return unavailable("INVALID_CONTEXT_CONTRACT");
  }

  const capturedAtMs = payload.as_of_ms;
  if (!Number.isSafeInteger(capturedAtMs) || capturedAtMs <= 0 ||
      capturedAtMs > nowMs + MAX_FUTURE_SKEW_MS) {
    return unavailable("INVALID_CONTEXT_TIMESTAMP");
  }

  const ageMs = Math.max(0, nowMs - capturedAtMs);
  if (ageMs > maxAgeMs) {
    return Object.freeze({
      status: "STALE",
      reason: "CONTEXT_EXCEEDS_MAX_AGE",
      capturedAtMs,
      ageMs,
      canInformResearch: false,
      context: null
    });
  }

  const authority = payload.decision_authority;
  if (!authority || authority.order_authorized !== false ||
      authority.live_orders_enabled !== false ||
      authority.buy_sell_instruction !== null) {
    return unavailable("DECISION_AUTHORITY_CONTRACT_VIOLATION");
  }

  const checks = payload.freshness?.quality_checks;
  const qualityReady = REQUIRED_QUALITY_CHECKS.every(key => checks?.[key] === true);
  const researchReady =
    payload.status === "RESEARCH_CONTEXT_READY" &&
    payload.market_regime?.status === "RESEARCH_CONTEXT_ONLY" &&
    qualityReady;

  return Object.freeze({
    status: researchReady ? "READY" : "DEGRADED",
    reason: researchReady ? null : "REQUIRED_QUALITY_GATES_NOT_PASSED",
    capturedAtMs,
    ageMs,
    canInformResearch: researchReady,
    context: payload
  });
}

export { DEFAULT_MAX_AGE_MS, REQUIRED_QUALITY_CHECKS };
