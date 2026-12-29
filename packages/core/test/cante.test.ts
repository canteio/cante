import assert from "node:assert/strict";
import { test } from "node:test";
import { createCante, memoryStore, JWT_BEARER_GRANT, type CanteConfig } from "@cante/core";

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
