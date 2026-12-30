import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../examples/hono/app.js";

const origin = "https://notes.example.com";
const app = createApp({ origin, secret: "h".repeat(64) });
const call = (path, init) => app.request(origin + path, init);

async function signUp() {
  const meta = await (await call("/.well-known/oauth-authorization-server")).json();
  const id = await (await call(new URL(meta.agent_auth.identity_endpoint).pathname, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "anonymous" }),
  })).json();
  const token = await (await call(new URL(meta.token_endpoint).pathname, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: id.identity_assertion, resource: origin,
    }),
  })).json();
  return { authorization: `Bearer ${token.access_token}` };
}

test("an agent signs up for the Hono example and only sees its own notes", async () => {
  const me = await signUp();
  assert.equal((await call("/api/notes")).status, 401);

  const added = await call("/api/notes", {
    method: "POST", headers: { ...me, "content-type": "application/json" }, body: JSON.stringify({ text: "hi" }),
  });
  assert.equal(added.status, 201);
  assert.deepEqual(await (await call("/api/notes", { headers: me })).json(), { notes: [{ id: 1, text: "hi" }] });

  const other = await signUp();
  assert.deepEqual(await (await call("/api/notes", { headers: other })).json(), { notes: [] });
});

test("the Hono example refuses big bodies and needs the write scope's token", async () => {
  const me = await signUp();
  const big = await call("/api/notes", {
    method: "POST", headers: { ...me, "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(5000) }),
  });
  assert.equal(big.status, 413);
  const bad = await call("/api/notes", { method: "POST", headers: { authorization: "Bearer nope" }, body: "{}" });
  assert.equal(bad.status, 401);
});
