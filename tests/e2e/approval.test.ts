/** An agent asks; a person approves in a real browser; the agent gains access; the person revokes it. */
import assert from "node:assert/strict";
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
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
    env: { ...process.env, APP_ORIGIN: origin, CANTE_DEMO_LOGIN: "1" },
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
  // One tap: the link opens the Approve screen with the code shown, and nothing is approved yet.
  assert.equal(ask.verificationUri, `${origin}/claim?code=${ask.userCode}`);
  await page.goto(ask.verificationUri);
  await page.getByRole("button", { name: "Continue as demo human" }).click();
  await page.getByRole("button", { name: "Approve" }).waitFor();
  await page.getByText(`${ask.userCode.slice(0, 3)} ${ask.userCode.slice(3)}`).waitFor();
  assert.equal((await agent.fetch("/api/me")).status, 403, "opening the link approved nothing");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByText("Approved. Your agent can continue.").waitFor();

  await ask.wait();
  const me = await agent.fetch("/api/me");
  assert.equal(me.status, 200);
  assert.match((await me.json()).approvedBy, /^human_/);

  await page.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke" }).waitFor({ state: "detached" });
  // Revoked: the client tries to renew once, can't, and hands back the 401.
  assert.equal((await agent.fetch("/api/me")).status, 401);
});

test("device sign-in: the agent shows a code, the person types it, the agent gets in", async () => {
  const post = async (path: string, body: string, type = "application/x-www-form-urlencoded") =>
    fetch(origin + path, { method: "POST", body, headers: { "content-type": type } });
  const client = await (await post("/oauth2/register", JSON.stringify({ redirect_uris: ["http://127.0.0.1:9/cb"] }), "application/json")).json();
  const started = await (await post("/oauth2/device_authorization", `client_id=${client.client_id}&scope=product:read`)).json();
  assert.equal(started.verification_uri, `${origin}/device`);
  const poll = async () =>
    (await post("/oauth2/token", `grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=${started.device_code}&client_id=${client.client_id}`)).json();
  assert.equal((await poll()).error, "authorization_pending");

  const page = await browser.newPage();
  await page.goto(started.verification_uri);
  await page.getByRole("button", { name: "Continue as demo human" }).click();
  await page.getByLabel("Code from your agent").fill(started.user_code);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByText("Done. Go back to your agent").waitFor();

  await new Promise((r) => setTimeout(r, 5200));
  const tokens = await poll();
  assert.ok(tokens.access_token, JSON.stringify(tokens));
  const product = await fetch(`${origin}/api/product`, { headers: { authorization: `Bearer ${tokens.access_token}` } });
  assert.equal(product.status, 200);
});

test("the demo login refuses a request addressed to another host", async () => {
  const body = await new Promise<string>((done, fail) => {
    const req = request(`${origin}/claim`, { headers: { host: "shop.example.com" } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => done(text));
    });
    req.on("error", fail);
    req.end();
  });
  assert.doesNotMatch(body, /Continue as demo human/);
});
