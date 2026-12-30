import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

const origin = "http://localhost:3232";
const cli = new URL("../packages/core/dist/cli.js", import.meta.url).pathname;
let server;

before(async () => {
  server = spawn(process.execPath, ["server.js"], {
    cwd: new URL("../examples/express/", import.meta.url),
    env: { ...process.env, APP_ORIGIN: origin, CANTE_SECRET: "c".repeat(64) },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${origin}/auth.md`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("example did not start");
});
after(() => server?.kill());

const check = (...args) =>
  promisify(execFile)(process.execPath, [cli, "check", ...args]).then(
    ({ stdout }) => ({ code: 0, stdout }),
    (error) => ({ code: error.code, stdout: error.stdout }),
  );

test("cante check passes on a working app and never prints a token", async () => {
  const { code, stdout } = await check(origin, "/api/todos");
  assert.equal(code, 0, stdout);
  assert.match(stdout, /All checks passed/);
  assert.match(stdout, /signing out ends the account/);
  assert.doesNotMatch(stdout, /cante_at_|eyJ/);
});

test("cante check fails on a route that isn't protected, and on an app that isn't running", async () => {
  assert.equal((await check(origin, "/nope")).code, 1);
  const down = await check("http://localhost:3999");
  assert.equal(down.code, 1);
  assert.match(down.stdout, /Is the app running/);
});
