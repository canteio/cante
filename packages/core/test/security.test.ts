import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createCante, memoryStore, DEVICE_GRANT, JWT_BEARER_GRANT, type CanteConfig } from "@canteio/core";

const origin = "https://app.example.com";
const clientId = "https://agent.example.net/client.json";
const redirectUri = "https://agent.example.net/callback";
const start = Date.parse("2027-01-01T00:00:00Z");

function setup(docs: Record<string, unknown> = {}, overrides: Partial<CanteConfig> = {}) {
  let time = start;
  const cante = createCante({
    origin,
    secret: "x".repeat(32),
    store: memoryStore(),
    serviceName: "Test",
    scopes: { read: "Read." },
    claim: { verificationPath: "/claim", scopes: { write: "Write." } },
    oauth: { consentPath: "/consent", devicePath: "/device" },
    apis: [{ type: "mcp", path: "/mcp", description: "Tools." }],
    now: () => time,
    fetchJson: async (url) => {
      if (!(url in docs)) throw new Error("not found");
      return docs[url];
    },
    ...overrides,
  });
  const post = (path: string, fields: Record<string, string>) =>
    cante.handle(new Request(origin + path, { method: "POST", body: String(new URLSearchParams(fields)) }));
  const status = async (token: string) => {
    const result = await cante.authorize(new Request(origin + "/x", { headers: { authorization: `Bearer ${token}` } }), "read");
    return result.ok ? 200 : result.response.status;
  };
  return { cante, post, status, advance: (s: number) => (time += s * 1000) };
}

const docs = {
  [clientId]: { client_id: clientId, client_name: "Example Agent", redirect_uris: [redirectUri] },
};

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function approve(t: ReturnType<typeof setup>, client = clientId, redirect = redirectUri) {
  const { verifier, challenge } = pkce();
  const query = new URLSearchParams({
    response_type: "code", client_id: client, redirect_uri: redirect, code_challenge_method: "S256", code_challenge: challenge,
  });
  const started = await t.cante.handle(new Request(`${origin}/oauth2/authorize?${query}`));
  const ticket = new URL(started.headers.get("location")!).searchParams.get("request")!;
  const back = new URL((await t.cante.decideAuthorization(ticket, "person-1", true))!);
  const redeem = () =>
    t.post("/oauth2/token", {
      grant_type: "authorization_code", code: back.searchParams.get("code")!, client_id: client, redirect_uri: redirect, code_verifier: verifier,
    });
  return { redeem };
}

test("a reused refresh token ends every token issued after it", async () => {
  const t = setup();
  const reg = await (await t.cante.handle(new Request(origin + "/agent/identity", { method: "POST", body: '{"type":"anonymous"}' }))).json();
  const first = await (await t.post("/oauth2/token", { grant_type: JWT_BEARER_GRANT, assertion: reg.identity_assertion })).json();
  const second = await (await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: first.refresh_token })).json();
  assert.equal(await t.status(second.access_token), 200);

  const reuse = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: first.refresh_token });
  assert.equal(reuse.status, 400);
  assert.equal(await t.status(second.access_token), 401, "the newer access token is gone");
  const next = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: second.refresh_token });
  assert.equal(next.status, 400, "the newer refresh token is gone");
  const again = await t.post("/oauth2/token", { grant_type: JWT_BEARER_GRANT, assertion: reg.identity_assertion });
  assert.equal(again.status, 200, "an auth.md agent can still sign in with its assertion");
});

test("for an OAuth client, refresh token reuse closes the sign-in", async () => {
  const t = setup(docs);
  const tokens = await (await (await approve(t)).redeem()).json();
  const fresh = await (await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId })).json();
  assert.ok(fresh.access_token);
  await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(await t.status(fresh.access_token), 401);
  assert.deepEqual(await t.cante.listAgents("person-1"), []);
});

test("an approval makes no account until the client redeems its code", async () => {
  const t = setup(docs);
  const { redeem } = await approve(t);
  assert.deepEqual(await t.cante.listAgents("person-1"), [], "nothing listed before the code is redeemed");
  assert.equal((await redeem()).status, 200);
  assert.equal((await t.cante.listAgents("person-1")).length, 1);

  const unused = await approve(t);
  t.advance(3 * 60);
  assert.equal((await t.cante.listAgents("person-1")).length, 1, "the unredeemed approval never shows");
  assert.equal((await unused.redeem()).status, 400);
});

test("one OAuth client can be revoked without touching the others", async () => {
  const other = "https://other.example.org/client.json";
  const t = setup({
    ...docs,
    [other]: { client_id: other, client_name: "Other", redirect_uris: ["https://other.example.org/cb"] },
  });
  const mine = await (await (await approve(t)).redeem()).json();
  const theirs = await (await (await approve(t, other, "https://other.example.org/cb")).redeem()).json();

  assert.equal(await t.cante.revokeClient(clientId), 1);
  assert.equal(await t.status(mine.access_token), 401);
  assert.equal(await t.status(theirs.access_token), 200, "the other client keeps working");
  const refresh = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: mine.refresh_token, client_id: clientId });
  assert.equal(refresh.status, 400);
  const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri });
  const blocked = await t.cante.handle(new Request(`${origin}/oauth2/authorize?${query}`));
  assert.equal(blocked.status, 400);
  assert.match((await blocked.json()).error_description, /revoked/);
});

test("a registered client can be revoked on its own too", async () => {
  const t = setup();
  const register = async () =>
    (await t.cante.handle(new Request(origin + "/oauth2/register", { method: "POST", body: JSON.stringify({ redirect_uris: [redirectUri] }) }))).json();
  const a = await register();
  const b = await register();
  const tokensA = await (await (await approve(t, a.client_id)).redeem()).json();
  await t.cante.revokeClient(a.client_id);
  assert.equal(await t.status(tokensA.access_token), 401);
  const query = (id: string) => new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: redirectUri });
  assert.equal((await t.cante.handle(new Request(`${origin}/oauth2/authorize?${query(a.client_id)}`))).status, 400);
  assert.equal((await t.cante.handle(new Request(`${origin}/oauth2/authorize?${query(b.client_id)}`))).status, 302);
});

test("revoking an OAuth refresh token needs the client, and signs it out", async () => {
  const t = setup(docs);
  const tokens = await (await (await approve(t)).redeem()).json();
  assert.equal((await t.post("/oauth2/revoke", { token: tokens.refresh_token })).status, 401);
  assert.equal(await t.status(tokens.access_token), 200);
  const out = await t.post("/oauth2/revoke", { token: tokens.refresh_token, token_type_hint: "refresh_token", client_id: clientId });
  assert.equal(out.status, 200);
  assert.equal(await t.status(tokens.access_token), 401, "the access token goes with it");
  assert.deepEqual(await t.cante.listAgents("person-1"), []);
});

test("device sign-in: the person types the code, the agent polls for tokens", async () => {
  const t = setup(docs);
  const meta = await (await t.cante.handle(new Request(origin + "/.well-known/oauth-authorization-server"))).json();
  assert.equal(meta.device_authorization_endpoint, origin + "/oauth2/device_authorization");
  assert.ok(meta.grant_types_supported.includes(DEVICE_GRANT));

  const res = await t.post("/oauth2/device_authorization", { client_id: clientId, scope: "read write" });
  const started = await res.json();
  assert.equal(res.status, 200, JSON.stringify(started));
  assert.match(started.user_code, /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  assert.equal(started.verification_uri, origin + "/device");
  assert.equal(started.verification_uri_complete, `${origin}/device?code=${started.user_code}`, "one tap, then check the code");
  assert.equal(started.interval, 5);

  const poll = () => t.post("/oauth2/token", { grant_type: DEVICE_GRANT, device_code: started.device_code, client_id: clientId });
  assert.equal((await (await poll()).json()).error, "authorization_pending");
  assert.equal((await (await poll()).json()).error, "slow_down");
  assert.deepEqual(await t.cante.listAgents("person-1"), []);

  const pending = await t.cante.lookupDevice(started.user_code.toLowerCase(), "person-1");
  assert.equal(pending?.clientHost, "agent.example.net");
  assert.deepEqual(pending?.scopes, { read: "Read.", write: "Write." });
  assert.equal(await t.cante.lookupClaim(started.user_code, "person-1"), null, "not a claim code");
  assert.equal(await t.cante.decideDevice(started.user_code, "person-1", true), true);
  assert.equal(await t.cante.decideDevice(started.user_code, "person-1", true), false, "decided once");

  t.advance(5);
  assert.equal((await t.post("/oauth2/token", { grant_type: DEVICE_GRANT, device_code: started.device_code })).status, 401, "the client must identify itself");
  t.advance(5);
  const done = await poll();
  const tokens = await done.json();
  assert.equal(done.status, 200, JSON.stringify(tokens));
  assert.equal(tokens.scope, "read write");
  assert.equal(await t.status(tokens.access_token), 200);
  assert.equal((await t.cante.listAgents("person-1")).length, 1);
  t.advance(5);
  assert.equal((await poll()).status, 400, "the device code works once");
});

test("device sign-in: declined, expired and unknown requests", async () => {
  const t = setup(docs);
  const begin = async () => (await t.post("/oauth2/device_authorization", { client_id: clientId })).json();
  const poll = (code: string) => t.post("/oauth2/token", { grant_type: DEVICE_GRANT, device_code: code, client_id: clientId });

  const declined = await begin();
  await t.cante.decideDevice(declined.user_code, "person-1", false);
  assert.equal((await (await poll(declined.device_code)).json()).error, "access_denied");

  const late = await begin();
  t.advance(11 * 60);
  assert.equal(await t.cante.lookupDevice(late.user_code, "person-1"), null);
  assert.equal((await (await poll(late.device_code)).json()).error, "expired_token");

  assert.equal((await t.post("/oauth2/device_authorization", { client_id: "https://nobody.example/c.json" })).status, 401);
  assert.equal((await t.post("/oauth2/device_authorization", { client_id: clientId, scope: "admin" })).status, 400);
  const claim = await t.cante.handle(new Request(origin + "/agent/identity/claim", { method: "POST", body: JSON.stringify({ claim_token: late.device_code }) }));
  assert.equal(claim.status, 400, "a device code is not a claim token");

  const off = setup(docs, { oauth: { consentPath: "/consent" } });
  assert.equal((await off.post("/oauth2/device_authorization", { client_id: clientId })).status, 404);
});

test("poppy.json offers sign-in with OAuth, with scope hints", async () => {
  const t = setup(docs, { scopeHints: { read: { changes: "none", personal_data: false } } });
  const poppy = await (await t.cante.handle(new Request(origin + "/.well-known/poppy.json"))).json();
  assert.equal(poppy.auth.disabled, undefined);
  assert.deepEqual(poppy.auth.scopes, { read: "Read.", write: "Write." });
  assert.deepEqual(poppy.auth.scope_hints, { read: { changes: "none", personal_data: false } });

  const plain = setup({}, { oauth: undefined, claim: undefined });
  assert.equal((await (await plain.cante.handle(new Request(origin + "/.well-known/poppy.json"))).json()).auth.disabled, true);
  assert.throws(() => setup({}, { scopeHints: { nope: { changes: "none", personal_data: false } } }), /unknown scope/);
  assert.throws(() => setup({}, { scopeHints: { read: { changes: "maybe" as "none", personal_data: false } } }), /changes/);
});

test("client assertions last at most five minutes and name one audience", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
  const t = setup({
    [clientId]: { ...docs[clientId], token_endpoint_auth_method: "private_key_jwt", jwks_uri: "https://agent.example.net/jwks.json" },
    "https://agent.example.net/jwks.json": { keys: [jwk] },
  });
  const sign = (aud: string | string[], seconds: number) =>
    new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "k1" }).setIssuer(clientId).setSubject(clientId)
      .setAudience(aud).setJti(crypto.randomUUID()).setIssuedAt(start / 1000).setExpirationTime(start / 1000 + seconds).sign(privateKey);
  const device = async (assertion: string) =>
    t.post("/oauth2/device_authorization", {
      client_id: clientId, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: assertion,
    });
  assert.equal((await device(await sign(origin, 600))).status, 401, "ten minutes is too long");
  assert.equal((await device(await sign([origin], 300))).status, 401, "aud must be a single string");
  assert.equal((await device(await sign(origin, 300))).status, 200);
});

async function signIn(t: ReturnType<typeof setup>) {
  const reg = await (await t.cante.handle(new Request(origin + "/agent/identity", { method: "POST", body: '{"type":"anonymous"}' }))).json();
  return (await t.post("/oauth2/token", { grant_type: JWT_BEARER_GRANT, assertion: reg.identity_assertion })).json();
}

test("a refresh past the token quota waits instead of ending the sign-in", async () => {
  const t = setup({}, { limits: { tokensPerAccountPerHour: 2 } });
  const first = await signIn(t);
  const second = await (await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: first.refresh_token })).json();

  const limited = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: second.refresh_token });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "3600");
  const again = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: second.refresh_token });
  assert.equal(again.status, 429, "a retry inside the window is still only rate limited");

  t.advance(3600);
  const later = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: second.refresh_token });
  assert.equal(later.status, 200, "the same refresh token works once the window passes");
});

test("a refresh asking for a scope it lacks leaves the refresh token usable", async () => {
  const t = setup();
  const first = await signIn(t);
  const bad = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: first.refresh_token, scope: "write" });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_scope");
  const good = await t.post("/oauth2/token", { grant_type: "refresh_token", refresh_token: first.refresh_token });
  assert.equal(good.status, 200);
});

test("a spent registration quota says when to come back", async () => {
  const t = setup({}, { limits: { registrationsPerHour: 1 } });
  const register = () => t.cante.handle(new Request(origin + "/agent/identity", { method: "POST", body: '{"type":"anonymous"}' }));
  assert.ok((await register()).ok);
  const limited = await register();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "3600");
});
