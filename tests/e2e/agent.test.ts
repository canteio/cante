/** A fresh client that is given only a URL, against the real demo app. */
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import { connect } from "../../packages/core/dist/client.js";

const demo = resolve("examples/nextjs-demo");
const port = 3217;
const origin = `http://localhost:${port}`;
let server: ChildProcess;
let output = "";

before(async () => {
  const next = createRequire(`${demo}/package.json`).resolve("next/package.json");
  server = spawn(process.execPath, [`${dirname(next)}/dist/bin/next`, "start", "-p", String(port)], {
    cwd: demo,
    env: { ...process.env, APP_ORIGIN: origin },
  });
  server.stdout!.on("data", (d) => (output += d));
  server.stderr!.on("data", (d) => (output += d));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${origin}/auth.md`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`demo did not start:\n${output}`);
});
after(() => void server.kill());

const preview = { method: "POST", body: JSON.stringify({ prompt: "a sunrise" }) };

test("discover, register, use a capability, reauthenticate, stay isolated", async () => {
  const first = await connect(origin);
  assert.deepEqual(first.scopes, ["product:read", "sandbox:preview"]);
  assert.equal((await first.fetch("/api/product")).status, 200);

  const created = await first.fetch("/api/previews", preview);
  assert.equal(created.status, 201);
  const { id } = await created.json();

  const again = await connect(origin, first.credential);
  assert.equal((await again.fetch(`/api/previews/${id}`)).status, 200, "same account after reauthentication");

  const other = await connect(origin);
  assert.equal((await other.fetch(`/api/previews/${id}`)).status, 404, "another agent cannot read it");

  const burst = await Promise.all(Array.from({ length: 8 }, () => other.fetch("/api/previews", preview)));
  assert.equal(burst.filter((r) => r.status === 201).length, 3);

  assert.equal((await fetch(`${origin}/api/product`)).status, 401);
  assert.ok(!output.includes(first.credential.assertion), "no secret in server logs");
});

test("the hosted landing and login describe different actions; independent HTTP demo works", async () => {
  const homepage = await (await fetch(origin)).text();
  assert.match(homepage, /ADD CANTE TO YOUR APP/);
  assert.match(homepage, /Try it with your agent/);
  const login = await (await fetch(origin + "/login")).text();
  assert.match(login, /Log in with AI agent/);
  assert.match(login, /restricted account/);
  assert.doesNotMatch(login, /Set up Cante for me/);
  const { stdout } = await promisify(execFile)(process.execPath, [resolve("scripts/smoke-agent.mjs"), origin]);
  const result = JSON.parse(stdout);
  assert.equal(result.result, "pass");
  assert.equal(result.humanLoginRequired, false);
});
