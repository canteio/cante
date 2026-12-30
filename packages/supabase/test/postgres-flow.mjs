// Run by sql.sh: the full approval flow through postgresStore on a real database.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import pg from "pg";
import { createCante, CLAIM_GRANT, DEVICE_GRANT, JWT_BEARER_GRANT } from "@canteio/core";
import { postgresStore } from "@canteio/supabase";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query("truncate public.cante_counters");
let time = Date.now();
const origin = "https://app.example.com";
const clientId = "https://agent.example.net/client.json";
const redirectUri = "https://agent.example.net/cb";
const build = () =>
  createCante({
    origin,
    secret: "s".repeat(32),
    store: postgresStore(pool),
    serviceName: "pg",
    scopes: { read: "Read." },
    claim: { verificationPath: "/claim", scopes: { publish: "Publish." } },
    oauth: { consentPath: "/consent", devicePath: "/device" },
    fetchJson: async () => ({ client_id: clientId, client_name: "pg client", redirect_uris: [redirectUri] }),
    now: () => time,
  });
let cante = build();
const post = async (path, body) =>
  (await cante.handle(new Request(origin + path, { method: "POST", body }))).json();
const call = (token, scope) =>
  cante.authorize(new Request(origin, { headers: { authorization: `Bearer ${token}` } }), scope);

const reg = await post("/agent/identity", '{"type":"anonymous"}');
const old = await post("/oauth2/token", `grant_type=${JWT_BEARER_GRANT}&assertion=${reg.identity_assertion}`);
assert.ok((await call(old.access_token, "read")).ok);
const { claim } = await post("/agent/identity/claim", JSON.stringify({ claim_token: reg.claim_token }));
const decided = await Promise.all(["a", "b", "c", "d"].map((p) => cante.decideClaim(claim.user_code, p, true)));
assert.equal(decided.filter(Boolean).length, 1, "one owner under concurrency");
assert.equal((await call(old.access_token, "read")).ok, false);
time += 6000;
const granted = await post("/oauth2/token", `grant_type=${CLAIM_GRANT}&claim_token=${reg.claim_token}`);

cante = build(); // a restarted server keeps the account
const auth = await call(granted.access_token, "publish");
assert.ok(auth.ok && auth.agent.ownerId);
assert.equal((await cante.listAgents(auth.agent.ownerId)).length, 1);
await cante.revokeOwnedAgent(auth.agent.ownerId, auth.agent.accountId);
assert.equal((await call(granted.access_token, "publish")).ok, false);
const dump = JSON.stringify((await pool.query("select * from public.cante_accounts, public.cante_tokens")).rows);
for (const secret of [reg.claim_token, granted.access_token, granted.identity_assertion]) {
  assert.ok(!dump.includes(secret), "no plain-text secrets stored");
}

// OAuth: the approved client is stored with the account and survives a restart.
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const query = new URLSearchParams({
  response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256",
});
const start = await cante.handle(new Request(`${origin}/oauth2/authorize?${query}`));
const ticket = new URL(start.headers.get("location")).searchParams.get("request");
const code = new URL(await cante.decideAuthorization(ticket, "pg-person", true)).searchParams.get("code");
assert.deepEqual(await cante.listAgents("pg-person"), [], "no account until the code is redeemed");
cante = build();
const tokens = await post("/oauth2/token", String(new URLSearchParams({
  grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier,
})));
assert.ok((await call(tokens.access_token, "read")).ok);
assert.equal((await cante.listAgents("pg-person"))[0].clientId, clientId);

// Refresh reuse ends the sign-in.
const fresh = await post("/oauth2/token", String(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })));
await post("/oauth2/token", String(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })));
assert.equal((await call(fresh.access_token, "read")).ok, false);

// Device sign-in, then revoking the client blocks it.
const started = await post("/oauth2/device_authorization", `client_id=${encodeURIComponent(clientId)}`);
assert.ok(await cante.decideDevice(started.user_code, "pg-person", true));
const device = await post("/oauth2/token", String(new URLSearchParams({ grant_type: DEVICE_GRANT, device_code: started.device_code, client_id: clientId })));
assert.ok((await call(device.access_token, "read")).ok);
assert.equal(await cante.revokeClient(clientId), 2);
assert.equal((await call(device.access_token, "read")).ok, false);
const blocked = await post("/oauth2/device_authorization", `client_id=${encodeURIComponent(clientId)}`);
assert.equal(blocked.error, "invalid_client");

await cante.cleanup();
await pool.end();
console.log("PASS: approval, OAuth, device sign-in, refresh reuse, client revoke and restart through postgresStore");
