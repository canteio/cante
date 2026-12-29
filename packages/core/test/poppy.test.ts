/** Poppy 1.0 session checks, using the independent @descope/poppy-agent SDK to sign. */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { SignJWT, calculateJwkThumbprint, exportJWK, generateKeyPair } from "jose";
import { createCante, memoryStore } from "@canteio/core";

const origin = "https://shop.example.com";
const clientId = "https://agent.example.net/agent.json";
const sdk = pathToFileURL(resolve("examples/nextjs-demo/node_modules/@descope/poppy-agent/dist/index.js")).href;

async function agentKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "agent-key", alg: "ES256", use: "sig" };
  delete (jwk as { key_ops?: unknown }).key_ops;
  delete (jwk as { ext?: unknown }).ext;
  return { privateKey: pair.privateKey, jwk };
}

function setup(jwk: object) {
  const docs: Record<string, unknown> = {
    [clientId]: {
      client_id: clientId,
      client_name: "Test agent",
      redirect_uris: ["https://agent.example.net/callback"],
      jwks_uri: "https://agent.example.net/jwks.json",
    },
    "https://agent.example.net/jwks.json": { keys: [jwk] },
  };
  const cante = createCante({
    origin,
    secret: "x".repeat(32),
    store: memoryStore(),
    serviceName: "Shop",
    scopes: { read: "Read." },
    apis: [{ type: "mcp", path: "/mcp", description: "Tools." }],
    fetchJson: async (url) => {
      if (!(url in docs)) throw new Error("not found");
      return docs[url];
    },
  });
  return cante;
}

/** Let the SDK discover the real Cante routes, then capture the request it signs. */
async function sdkRequest(cante: Cante, privateKey: CryptoKey, url: string, init: RequestInit = {}) {
  const { PoppyAgent } = await import(sdk);
  let captured: Request | null = null;
  const fetchFn = async (input: any, opts?: any) => {
    const request = new Request(input instanceof Request ? input.url : String(input), opts);
    if (new URL(request.url).pathname.startsWith("/.well-known/")) return cante.handle(request);
    captured = request;
    return Response.json({});
  };
  const agent = new PoppyAgent({ clientId, signingKey: { privateKey, kid: "agent-key" }, redirectUri: "https://agent.example.net/callback", fetch: fetchFn });
  const company = await agent.discover("shop.example.com");
  const session = (await agent.user(company, "user-1")).session();
  await session.fetch(url, init);
  return captured!;
}

type Cante = ReturnType<typeof setup>;

test("a session signed by an independent Poppy SDK verifies, once", async () => {
  const { privateKey, jwk } = await agentKeys();
  const cante = setup(jwk);
  const request = await sdkRequest(cante, privateKey, origin + "/mcp?x=1", { method: "POST", body: "{}" });
  assert.ok(request.headers.get("poppy-session"));
  const result = await cante.poppySession(request.clone());
  assert.ok(result?.ok, result && !result.ok ? await result.response.text() : "");
  assert.equal(result.session.clientId, clientId);
  assert.equal(typeof result.session.sid, "string");
  assert.ok(result.session.sub);

  const replay = await cante.poppySession(request.clone());
  assert.equal(replay?.ok, false, "the same jti is refused");
  if (replay && !replay.ok) assert.equal((await replay.response.json()).error, "invalid_session");
});

test("a session is only good for the method and URL it was signed for", async () => {
  const { privateKey, jwk } = await agentKeys();
  const cante = setup(jwk);
  const request = await sdkRequest(cante, privateKey, origin + "/mcp", { method: "POST", body: "{}" });
  const elsewhere = new Request(origin + "/other", { method: "POST", headers: request.headers, body: "{}" });
  const result = await cante.poppySession(elsewhere);
  assert.equal(result?.ok, false);
  if (result && !result.ok) assert.equal(result.response.status, 400);
});

test("no header is not a Poppy request; a wrong version or a key not in the JWKS fails", async () => {
  const { privateKey, jwk } = await agentKeys();
  const cante = setup(jwk);
  assert.equal(await cante.poppySession(new Request(origin + "/mcp")), null);

  const request = await sdkRequest(cante, privateKey, origin + "/mcp");
  const headers = new Headers(request.headers);
  headers.set("poppy-version", "2.0");
  const versioned = await cante.poppySession(new Request(origin + "/mcp", { headers }));
  assert.ok(versioned && !versioned.ok);
  assert.equal((await versioned.response.json()).error, "version_unsupported");

  const other = await agentKeys();
  const stranger = setup(other.jwk);
  const result = await stranger.poppySession(await sdkRequest(stranger, privateKey, origin + "/mcp"));
  assert.ok(result && !result.ok);
  assert.equal((await result.response.json()).error, "invalid_session");
});

test("hand-made sessions: no delegation, a stale iat, or a forged kid are refused", async () => {
  const { privateKey: clientKey, jwk } = await agentKeys();
  const cante = setup(jwk);
  const delegated = await generateKeyPair("ES256");
  const cnf = await exportJWK(delegated.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const delegation = await new SignJWT({ cnf: { jwk: cnf } })
    .setProtectedHeader({ alg: "ES256", typ: "poppy-delegation+jwt", kid: "agent-key" })
    .setIssuer(clientId).setIssuedAt(now).setExpirationTime(now + 3600).setJti("d1").sign(clientKey);
  const session = (claims: Record<string, unknown>, header: Record<string, unknown> = {}) =>
    new SignJWT({ aud: origin, sid: "s", sub: "u", htm: "GET", htu: origin + "/mcp", ...claims })
      .setProtectedHeader({ alg: "ES256", typ: "poppy-session+jwt", poppy_dlg: delegation, ...header })
      .setIssuer(clientId).setIssuedAt((claims.iat as number) ?? now).setJti(randomBytes(8).toString("hex"))
      .sign(delegated.privateKey);
  const check = async (jwt: string) =>
    cante.poppySession(new Request(origin + "/mcp", { headers: { "poppy-session": jwt, "poppy-version": "1.0" } }));

  const kid = await calculateJwkThumbprint(cnf);
  assert.equal((await check(await session({}, { kid })))?.ok, true);
  assert.equal((await check(await session({}, { kid: "other" })))?.ok, false, "kid must be the delegated key");
  assert.equal((await check(await session({ iat: now - 300 }, { kid })))?.ok, false, "iat must be recent");
  assert.equal((await check(await session({ aud: "https://other.example" }, { kid })))?.ok, false, "aud must be exact");
  assert.equal((await check(await session({}, { kid, poppy_dlg: undefined })))?.ok, false, "a session needs a delegation");
  const future = await new SignJWT({ cnf: { jwk: cnf } })
    .setProtectedHeader({ alg: "ES256", typ: "poppy-delegation+jwt", kid: "agent-key" })
    .setIssuer(clientId).setIssuedAt(now + 365 * 86400).setExpirationTime(now + 365 * 86400 + 3600).setJti("d2")
    .sign(clientKey);
  assert.equal(
    (await check(await session({}, { kid, poppy_dlg: future })))?.ok,
    false,
    "a delegation dated in the future would outlive the 24-hour limit",
  );
  const token = "cante_at_x";
  const ath = createHash("sha256").update(token).digest("base64url");
  const withToken = await cante.poppySession(
    new Request(origin + "/mcp", {
      headers: { "poppy-session": await session({ ath }, { kid }), "poppy-version": "1.0", authorization: `Bearer ${token}` },
    }),
  );
  assert.equal(withToken?.ok, false, "a token Cante never issued to this agent is refused");
});
