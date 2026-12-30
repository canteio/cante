import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";

const origin = "http://localhost:3231";
let server;

before(async () => {
  server = spawn(process.execPath, ["server.js"], {
    cwd: new URL("../examples/express/", import.meta.url),
    env: { ...process.env, APP_ORIGIN: origin, CANTE_SECRET: "x".repeat(64) },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${origin}/auth.md`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("example did not start");
});
after(() => server?.kill());

const form = (data) => ({ method: "POST", body: new URLSearchParams(data) });

test("an agent signs up for the Express example, adds a todo and signs out", async () => {
  const meta = await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json();
  assert.equal(meta.issuer, origin);

  const id = await fetch(meta.agent_auth.identity_endpoint, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "anonymous" }),
  }).then((r) => r.json());
  const token = await fetch(meta.token_endpoint, form({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: id.identity_assertion, resource: origin,
  })).then((r) => r.json());
  assert.equal(token.scope, "todos:read todos:write");

  const auth = { authorization: `Bearer ${token.access_token}` };
  assert.equal((await fetch(`${origin}/api/todos`)).status, 401);
  const added = await fetch(`${origin}/api/todos`, {
    method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ title: "Ship it" }),
  });
  assert.equal(added.status, 201);
  assert.deepEqual(await (await fetch(`${origin}/api/todos`, { headers: auth })).json(), { todos: [{ id: 1, title: "Ship it" }] });

  // Another agent can't see the first one's todos.
  const other = await fetch(meta.agent_auth.identity_endpoint, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "anonymous" }),
  }).then((r) => r.json());
  const otherToken = await fetch(meta.token_endpoint, form({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: other.identity_assertion, resource: origin,
  })).then((r) => r.json());
  const theirs = await fetch(`${origin}/api/todos`, { headers: { authorization: `Bearer ${otherToken.access_token}` } });
  assert.deepEqual(await theirs.json(), { todos: [] });

  assert.equal((await fetch(meta.revocation_endpoint, form({ token: id.identity_assertion }))).status, 200);
  assert.equal((await fetch(`${origin}/api/todos`, { headers: auth })).status, 401);
});

test("Cante still refuses oversized bodies behind Express", async () => {
  const response = await fetch(`${origin}/agent/identity`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "anonymous", pad: "x".repeat(70_000) }),
  });
  assert.equal(response.status, 413);
});
