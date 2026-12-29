/** The official MCP TypeScript SDK's OAuth client against Cante, with CIMD and with legacy DCR. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { createCante, memoryStore } from "@canteio/core";

const origin = "https://app.example.com";
const clientId = "https://agent.example.net/client.json";
const redirectUri = "http://127.0.0.1:4545/callback";
const sdk = pathToFileURL(
  resolve("examples/nextjs-demo/node_modules/@modelcontextprotocol/sdk/dist/esm/client/auth.js"),
).href;

class Provider {
  redirected: URL | null = null;
  #client: any;
  #tokens: any;
  #verifier = "";
  readonly redirectUrl = redirectUri;
  readonly clientMetadata = {
    client_name: "SDK test",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
  constructor(readonly clientMetadataUrl?: string) {}
  clientInformation = () => this.#client;
  saveClientInformation = (info: any) => void (this.#client = info);
  tokens = () => this.#tokens;
  saveTokens = (tokens: any) => void (this.#tokens = tokens);
  redirectToAuthorization = (url: URL) => void (this.redirected = url);
  saveCodeVerifier = (verifier: string) => void (this.#verifier = verifier);
  codeVerifier = () => this.#verifier;
}

for (const mode of ["CIMD", "DCR"] as const) {
  test(`MCP SDK signs in with ${mode} and gets a working token`, async () => {
    const cante = createCante({
      origin,
      secret: "x".repeat(32),
      store: memoryStore(),
      serviceName: "Test",
      scopes: { "tools:read": "Use the tools." },
      oauth: { consentPath: "/consent" },
      apis: [{ type: "mcp", path: "/mcp", description: "Tools." }],
      fetchJson: async (url) => {
        if (url !== clientId) throw new Error("not found");
        return { client_id: clientId, client_name: "SDK test", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" };
      },
    });
    const { auth } = await import(sdk);
    const fetchFn = (url: string | URL, init?: RequestInit) => cante.handle(new Request(url, init));
    const provider = new Provider(mode === "CIMD" ? clientId : undefined);
    const serverUrl = origin + "/mcp";

    assert.equal(await auth(provider, { serverUrl, fetchFn }), "REDIRECT");
    const authorizeUrl = provider.redirected!;
    assert.equal(authorizeUrl.searchParams.get("client_id")?.startsWith(mode === "CIMD" ? clientId : "cante_dcr_"), true);
    assert.equal(authorizeUrl.searchParams.get("resource"), origin);

    const consent = await cante.handle(new Request(authorizeUrl));
    assert.equal(consent.status, 302);
    const ticket = new URL(consent.headers.get("location")!).searchParams.get("request")!;
    const pending = await cante.lookupAuthorization(ticket, "person-1");
    assert.equal(pending?.localRedirect, true);
    const back = new URL((await cante.decideAuthorization(ticket, "person-1", true))!);
    assert.equal(back.searchParams.get("iss"), origin);
    assert.equal(back.searchParams.get("state"), authorizeUrl.searchParams.get("state"));

    const code = back.searchParams.get("code")!;
    assert.equal(await auth(provider, { serverUrl, authorizationCode: code, fetchFn }), "AUTHORIZED");
    const { access_token } = provider.tokens();
    const ok = await cante.authorize(new Request(serverUrl, { headers: { authorization: `Bearer ${access_token}` } }), "tools:read");
    assert.ok(ok.ok);
    assert.equal(ok.agent.ownerId, "person-1");
  });
}
