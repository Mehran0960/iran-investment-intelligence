const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "iran-investment-private-state";
const EXPECTED_REPOSITORY = "Mehran0960/iran-investment-intelligence";
const EXPECTED_REPOSITORY_ID = "1483341084";
const EXPECTED_OWNER_ID = "208072431";
const EXPECTED_REF = "refs/heads/main";
const EXPECTED_WORKFLOW = "Mehran0960/iran-investment-intelligence/.github/workflows/private-state-sync.yml@refs/heads/main";
const MAX_BODY_BYTES = 65_536;
const MAX_TOKEN_AGE_SECONDS = 600;
const encoder = new TextEncoder();
let jwksCache = null;
let jwksFetchedAt = 0;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "pragma": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    }
  });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getJwks() {
  const now = Date.now();
  if (jwksCache && now - jwksFetchedAt < 10 * 60 * 1000) return jwksCache;

  const response = await fetch(ISSUER + "/.well-known/jwks", {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("OIDC_JWKS_UNAVAILABLE");

  const payload = await response.json();
  if (!Array.isArray(payload.keys)) throw new Error("OIDC_JWKS_INVALID");
  jwksCache = payload;
  jwksFetchedAt = now;
  return payload;
}

async function verifyGitHubOidc(token) {
  if (typeof token !== "string" || token.length > 12_000) throw new Error("OIDC_TOKEN_INVALID");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("OIDC_TOKEN_INVALID");

  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch {
    throw new Error("OIDC_TOKEN_INVALID");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("OIDC_ALGORITHM_REJECTED");
  const jwks = await getJwks();
  const jwk = jwks.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) throw new Error("OIDC_SIGNING_KEY_NOT_FOUND");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const validSignature = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" },
    publicKey,
    decodeBase64Url(parts[2]),
    encoder.encode(parts[0] + "." + parts[1])
  );
  if (!validSignature) throw new Error("OIDC_SIGNATURE_INVALID");

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER) throw new Error("OIDC_ISSUER_REJECTED");
  if (!audiences.includes(AUDIENCE)) throw new Error("OIDC_AUDIENCE_REJECTED");
  if (claims.repository !== EXPECTED_REPOSITORY) throw new Error("OIDC_REPOSITORY_REJECTED");
  if (String(claims.repository_id) !== EXPECTED_REPOSITORY_ID) throw new Error("OIDC_REPOSITORY_ID_REJECTED");
  if (String(claims.repository_owner_id) !== EXPECTED_OWNER_ID) throw new Error("OIDC_OWNER_ID_REJECTED");
  if (String(claims.actor_id) !== EXPECTED_OWNER_ID) throw new Error("OIDC_ACTOR_REJECTED");
  if (claims.ref !== EXPECTED_REF) throw new Error("OIDC_REF_REJECTED");
  if (claims.workflow_ref !== EXPECTED_WORKFLOW) throw new Error("OIDC_WORKFLOW_REJECTED");
  if (claims.event_name !== "workflow_dispatch") throw new Error("OIDC_EVENT_REJECTED");
  if (!Number.isFinite(claims.exp) || claims.exp <= now) throw new Error("OIDC_EXPIRED");
  if (Number.isFinite(claims.nbf) && claims.nbf > now + 30) throw new Error("OIDC_NOT_YET_VALID");
  if (!Number.isFinite(claims.iat) || claims.iat > now + 30 || now - claims.iat > MAX_TOKEN_AGE_SECONDS) {
    throw new Error("OIDC_ISSUED_AT_REJECTED");
  }
  if (typeof claims.jti !== "string" || claims.jti.length < 8 || claims.jti.length > 256) {
    throw new Error("OIDC_JTI_INVALID");
  }
  return { jti: claims.jti, issuedAt: claims.iat };
}

async function consumeToken(db, tokenClaims) {
  const now = Date.now();
  const results = await db.batch([
    db.prepare("DELETE FROM wealth_used_github_oidc_jti WHERE expires_at_ms < ?").bind(now),
    db.prepare("INSERT OR IGNORE INTO wealth_used_github_oidc_jti (jti, expires_at_ms) VALUES (?, ?)")
      .bind(tokenClaims.jti, (tokenClaims.issuedAt + MAX_TOKEN_AGE_SECONDS) * 1000)
  ]);
  if (Number(results?.[1]?.meta?.changes || 0) !== 1) throw new Error("OIDC_TOKEN_REPLAYED");
}

async function readJson(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("INVALID_JSON");
  }
}

function isSafeInteger(value, minimum = 0) {
  return Number.isSafeInteger(value) && value >= minimum;
}

function validateProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("PROFILE_INVALID");
  const allowed = new Set([
    "profileVersion",
    "currency",
    "monthlyEssentialExpensesToman",
    "startingCapitalToman",
    "weeklySavingsToman",
    "riskTolerance",
    "automationPreference",
    "emergencyReserveBalanceToman",
    "emergencyReserveTargetMonths",
    "liveTradingEnabled",
    "verifiedAt",
    "source"
  ]);
  if (Object.keys(input).some(key => !allowed.has(key))) throw new Error("PROFILE_FIELD_REJECTED");

  if (input.profileVersion !== 1 || input.currency !== "TOMAN") throw new Error("PROFILE_VERSION_OR_CURRENCY_REJECTED");
  if (!isSafeInteger(input.monthlyEssentialExpensesToman, 1)) throw new Error("MONTHLY_EXPENSES_INVALID");
  if (!isSafeInteger(input.startingCapitalToman, 0)) throw new Error("STARTING_CAPITAL_INVALID");
  if (!isSafeInteger(input.weeklySavingsToman, 0)) throw new Error("WEEKLY_SAVINGS_INVALID");
  if (!["low", "moderate", "high"].includes(input.riskTolerance)) throw new Error("RISK_TOLERANCE_INVALID");
  if (!["manual_approval", "automatic_after_official_api_and_risk_validation"].includes(input.automationPreference)) {
    throw new Error("AUTOMATION_PREFERENCE_INVALID");
  }
  if (input.emergencyReserveBalanceToman !== null && !isSafeInteger(input.emergencyReserveBalanceToman, 0)) {
    throw new Error("EMERGENCY_RESERVE_INVALID");
  }
  if (!isSafeInteger(input.emergencyReserveTargetMonths, 1) || input.emergencyReserveTargetMonths > 12) {
    throw new Error("RESERVE_TARGET_INVALID");
  }
  if (input.liveTradingEnabled !== false) throw new Error("LIVE_TRADING_MUST_REMAIN_DISABLED");
  if (typeof input.verifiedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.verifiedAt)) {
    throw new Error("PROFILE_VERIFICATION_DATE_INVALID");
  }
  if (input.source !== "user_reported") throw new Error("PROFILE_SOURCE_INVALID");

  return {
    profileVersion: 1,
    currency: "TOMAN",
    monthlyEssentialExpensesToman: input.monthlyEssentialExpensesToman,
    startingCapitalToman: input.startingCapitalToman,
    weeklySavingsToman: input.weeklySavingsToman,
    riskTolerance: input.riskTolerance,
    automationPreference: input.automationPreference,
    emergencyReserveBalanceToman: input.emergencyReserveBalanceToman,
    emergencyReserveTargetMonths: input.emergencyReserveTargetMonths,
    liveTradingEnabled: false,
    verifiedAt: input.verifiedAt,
    source: "user_reported"
  };
}

function validateLedgerEntry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("LEDGER_ENTRY_INVALID");
  const allowed = new Set(["idempotencyKey", "occurredAtMs", "entryType", "bucket", "direction", "amountToman", "source"]);
  if (Object.keys(input).some(key => !allowed.has(key))) throw new Error("LEDGER_FIELD_REJECTED");

  if (typeof input.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
    throw new Error("IDEMPOTENCY_KEY_INVALID");
  }
  if (![
    "INITIAL_FUNDING", "WEEKLY_CONTRIBUTION", "WITHDRAWAL",
    "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT", "FEE"
  ].includes(input.entryType)) throw new Error("LEDGER_ENTRY_TYPE_INVALID");
  if (![
    "emergency_reserve", "mofid_bourse_accumulation",
    "tabdeal_crypto_accumulation", "unallocated_cash"
  ].includes(input.bucket)) throw new Error("LEDGER_BUCKET_INVALID");
  if (!["IN", "OUT"].includes(input.direction)) throw new Error("LEDGER_DIRECTION_INVALID");
  if (!isSafeInteger(input.amountToman, 1)) throw new Error("LEDGER_AMOUNT_INVALID");
  const occurredAtMs = input.occurredAtMs === undefined ? Date.now() : input.occurredAtMs;
  if (!isSafeInteger(occurredAtMs, 1) || occurredAtMs > Date.now() + 5 * 60 * 1000) {
    throw new Error("LEDGER_TIME_INVALID");
  }
  if (!["user_reported", "reconciled", "system"].includes(input.source)) throw new Error("LEDGER_SOURCE_INVALID");

  return {
    idempotencyKey: input.idempotencyKey,
    occurredAtMs,
    entryType: input.entryType,
    bucket: input.bucket,
    direction: input.direction,
    amountToman: input.amountToman,
    source: input.source
  };
}

async function getPrivateStatus(db) {
  const [profile, ledger] = await Promise.all([
    db.prepare("SELECT profile_key FROM wealth_profile WHERE profile_key = 'owner' LIMIT 1").first(),
    db.prepare("SELECT COUNT(*) AS entry_count FROM wealth_ledger").first()
  ]);
  return {
    ok: true,
    profileConfigured: Boolean(profile),
    ledgerHasEntries: Number(ledger?.entry_count || 0) > 0,
    privateDataWithheld: true,
    automaticOrdersEnabled: false,
    liveTradingEnabled: false
  };
}

async function routePrivateRequest(request, env, url) {
  const db = env.DB;
  if (!db) return json({ error: "PRIVATE_STORE_UNAVAILABLE" }, 503);

  if (request.method === "GET" && url.pathname === "/status") {
    return json(await getPrivateStatus(db));
  }

  if (request.method === "GET" && url.pathname === "/profile") {
    const row = await db.prepare("SELECT profile_json, updated_at_ms FROM wealth_profile WHERE profile_key = 'owner' LIMIT 1").first();
    if (!row) return json({ configured: false, profile: null });
    return json({ configured: true, profile: JSON.parse(row.profile_json), updatedAtMs: row.updated_at_ms });
  }

  if (request.method === "PUT" && url.pathname === "/profile") {
    const body = await readJson(request);
    const profile = validateProfile(body.profile);
    const now = Date.now();
    await db.prepare(
      "INSERT INTO wealth_profile (profile_key, profile_json, updated_at_ms) VALUES ('owner', ?, ?) " +
      "ON CONFLICT(profile_key) DO UPDATE SET profile_json = excluded.profile_json, updated_at_ms = excluded.updated_at_ms"
    ).bind(JSON.stringify(profile), now).run();
    return json({ saved: true, privateValuesReturned: false, updatedAtMs: now });
  }

  if (request.method === "POST" && url.pathname === "/ledger") {
    const body = await readJson(request);
    const entry = validateLedgerEntry(body.entry);
    const now = Date.now();
    const eventId = crypto.randomUUID();
    const result = await db.prepare(
      "INSERT OR IGNORE INTO wealth_ledger " +
      "(event_id, idempotency_key, occurred_at_ms, entry_type, bucket, direction, amount_toman, source, created_at_ms) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      eventId,
      entry.idempotencyKey,
      entry.occurredAtMs,
      entry.entryType,
      entry.bucket,
      entry.direction,
      entry.amountToman,
      entry.source,
      now
    ).run();
    const inserted = Number(result?.meta?.changes || 0) === 1;
    return json({ accepted: inserted, duplicate: !inserted, eventId: inserted ? eventId : null });
  }

  if (request.method === "GET" && url.pathname === "/ledger") {
    const requested = Number(url.searchParams.get("limit") || 100);
    const limit = Number.isSafeInteger(requested) ? Math.min(200, Math.max(1, requested)) : 100;
    const result = await db.prepare(
      "SELECT event_id, occurred_at_ms, entry_type, bucket, direction, amount_toman, source " +
      "FROM wealth_ledger ORDER BY occurred_at_ms DESC, created_at_ms DESC LIMIT ?"
    ).bind(limit).all();
    return json({ entries: result.results || [] });
  }

  if (request.method === "GET" && url.pathname === "/summary") {
    const result = await db.prepare(
      "SELECT bucket, SUM(CASE WHEN direction = 'IN' THEN amount_toman ELSE -amount_toman END) AS balance_toman, " +
      "COUNT(*) AS entry_count FROM wealth_ledger GROUP BY bucket ORDER BY bucket"
    ).all();
    return json({ balances: result.results || [], currency: "TOMAN", liveTradingEnabled: false });
  }

  return json({ error: "NOT_FOUND" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ service: "iran-investment-private-state", status: "ok", privateDataReturned: false });
    }

    const authorization = request.headers.get("authorization") || "";
    const match = authorization.match(/^Bearer ([A-Za-z0-9._-]+)$/);
    if (!match) return json({ error: "UNAUTHORIZED" }, 401);

    let tokenClaims;
    try {
      tokenClaims = await verifyGitHubOidc(match[1]);
    } catch {
      return json({ error: "OIDC_REJECTED" }, 401);
    }

    if (!env.DB) return json({ error: "PRIVATE_STORE_UNAVAILABLE" }, 503);
    try {
      await consumeToken(env.DB, tokenClaims);
      return await routePrivateRequest(request, env, url);
    } catch (error) {
      const code = String(error?.message || "INTERNAL_ERROR");
      if (["BODY_TOO_LARGE", "INVALID_JSON"].includes(code)) return json({ error: code }, 400);
      if (code === "OIDC_TOKEN_REPLAYED") return json({ error: code }, 409);
      if (/^(PROFILE_|MONTHLY_|STARTING_|WEEKLY_|RISK_|AUTOMATION_|EMERGENCY_|RESERVE_|LIVE_|LEDGER_|IDEMPOTENCY_|PROFILE_SOURCE)/.test(code)) {
        return json({ error: code }, 400);
      }
      return json({ error: "INTERNAL_ERROR" }, 500);
    }
  }
};