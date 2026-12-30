import assert from "node:assert/strict";
import { test } from "node:test";
import { createCante, memoryStore } from "@canteio/core";

const origin = "https://app.example.com";
const oldSecret = "o".repeat(32);
const newSecret = "n".repeat(32);

const make = (store: ReturnType<typeof memoryStore>, secret: string, previousSecrets?: string[]) =>
  createCante({ origin, secret, previousSecrets, store, serviceName: "Test", scopes: { read: "Read." } });

const post = (cante: ReturnType<typeof make>, path: string, body: BodyInit, type?: string) =>
  cante.handle(new Request(origin + path, { method: "POST", body, headers: type ? { "content-type": type } : {} }));

const signUp = async (cante: ReturnType<typeof make>) =>
  (await (await post(cante, "/agent/identity", JSON.stringify({ type: "anonymous" }), "application/json")).json())
    .identity_assertion as string;

const exchange = (cante: ReturnType<typeof make>, assertion: string) =>
  post(cante, "/oauth2/token", new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion, resource: origin,
  }));

test("after rotating, agents signed up under the old secret still get in", async () => {
  const store = memoryStore();
  const assertion = await signUp(make(store, oldSecret));

  assert.equal((await exchange(make(store, newSecret), assertion)).status, 400, "without previousSecrets it's refused");
  assert.equal((await exchange(make(store, newSecret, [oldSecret]), assertion)).status, 200);
});

test("new assertions are signed with the new secret only", async () => {
  const store = memoryStore();
  const assertion = await signUp(make(store, newSecret, [oldSecret]));
  assert.equal((await exchange(make(store, newSecret), assertion)).status, 200);
  assert.equal((await exchange(make(store, oldSecret), assertion)).status, 400);
});

test("previous secrets need 32 bytes too", () => {
  assert.throws(() => make(memoryStore(), newSecret, ["short"]), /at least 32 bytes/);
});
