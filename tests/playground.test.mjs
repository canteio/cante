import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";

const bundle = new URL("../site/playground/cante.js", import.meta.url);

test("the playground runs the real sign-up, refuses billing and ends with a dead key", async () => {
  const { runAgent } = await import(bundle);
  const steps = [];
  for await (const step of runAgent("https://cante.io")) steps.push(`${step.status} ${step.method} ${step.path}`);
  assert.deepEqual(steps, [
    "200 GET /auth.md",
    "200 GET /.well-known/oauth-authorization-server",
    "200 POST /agent/identity",
    "200 POST /oauth2/token",
    "201 POST /api/notes",
    "200 GET /api/notes",
    "403 POST /api/plan/upgrade",
    "200 POST /oauth2/revoke",
    "401 GET /api/notes",
  ]);
});

test("the playground bundle is built from the current core", async () => {
  const out = join(await mkdtemp(join(tmpdir(), "cante-pg-")), "cante.js");
  await promisify(execFile)(process.execPath, ["scripts/build-playground.mjs", out]);
  assert.equal(await readFile(out, "utf8"), await readFile(bundle, "utf8"), "run node scripts/build-playground.mjs");
});
