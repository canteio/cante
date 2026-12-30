import assert from "node:assert/strict";
import { test } from "node:test";
import { createCante, memoryStore, CLAIM_GRANT, JWT_BEARER_GRANT, type CanteConfig } from "@canteio/core";

const origin = "https://app.example.com";

function setup(overrides: Partial<CanteConfig> = {}) {
  let time = Date.parse("2027-01-01T00:00:00Z");
  const events: unknown[] = [];
  const cante = createCante({
    origin,
    secret: "x".repeat(32),
    store: memoryStore(),
    serviceName: "Test",
    scopes: { read: "Read.", write: "Write." },
    now: () => time,
    onEvent: (e) => events.push(e),
    ...overrides,
  });
  const post = (path: string, body: string) =>
    cante.handle(new Request(origin + path, { method: "POST", body }));
  const register = () => post("/agent/identity", '{"type":"anonymous"}');
  const exchange = (assertion: string, extra: Record<string, string> = {}) =>
    post("/oauth2/token", String(new URLSearchParams({ grant_type: JWT_BEARER_GRANT, assertion, ...extra })));
  const call = (token: string, scope = "read") =>
    cante.authorize(new Request(origin + "/x", { headers: { authorization: `Bearer ${token}` } }), scope);
  const status = async (token: string, scope = "read") => {
    const result = await call(token, scope);
    return result.ok ? 200 : result.response.status;
  };
  async function agent(scope?: string) {
    const { identity_assertion } = await (await register()).json();
    const { access_token } = await (await exchange(identity_assertion, scope ? { scope } : {})).json();
    return { assertion: identity_assertion as string, token: access_token as string };
  }
  return { cante, post, register, exchange, call, status, agent, events, advance: (s: number) => (time += s * 1000) };
}

test("discovery points only at this origin and advertises what is implemented", async () => {
  const { cante } = setup();
  const meta = await (await cante.handle(new Request(origin + "/.well-known/oauth-authorization-server"))).json();
  assert.deepEqual(meta.agent_auth.identity_types_supported, ["anonymous"]);
  assert.deepEqual(meta.grant_types_supported, [JWT_BEARER_GRANT, "refresh_token"]);
  assert.equal(meta.agent_auth.claim_endpoint, undefined);
  assert.ok(meta.token_endpoint.startsWith(origin));
});

test("an agent registers, authenticates and reauthenticates as the same account", async () => {
  const t = setup();
  const a = await t.agent();
  const first = await t.call(a.token);
  assert.ok(first.ok);
  t.advance(16 * 60);
  assert.equal(await t.status(a.token), 401, "access token expired");
  const { access_token } = await (await t.exchange(a.assertion)).json();
  const second = await t.call(access_token);
  assert.ok(second.ok);
  assert.equal(second.agent.accountId, first.agent.accountId);
});

test("missing, forged and out-of-scope credentials are rejected", async () => {
  const t = setup();
  const none = await t.cante.authorize(new Request(origin + "/x"), "read");
  assert.ok(!none.ok);
  assert.match(none.response.headers.get("www-authenticate")!, /resource_metadata="https:\/\/app\.example\.com\//);
  assert.equal(await t.status("cante_at_forged"), 401);
  const a = await t.agent("read");
  assert.equal(await t.status(a.token, "write"), 403);
  assert.equal((await t.exchange(a.assertion, { scope: "admin" })).status, 400);
  assert.equal((await t.exchange(a.assertion, { resource: "https://evil.example" })).status, 400);
  assert.equal((await t.exchange(a.assertion.slice(0, -4) + "AAAA")).status, 400);
});

test("an assertion signed for another origin or secret is refused", async () => {
  const a = await setup().agent();
  assert.equal((await setup({ secret: "y".repeat(32) }).exchange(a.assertion)).status, 400);
  assert.equal((await setup({ origin: "https://other.example.com" }).exchange(a.assertion)).status, 400);
});

test("revocation: a token alone, or the whole account", async () => {
  const t = setup();
  const a = await t.agent();
  await t.post("/oauth2/revoke", `token=${a.token}`);
  assert.equal(await t.status(a.token), 401);
  const { access_token } = await (await t.exchange(a.assertion)).json();
  await t.post("/oauth2/revoke", `token=${a.assertion}`);
  assert.equal(await t.status(access_token), 401);
  assert.equal((await t.exchange(a.assertion)).status, 400);
});

test("accounts expire", async () => {
  const t = setup();
  const a = await t.agent();
  t.advance(25 * 3600);
  assert.equal((await t.exchange(a.assertion)).status, 400);
});

test("concurrent registrations cannot exceed the global quota", async () => {
  const t = setup({ limits: { registrationsPerHour: 3 } });
  const statuses = await Promise.all(Array.from({ length: 20 }, async () => (await t.register()).status));
  assert.equal(statuses.filter((s) => s === 200).length, 3);
  assert.equal(statuses.filter((s) => s === 429).length, 17);
});

test("budgets hold under concurrency and across many identities", async () => {
  const t = setup();
  const budget = { perAccount: 2, global: 3, windowSeconds: 60 };
  const spend = async (token: string, n: number) => {
    const auth = await t.call(token);
    assert.ok(auth.ok);
    const results = await Promise.all(Array.from({ length: n }, () => t.cante.consumeBudget(auth.agent, "job", budget)));
    return results.filter(Boolean).length;
  };
  assert.equal(await spend((await t.agent()).token, 10), 2);
  assert.equal(await spend((await t.agent()).token, 10), 1, "global cap");
});

test("oversized and malformed input is refused", async () => {
  const t = setup();
  assert.equal((await t.post("/agent/identity", "x".repeat(9000))).status, 413);
  assert.equal((await t.post("/agent/identity", "null")).status, 400);
  assert.equal((await t.post("/agent/identity", '{"type":"service_auth"}')).status, 400);
});

test("events carry no secrets", async () => {
  const t = setup();
  const a = await t.agent();
  const log = JSON.stringify(t.events);
  assert.ok(!log.includes(a.token) && !log.includes(a.assertion));
});

test("insecure configuration fails at startup", () => {
  assert.throws(() => setup({ origin: "http://app.example.com" }), /https/);
  assert.throws(() => setup({ secret: "short" }), /32 bytes/);
});

test("refresh tokens are single use, keep their scopes and are not access tokens", async () => {
  const t = setup();
  const { identity_assertion } = await (await t.register()).json();
  const first = await (await t.exchange(identity_assertion, { scope: "read" })).json();
  assert.equal(await t.status(first.refresh_token), 401);
  const refresh = (extra = "") =>
    t.post("/oauth2/token", `grant_type=refresh_token&refresh_token=${first.refresh_token}${extra}`);
  const results = await Promise.all([refresh(), refresh(), refresh()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);
  const next = await results.find((r) => r.ok)!.json();
  assert.equal(next.scope, "read");
});

test("llms.txt and poppy.json list the configured APIs", async () => {
  const get = async (cante: ReturnType<typeof setup>["cante"], path: string) =>
    cante.handle(new Request(origin + path));
  assert.equal((await get(setup().cante, "/.well-known/poppy.json")).status, 404);
  const { cante } = setup({ apis: [{ type: "mcp", path: "/mcp", description: "Tools." }] });
  const doc = await (await get(cante, "/.well-known/poppy.json")).json();
  assert.equal(doc.organization.domain, "app.example.com");
  assert.equal(doc.apis[0].url, `${origin}/mcp`);
  assert.match(await (await get(cante, "/llms.txt")).text(), /\/auth\.md[\s\S]*\/mcp/);
});

const claim = { verificationPath: "/claim", scopes: { publish: "Publish." } };

async function claimable(t: ReturnType<typeof setup>) {
  const reg = await (await t.register()).json();
  const old = await (await t.exchange(reg.identity_assertion)).json();
  const ask = async () =>
    (await (await t.post("/agent/identity/claim", JSON.stringify({ claim_token: reg.claim_token }))).json())
      .claim_attempt;
  const poll = async () => {
    t.advance(6);
    return (await t.post("/oauth2/token", `grant_type=${CLAIM_GRANT}&claim_token=${reg.claim_token}`)).json();
  };
  return { reg, old, ask, poll };
}

test("a person approves an agent: more scopes, linked owner, old credentials retired", async () => {
  const t = setup({ claim });
  const a = await claimable(t);
  const code = await a.ask();
  assert.equal(code.verification_uri, `${origin}/claim`);
  assert.equal(code.verification_uri_complete, `${origin}/claim?code=${code.user_code}`);
  assert.equal((await a.poll()).error, "authorization_pending");
  assert.equal(await t.cante.decideClaim(code.user_code, "person-1", true), true);
  assert.equal(await t.status(a.old.access_token), 401);
  assert.equal((await t.exchange(a.reg.identity_assertion)).status, 400);
  const granted = await a.poll();
  assert.equal(granted.scope, "read write publish");
  const auth = await t.call(granted.access_token, "publish");
  assert.ok(auth.ok);
  assert.equal(auth.agent.ownerId, "person-1");
  assert.equal(auth.agent.accountId, a.reg.registration_id);
  assert.equal((await a.poll()).error, "invalid_grant", "claim token is single use");
  assert.equal((await t.exchange(granted.identity_assertion)).status, 200);

  assert.equal(await t.cante.revokeOwnedAgent("someone-else", a.reg.registration_id), false);
  assert.equal((await t.cante.listAgents("person-1")).length, 1);
  assert.equal(await t.cante.revokeOwnedAgent("person-1", a.reg.registration_id), true);
  assert.equal(await t.status(granted.access_token), 401);
});

test("declined, expired, reused and guessed codes grant nothing", async () => {
  const t = setup({ claim });
  const denied = await claimable(t);
  const first = await denied.ask();
  assert.equal(await t.cante.decideClaim(first.user_code, "p", false), true);
  assert.equal(await t.cante.decideClaim(first.user_code, "p", true), false);
  assert.equal((await denied.poll()).error, "access_denied");

  const late = await claimable(t);
  const second = await late.ask();
  t.advance(11 * 60);
  assert.equal(await t.cante.decideClaim(second.user_code, "p", true), false);
  assert.equal((await late.poll()).error, "expired_token");

  const target = await claimable(t);
  const third = await target.ask();
  for (let i = 0; i < 10; i++) await t.cante.lookupClaim("000000x", "guesser");
  assert.equal(await t.cante.lookupClaim(third.user_code, "guesser"), null, "guess limit");
});

test("claim responses use the auth.md v0.6.0 shape and error codes", async () => {
  const t = setup({ claim });
  const reg = await (await t.register()).json();
  assert.equal(reg.claim_url, `${origin}/agent/identity/claim`);
  const header = JSON.parse(Buffer.from(reg.identity_assertion.split(".")[0], "base64url").toString());
  assert.equal(header.typ, "oauth-id-jag+jwt");

  const start = () => t.post("/agent/identity/claim", JSON.stringify({ claim_token: reg.claim_token }));
  const body = await (await start()).json();
  assert.equal(body.status, "initiated");
  assert.match(body.claim_attempt_id, /^cla_/);
  assert.ok(Date.parse(body.expires_at) > 0);
  assert.equal(body.claim_attempt.interval, 5);
  assert.deepEqual(body.claim, body.claim_attempt);

  const wrong = await t.post("/agent/identity/claim", '{"claim_token":"cante_ct_nope"}');
  assert.equal((await wrong.json()).error, "invalid_claim_token");
  await t.cante.decideClaim(body.claim_attempt.user_code, "p", true);
  assert.equal((await (await start()).json()).error, "claimed_or_in_flight");
});

test("two people cannot both claim one agent", async () => {
  const t = setup({ claim });
  const { ask } = await claimable(t);
  const { user_code } = await ask();
  const results = await Promise.all(["a", "b", "c"].map((p) => t.cante.decideClaim(user_code, p, true)));
  assert.equal(results.filter(Boolean).length, 1);
});
