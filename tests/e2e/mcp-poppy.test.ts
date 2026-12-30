/** The official MCP client and a third-party Poppy 1.0 SDK against the demo. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { connect } from "../../packages/core/dist/client.js";

const demo = resolve("examples/nextjs-demo");
const fromDemo = createRequire(`${demo}/package.json`);
const load = (path: string) => import(pathToFileURL(`${demo}/node_modules/${path}`).href);
const port = 3218;
const local = `http://localhost:${port}`;
let server: ChildProcess;

async function start(origin: string) {
  const next = fromDemo.resolve("next/package.json");
  server = spawn(process.execPath, [`${dirname(next)}/dist/bin/next`, "start", "-p", String(port)], {
    cwd: demo,
    env: { ...process.env, APP_ORIGIN: origin, CANTE_EPHEMERAL_DEMO: "1", CANTE_DEMO_LOGIN: "1", CANTE_SECRET: "test-secret-".repeat(4) },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${local}/llms.txt`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("demo did not start");
}
after(() => void server?.kill());

async function mcpClient(url: string, fetchFn: (url: any, init?: any) => Promise<Response>) {
  const { Client } = await load("@modelcontextprotocol/sdk/dist/esm/client/index.js");
  const { StreamableHTTPClientTransport } = await load("@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js");
  const client = new Client({ name: "e2e", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { fetch: fetchFn }));
  return client;
}
const names = async (client: any) => (await client.listTools()).tools.map((t: any) => t.name).sort();

test("MCP: signed out sees product info; an agent account unlocks its own sandbox", async () => {
  await start(local);
  const anonymous = await mcpClient(`${local}/mcp`, fetch);
  assert.deepEqual(await names(anonymous), ["get_product"]);

  const session = await connect(local);
  const agent = await mcpClient(`${local}/mcp`, (url, init) => session.fetch(String(url), init));
  assert.deepEqual(await names(agent), ["create_preview", "get_preview", "get_product"]);
  const created = await agent.callTool({ name: "create_preview", arguments: { prompt: "a sunrise" } });
  const { id } = JSON.parse(created.content[0].text);
  const read = await agent.callTool({ name: "get_preview", arguments: { id } });
  assert.match(read.content[0].text, /a sunrise/);

  const forged = await fetch(`${local}/mcp`, { method: "POST", body: "{}", headers: { authorization: "Bearer no" } });
  assert.equal(forged.status, 401);
  server.kill();
  await new Promise((r) => server.once("exit", r));
});

test("MCP OAuth: the SDK's client registers and reaches the consent page", async () => {
  await start(local);
  const { auth } = await load("@modelcontextprotocol/sdk/dist/esm/client/auth.js");
  let saved: any;
  let redirected: URL | null = null;
  const provider = {
    redirectUrl: "http://127.0.0.1:4545/callback",
    clientMetadata: { client_name: "e2e", redirect_uris: ["http://127.0.0.1:4545/callback"], token_endpoint_auth_method: "none" },
    clientInformation: () => saved,
    saveClientInformation: (info: any) => void (saved = info),
    tokens: () => undefined,
    saveTokens: () => {},
    redirectToAuthorization: (url: URL) => void (redirected = url),
    saveCodeVerifier: () => {},
    codeVerifier: () => "",
  };
  assert.equal(await auth(provider, { serverUrl: `${local}/mcp` }), "REDIRECT");
  assert.match(saved.client_id, /^cante_dcr_/);
  const toConsent = await fetch(redirected!, { redirect: "manual" });
  assert.equal(toConsent.status, 302);
  const consent = new URL(toConsent.headers.get("location")!);
  assert.equal(consent.pathname, "/consent");
  const response = await fetch(consent);
  assert.equal(response.headers.get("x-frame-options"), "DENY", "the consent page can't be framed");
  assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  const page = await response.text();
  assert.match(page, /Continue as demo human/, "a person must sign in before approving");
  server.kill();
  await new Promise((r) => server.once("exit", r));
});

test("Poppy: an independent SDK discovers the demo and calls its MCP server signed out", async () => {
  const origin = "https://shop.example.com";
  await start(origin);
  const metadata = await (await fetch(local + "/.well-known/oauth-authorization-server")).json();
  assert.equal(metadata.agent_auth.claim_endpoint, undefined, "hosted demo must not advertise claim without human login");
  // The SDK insists on https, so route the public origin to the local server.
  const route = (input: any, init?: any) => fetch(String(input).replace(origin, local), init);
  const { PoppyAgent } = await load("@descope/poppy-agent/dist/index.js");
  const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const agent = new PoppyAgent({
    clientId: "https://agent.example.net/agent.json",
    signingKey: { privateKey, kid: "test" },
    redirectUri: "https://agent.example.net/callback",
    fetch: route,
  });
  const company = await agent.discover("shop.example.com");
  assert.equal(company.protocolVersion, "1.0");
  assert.deepEqual(company.apis.map((a: any) => a.type), ["mcp", "openapi"]);

  const session = (await agent.user(company, "user-1")).session();
  const client = await mcpClient(`${origin}/mcp`, (url, init) => session.fetch(url, init));
  assert.deepEqual(await names(client), ["get_product"]);
});
