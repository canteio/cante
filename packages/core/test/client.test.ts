import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createCante, memoryStore } from "@canteio/core";
import { connect } from "@canteio/core/client";

const origin = "https://app.example.com";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A tiny app behind Cante. The client's fetches go to it instead of the network. */
function serve(extra: Record<string, unknown> = {}) {
  const cante = createCante({
    origin,
    secret: "x".repeat(32),
    store: memoryStore(),
    serviceName: "Notes",
    scopes: { "notes:read": "Read notes." },
  });
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    seen.push(`${request.method} ${url.pathname}`);
    if (url.pathname === "/.well-known/oauth-authorization-server" && Object.keys(extra).length) {
      const meta = await (await cante.handle(request)).json();
      return Response.json({ ...meta, ...extra });
    }
    if (url.pathname !== "/api/notes") return cante.handle(request);
    const auth = await cante.authorize(request, "notes:read");
    return auth.ok ? Response.json({ owner: auth.agent.accountId }) : auth.response;
  };
  return seen;
}

test("connect signs up, calls a route, comes back as the same account and signs out", async () => {
  serve();
  const session = await connect(origin);
  assert.deepEqual(session.scopes, ["notes:read"]);
  const { owner } = await (await session.fetch("/api/notes")).json();

  const again = await connect(origin, session.credential);
  assert.deepEqual(await (await again.fetch("/api/notes")).json(), { owner });

  await again.signOut();
  assert.equal((await session.fetch("/api/notes")).status, 401);
  await assert.rejects(connect(origin, session.credential), /token returned 400/);
});

test("connect refuses discovery that points somewhere else", async () => {
  serve({ token_endpoint: "https://evil.example.net/oauth2/token" });
  await assert.rejects(connect(origin), /endpoint leaves https:\/\/app.example.com/);
});

test("connect refuses plain http for a remote host and credentials from another origin", async () => {
  await assert.rejects(connect("http://app.example.com"), /refusing to use http/);
  serve();
  const session = await connect(origin);
  await assert.rejects(connect(origin, { ...session.credential, origin: "https://other.example.com" }), /another origin/);
});

test("session.fetch only goes to the service's own origin", async () => {
  serve();
  const session = await connect(origin);
  await assert.rejects(session.fetch("https://evil.example.net/steal"), /endpoint leaves/);
});

test("token responses tell caches not to keep them (RFC 6749 5.1)", async () => {
  const seen: Response[] = [];
  serve();
  const app = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await app(input, init);
    if (new URL(new Request(input, init).url).pathname === "/oauth2/token") seen.push(response.clone());
    return response;
  };
  await connect(origin);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.headers.get("cache-control"), "no-store");
  assert.equal(seen[0]!.headers.get("pragma"), "no-cache");
});
