import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { createCante, isPublicAddress, memoryStore, safeFetchJson, type CanteConfig } from "@canteio/core";

const origin = "https://app.example.com";
const clientId = "https://agent.example.net/client.json";
const redirectUri = "https://agent.example.net/callback";

function setup(docs: Record<string, unknown> = {}, overrides: Partial<CanteConfig> = {}) {
  let time = Date.parse("2027-01-01T00:00:00Z");
  const fetched: string[] = [];
  const cante = createCante({
    origin,
    secret: "x".repeat(32),
    store: memoryStore(),
    serviceName: "Test",
    scopes: { read: "Read." },
    claim: { verificationPath: "/claim", scopes: { write: "Write." } },
    oauth: { consentPath: "/consent" },
    apis: [{ type: "mcp", path: "/mcp", description: "Tools." }],
    now: () => time,
    fetchJson: async (url) => {
      fetched.push(url);
      if (!(url in docs)) throw new Error("not found");
      return docs[url];
    },
    ...overrides,
  });
  return { cante, fetched, advance: (s: number) => (time += s * 1000), now: () => time };
}

const metadata = (extra: Record<string, unknown> = {}) => ({
  client_id: clientId,
  client_name: "Example Agent",
  redirect_uris: [redirectUri, "http://127.0.0.1:8000/cb"],
  ...extra,
});

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

type Cante = ReturnType<typeof setup>["cante"];

async function startAuthorization(cante: Cante, params: Record<string, string>) {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge_method: "S256",
    state: "s1",
    resource: origin,
    ...params,
  });
  return cante.handle(new Request(`${origin}/oauth2/authorize?${query}`));
}

const token = (cante: Cante, fields: Record<string, string>) =>
  cante.handle(new Request(origin + "/oauth2/token", { method: "POST", body: String(new URLSearchParams(fields)) }));

async function approved(cante: Cante, extra: Record<string, string> = {}) {
  const { verifier, challenge } = pkce();
  const start = await startAuthorization(cante, { code_challenge: challenge, ...extra });
  assert.equal(start.status, 302);
  const consent = new URL(start.headers.get("location")!);
  assert.equal(consent.origin + consent.pathname, origin + "/consent");
  const ticket = consent.searchParams.get("request")!;
  const back = new URL((await cante.decideAuthorization(ticket, "person-1", true))!);
  return { back, verifier, ticket, code: back.searchParams.get("code")! };
}

test("metadata advertises the authorization code flow with CIMD and PKCE", async () => {
  const { cante } = setup();
  const meta = await (await cante.handle(new Request(origin + "/.well-known/oauth-authorization-server"))).json();
  assert.equal(meta.authorization_endpoint, origin + "/oauth2/authorize");
  assert.equal(meta.registration_endpoint, origin + "/oauth2/register");
  assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
  assert.equal(meta.client_id_metadata_document_supported, true);
  assert.equal(meta.authorization_response_iss_parameter_supported, true);
  assert.ok(meta.grant_types_supported.includes("authorization_code"));

  const plain = createCante({ origin, secret: "x".repeat(32), store: memoryStore(), serviceName: "T", scopes: {} });
  const off = await (await plain.handle(new Request(origin + "/.well-known/oauth-authorization-server"))).json();
  assert.equal(off.authorization_endpoint, undefined);
  assert.equal((await plain.handle(new Request(origin + "/oauth2/authorize"))).status, 404);
});

test("a CIMD client gets a person's approval, then tokens bound to that client", async () => {
  const { cante } = setup({ [clientId]: metadata() });
  const { verifier, challenge } = pkce();
  const start = await startAuthorization(cante, { code_challenge: challenge, scope: "read write" });
  const ticket = new URL(start.headers.get("location")!).searchParams.get("request")!;

  const pending = await cante.lookupAuthorization(ticket, "person-1");
  assert.equal(pending?.clientHost, "agent.example.net");
  assert.equal(pending?.redirectHost, "agent.example.net");
  assert.equal(pending?.localRedirect, false);
  assert.deepEqual(pending?.scopes, { read: "Read.", write: "Write." });

  const back = new URL((await cante.decideAuthorization(ticket, "person-1", true))!);
  assert.equal(back.origin + back.pathname, redirectUri);
  assert.equal(back.searchParams.get("state"), "s1");
  assert.equal(back.searchParams.get("iss"), origin);
  assert.equal(await cante.decideAuthorization(ticket, "person-1", true), null, "a ticket is decided once");

  const code = back.searchParams.get("code")!;
  assert.doesNotMatch(Buffer.from(code.split(".")[1]!, "base64url").toString(), /person-1/);
  const wrong = await token(cante, {
    grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: pkce().verifier,
  });
  assert.equal(wrong.status, 400, "a wrong verifier fails");

  const ok = await token(cante, {
    grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier, resource: origin,
  });
  const tokens = await ok.json();
  assert.equal(ok.status, 200, JSON.stringify(tokens));
  assert.equal(tokens.scope, "read write");
  const auth = await cante.authorize(
    new Request(origin + "/x", { headers: { authorization: `Bearer ${tokens.access_token}` } }),
    "write",
  );
  assert.ok(auth.ok);
  assert.equal(auth.agent.ownerId, "person-1");
  assert.equal((await cante.listAgents("person-1"))[0]?.clientId, clientId);

  const stolen = await token(cante, { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: "https://evil.example/c.json" });
  assert.equal(stolen.status, 401, "refresh is bound to the client");
  const noId = await token(cante, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
  assert.equal(noId.status, 401, "public clients must say who they are");
  const refreshed = await token(cante, { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(refreshed.status, 200);
  const again = await token(cante, { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(again.status, 400, "refresh tokens rotate");
});

test("a reused code closes the account it made", async () => {
  const { cante } = setup({ [clientId]: metadata() });
  const { code, verifier } = await approved(cante);
  const fields = { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier };
  const first = await (await token(cante, fields)).json();
  assert.equal((await token(cante, fields)).status, 400);
  const auth = await cante.authorize(
    new Request(origin + "/x", { headers: { authorization: `Bearer ${first.access_token}` } }),
    "read",
  );
  assert.equal(auth.ok, false);
});

test("codes expire after a minute and decline returns access_denied", async () => {
  const t = setup({ [clientId]: metadata() });
  const { code, verifier } = await approved(t.cante);
  t.advance(61);
  const late = await token(t.cante, { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirectUri, code_verifier: verifier });
  assert.equal(late.status, 400);

  const start = await startAuthorization(t.cante, { code_challenge: pkce().challenge });
  const ticket = new URL(start.headers.get("location")!).searchParams.get("request")!;
  const back = new URL((await t.cante.decideAuthorization(ticket, "person-2", false))!);
  assert.equal(back.searchParams.get("error"), "access_denied");
  assert.equal(back.searchParams.get("code"), null);
  assert.deepEqual(await t.cante.listAgents("person-2"), []);
});

test("bad clients and redirects never get redirected to", async () => {
  const cases: [Record<string, unknown>, Record<string, string>][] = [
    [{ [clientId]: metadata({ client_id: "https://other.example/c.json" }) }, {}],
    [{ [clientId]: metadata({ client_secret: "x" }) }, {}],
    [{ [clientId]: metadata({ redirect_uris: ["http://evil.example/cb"] }) }, { redirect_uri: "http://evil.example/cb" }],
    [{ [clientId]: metadata() }, { redirect_uri: "https://evil.example/cb" }],
    [{ [clientId]: metadata() }, { client_id: "http://agent.example.net/client.json" }],
    [{ [clientId]: metadata() }, { client_id: "https://agent.example.net/" }],
    [{}, {}],
  ];
  for (const [docs, params] of cases) {
    const { cante } = setup(docs);
    const response = await startAuthorization(cante, { code_challenge: pkce().challenge, ...params });
    assert.equal(response.status, 400, JSON.stringify(params));
    assert.equal(response.headers.get("location"), null);
  }
});

test("errors after the redirect is checked go back to the client with iss", async () => {
  const { cante } = setup({ [clientId]: metadata() });
  for (const [params, error] of [
    [{ code_challenge_method: "plain", code_challenge: pkce().challenge }, "invalid_request"],
    [{}, "invalid_request"],
    [{ code_challenge: pkce().challenge, scope: "admin" }, "invalid_scope"],
    [{ code_challenge: pkce().challenge, resource: "https://other.example" }, "invalid_target"],
    [{ code_challenge: pkce().challenge, response_type: "token" }, "unsupported_response_type"],
  ] as const) {
    const response = await startAuthorization(cante, params);
    const back = new URL(response.headers.get("location")!);
    assert.equal(back.origin + back.pathname, redirectUri);
    assert.equal(back.searchParams.get("error"), error);
    assert.equal(back.searchParams.get("iss"), origin);
  }
});

test("a loopback redirect may change its port and is flagged on the consent page", async () => {
  const { cante } = setup({ [clientId]: metadata() });
  const start = await startAuthorization(cante, { code_challenge: pkce().challenge, redirect_uri: "http://127.0.0.1:53111/cb" });
  assert.equal(start.status, 302);
  const ticket = new URL(start.headers.get("location")!).searchParams.get("request")!;
  assert.equal((await cante.lookupAuthorization(ticket, "p"))?.localRedirect, true);
  const otherPath = await startAuthorization(cante, { code_challenge: pkce().challenge, redirect_uri: "http://127.0.0.1:53111/other" });
  assert.equal(otherPath.status, 400);
});

test("private_key_jwt clients prove their key, audience pinned to the issuer", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
  const { cante } = setup({
    [clientId]: metadata({ token_endpoint_auth_method: "private_key_jwt", jwks_uri: "https://agent.example.net/jwks.json" }),
    "https://agent.example.net/jwks.json": { keys: [jwk] },
  });
  const sign = (aud: string, jti = crypto.randomUUID()) =>
    new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "k1" }).setIssuer(clientId).setSubject(clientId)
      .setAudience(aud).setJti(jti).setIssuedAt(Date.parse("2027-01-01T00:00:00Z") / 1000)
      .setExpirationTime(Date.parse("2027-01-01T00:05:00Z") / 1000).sign(privateKey);
  const assertionType = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
  const { code, verifier } = await approved(cante);
  const base = { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, client_assertion_type: assertionType };

  assert.equal((await token(cante, { ...base, client_id: clientId })).status, 401, "assertion required");
  assert.equal((await token(cante, { ...base, client_assertion: await sign(origin + "/oauth2/token") })).status, 401, "aud must be the issuer");
  const ok = await token(cante, { ...base, client_assertion: await sign(origin, "j1") });
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
  const { refresh_token } = await ok.json();
  const replay = await token(cante, { grant_type: "refresh_token", refresh_token, client_assertion_type: assertionType, client_assertion: await sign(origin, "j1") });
  assert.equal(replay.status, 401, "client assertions are single use");
});

test("legacy dynamic registration: public clients only, and it can be turned off", async () => {
  const { cante } = setup();
  const register = (body: unknown) =>
    cante.handle(new Request(origin + "/oauth2/register", { method: "POST", body: JSON.stringify(body) }));
  assert.equal((await register({ redirect_uris: ["http://evil.example/cb"] })).status, 400);
  assert.equal((await register({ redirect_uris: [redirectUri], token_endpoint_auth_method: "client_secret_basic" })).status, 400);
  const created = await register({ redirect_uris: [redirectUri], client_name: "Old client" });
  assert.equal(created.status, 201);
  const { client_id } = await created.json();

  const { verifier, challenge } = pkce();
  const start = await startAuthorization(cante, { client_id, code_challenge: challenge });
  const ticket = new URL(start.headers.get("location")!).searchParams.get("request")!;
  const pending = await cante.lookupAuthorization(ticket, "p");
  assert.equal(pending?.clientName, "Old client");
  assert.equal(pending?.clientHost, null, "a registered client proves no domain");
  const code = new URL((await cante.decideAuthorization(ticket, "p", true))!).searchParams.get("code")!;
  const ok = await token(cante, { grant_type: "authorization_code", code, client_id, redirect_uri: redirectUri, code_verifier: verifier });
  assert.equal(ok.status, 200);

  const forged = await startAuthorization(cante, { client_id: client_id.slice(0, -2) + "xx", code_challenge: challenge });
  assert.equal(forged.status, 400);

  const off = setup({}, { oauth: { consentPath: "/consent", dynamicRegistration: false } }).cante;
  const meta = await (await off.handle(new Request(origin + "/.well-known/oauth-authorization-server"))).json();
  assert.equal(meta.registration_endpoint, undefined);
  assert.equal((await off.handle(new Request(origin + "/oauth2/register", { method: "POST", body: "{}" }))).status, 404);
});

test("the default fetcher refuses private addresses and plain http", async () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0", "100.64.0.1"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ["93.184.216.34", "2606:2800:220:1::1"]) assert.equal(isPublicAddress(address), true, address);

  await assert.rejects(safeFetchJson("http://example.com/c.json"), /https/);
  await assert.rejects(safeFetchJson("https://127.0.0.1/c.json"), /host name/);
  // Only the default port, so a client_id can't point the server at another service's port.
  await assert.rejects(safeFetchJson("https://example.com:6379/c.json"), /default port/);
  // localhost resolves to a loopback address: refused before connecting.
  await assert.rejects(safeFetchJson("https://localhost/c.json"), /private address/);
  // 6to4 and Teredo can wrap a private IPv4 address.
  for (const address of ["2002:7f00:1::", "2001:0:4136::1", "::ffff:a00:1", "198.51.100.7"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test("fetch errors stay on the server, and outgoing fetches have a global cap", async () => {
  const { cante } = setup({}, {
    fetchJson: async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:443");
    },
  });
  const { challenge } = pkce();
  const failed = await startAuthorization(cante, { code_challenge: challenge });
  assert.equal(failed.status, 400);
  const text = await failed.text();
  assert.doesNotMatch(text, /10\.0\.0\.5|ECONNREFUSED/);
  assert.match(text, /could not fetch the metadata document/);

  const capped = setup(
    { [clientId]: metadata(), "https://other.example.net/c.json": metadata({ client_id: "https://other.example.net/c.json" }) },
    { limits: { metadataFetchesPerHour: 1 } },
  );
  assert.notEqual((await startAuthorization(capped.cante, { code_challenge: challenge })).status, 400);
  const second = await startAuthorization(capped.cante, {
    code_challenge: challenge,
    client_id: "https://other.example.net/c.json",
    redirect_uri: redirectUri,
  });
  assert.equal(second.status, 400);
  assert.deepEqual(capped.fetched, [clientId], "the second client was never fetched");
});
