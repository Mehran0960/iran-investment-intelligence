import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import worker from "../cloudflare/private-wealth-state/index.js";

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "iran-investment-private-state";
const REPOSITORY = "Mehran0960/iran-investment-intelligence";
const REPOSITORY_ID = "1483341084";
const OWNER_ID = "208072431";
const REF = "refs/heads/main";
const WORKFLOW = "Mehran0960/iran-investment-intelligence/.github/workflows/private-state-sync.yml@refs/heads/main";

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001
});
const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" };

function makeToken(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: "test-key" };
  const claims = {
    iss: ISSUER,
    aud: AUDIENCE,
    repository: REPOSITORY,
    repository_id: REPOSITORY_ID,
    repository_owner_id: OWNER_ID,
    actor_id: OWNER_ID,
    ref: REF,
    workflow_ref: WORKFLOW,
    event_name: "workflow_dispatch",
    iat: now,
    nbf: now - 1,
    exp: now + 300,
    jti: "test-jti-" + Math.random().toString(36).slice(2),
    ...overrides
  };
  const input = base64url(JSON.stringify(header)) + "." + base64url(JSON.stringify(claims));
  const signature = sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
  return input + "." + signature;
}

function makeDb() {
  const state = { profile: { profile_key: "owner", profile_json: "{}", updated_at_ms: Date.now() }, ledger: [], usedJtis: new Set() };
  const db = {
    batch: async statements => {
      const output = [];
      for (const statement of statements) output.push(await statement.run());
      return output;
    },
    prepare(sql) {
      let parameters = [];
      return {
        bind(...values) { parameters = values; return this; },
        async first() {
          if (sql.includes("FROM wealth_profile")) return state.profile;
          if (sql.includes("COUNT(*) AS entry_count")) return { entry_count: state.ledger.length };
          return null;
        },
        async all() {
          if (sql.includes("FROM wealth_ledger") && sql.includes("GROUP BY bucket")) return { results: [] };
          if (sql.includes("FROM wealth_ledger")) return { results: state.ledger.slice(0, parameters[0] || 100) };
          return { results: [] };
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO wealth_used_github_oidc_jti")) {
            const jti = parameters[0];
            if (state.usedJtis.has(jti)) return { meta: { changes: 0 } };
            state.usedJtis.add(jti);
            return { meta: { changes: 1 } };
          }
          if (sql.includes("INSERT INTO wealth_profile")) {
            state.profile = { profile_key: "owner", profile_json: parameters[0], updated_at_ms: parameters[1] };
            return { meta: { changes: 1 } };
          }
          if (sql.includes("INSERT OR IGNORE INTO wealth_ledger")) {
            state.ledger.push({ event_id: parameters[0], amount_toman: parameters[6] });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
      };
    }
  };
  return { db, state };
}

const originalFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = async url => {
    assert.equal(String(url), ISSUER + "/.well-known/jwks");
    return new Response(JSON.stringify({ keys: [publicJwk] }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
});
test.after(() => {
  globalThis.fetch = originalFetch;
});

test("public health endpoint does not expose private information", async () => {
  const response = await worker.fetch(new Request("https://example.test/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "ok");
  assert.equal(body.privateDataReturned, false);
});

test("private routes reject requests without an OIDC token", async () => {
  const response = await worker.fetch(new Request("https://example.test/status"), { DB: makeDb().db });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "UNAUTHORIZED" });
});

test("only the exact repository workflow can read the private status", async () => {
  const { db } = makeDb();
  const token = makeToken();
  const response = await worker.fetch(new Request("https://example.test/status", {
    headers: { authorization: "Bearer " + token }
  }), { DB: db });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.profileConfigured, true);
  assert.equal(body.privateDataWithheld, true);
  assert.equal(body.liveTradingEnabled, false);
});

test("a token from a different workflow is rejected", async () => {
  const { db } = makeDb();
  const token = makeToken({ workflow_ref: "Mehran0960/iran-investment-intelligence/.github/workflows/other.yml@refs/heads/main" });
  const response = await worker.fetch(new Request("https://example.test/status", {
    headers: { authorization: "Bearer " + token }
  }), { DB: db });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "OIDC_REJECTED" });
});
test("a workflow dispatched by anyone other than the repository owner is rejected", async () => {
  const { db } = makeDb();
  const token = makeToken({ actor_id: "999999999" });
  const response = await worker.fetch(new Request("https://example.test/status", {
    headers: { authorization: "Bearer " + token }
  }), { DB: db });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "OIDC_REJECTED" });
});
