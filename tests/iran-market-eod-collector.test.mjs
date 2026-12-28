import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import worker from "../cloudflare/iran-market-eod-collector/index.js";

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "iran-market-eod-collector";
const REPOSITORY = "Mehran0960/iran-investment-intelligence";
const REPOSITORY_ID = "1483341084";
const OWNER_ID = "208072431";
const REF = "refs/heads/main";
const WORKFLOW = "Mehran0960/iran-investment-intelligence/.github/workflows/iran-market-eod-collector.yml@refs/heads/main";

function b64(value) {
  return Buffer.from(value).toString("base64url");
}

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001
});
const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: "collector-test-key", use: "sig", alg: "RS256" };

function makeToken(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: "collector-test-key" };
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
    jti: "collector-jti-" + Math.random().toString(36).slice(2),
    ...overrides
  };
  const input = b64(JSON.stringify(header)) + "." + b64(JSON.stringify(claims));
  const signature = sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
  return input + "." + signature;
}

function makeDb() {
  const used = new Set();
  return {
    batch: async statements => {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async first() {
          if (sql.includes("SELECT run_id FROM iran_source_runs")) return { run_id: "already-collected" };
          return null;
        },
        async run() {
          if (sql.includes("DELETE FROM iran_used_github_oidc_jti")) return { meta: { changes: 0 } };
          if (sql.includes("INSERT OR IGNORE INTO iran_used_github_oidc_jti")) {
            if (used.has(params[0])) return { meta: { changes: 0 } };
            used.add(params[0]);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        }
      };
    }
  };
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

test("health is public and does not expose market or personal account data", async () => {
  const response = await worker.fetch(new Request("https://example.test/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.writeRouteProtected, true);
});

test("the collection write route rejects requests without an OIDC token", async () => {
  const response = await worker.fetch(new Request("https://example.test/run", { method: "POST" }), { DB: makeDb() });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "UNAUTHORIZED" });
});

test("a valid owner token from the designated workflow can invoke the idempotent collector", async () => {
  const response = await worker.fetch(new Request("https://example.test/run", {
    method: "POST",
    headers: { authorization: "Bearer " + makeToken() }
  }), { DB: makeDb() });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(["TOO_EARLY", "ALREADY_COLLECTED"].includes(body.status));
});

test("scheduled OIDC events are accepted", async () => {
  const response = await worker.fetch(new Request("https://example.test/run", {
    method: "POST",
    headers: { authorization: "Bearer " + makeToken({ event_name: "schedule" }) }
  }), { DB: makeDb() });
  assert.equal(response.status, 200);
});

test("a collaborator cannot invoke the collector even with the correct repository workflow", async () => {
  const response = await worker.fetch(new Request("https://example.test/run", {
    method: "POST",
    headers: { authorization: "Bearer " + makeToken({ actor_id: "999999999" }) }
  }), { DB: makeDb() });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "OIDC_REJECTED" });
});

test("a token from a different workflow is rejected", async () => {
  const response = await worker.fetch(new Request("https://example.test/run", {
    method: "POST",
    headers: { authorization: "Bearer " + makeToken({ workflow_ref: "Mehran0960/iran-investment-intelligence/.github/workflows/other.yml@refs/heads/main" }) }
  }), { DB: makeDb() });
  assert.equal(response.status, 401);
});

test("an OIDC token cannot be replayed", async () => {
  const db = makeDb();
  const token = makeToken();
  const makeRequest = () => new Request("https://example.test/run", {
    method: "POST",
    headers: { authorization: "Bearer " + token }
  });
  const first = await worker.fetch(makeRequest(), { DB: db });
  assert.equal(first.status, 200);
  const second = await worker.fetch(makeRequest(), { DB: db });
  assert.equal(second.status, 409);
  assert.deepEqual(await second.json(), { error: "OIDC_TOKEN_REPLAYED" });
});
