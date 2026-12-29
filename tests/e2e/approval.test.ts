/** An agent asks; a person approves in a real browser; the agent gains access; the person revokes it. */
import assert from "node:assert/strict";
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { connect } from "../../packages/core/dist/client.js";

const demo = resolve("examples/nextjs-demo");
const origin = "http://localhost:3220";
let server: ChildProcess;
let browser: any;

function playwright() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright");
  } catch {
    return require(`${execSync("npm root -g").toString().trim()}/playwright`);
  }
}

before(async () => {
  const next = createRequire(`${demo}/package.json`).resolve("next/package.json");
  server = spawn(process.execPath, [`${dirname(next)}/dist/bin/next`, "start", "-p", "3220"], {
    cwd: demo,
    env: { ...process.env, APP_ORIGIN: origin },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${origin}/llms.txt`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await playwright().chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.kill();
});

test("ask, approve, use, revoke", async () => {
  const agent = await connect(origin);
  assert.equal((await agent.fetch("/api/me")).status, 403);

  const ask = await agent.requestApproval();
  const page = await browser.newPage();
  await page.goto(ask.verificationUri);
  await page.getByRole("button", { name: "Continue as demo human" }).click();
  await page.getByLabel("Code from your agent").fill(ask.userCode);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Approve" }).waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByText("Approved. Your agent can continue.").waitFor();

  await ask.wait();
  const me = await agent.fetch("/api/me");
  assert.equal(me.status, 200);
  assert.match((await me.json()).approvedBy, /^human_/);

  await page.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke" }).waitFor({ state: "detached" });
  await assert.rejects(agent.fetch("/api/me"));
});
