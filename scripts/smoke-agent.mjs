// Independent HTTP client for an intentionally configured Cante sandbox.
// Run only against a demo you are authorized to use; never prints bearer credentials.
const raw = process.argv[2];
if (!raw) throw new Error("Usage: node scripts/smoke-agent.mjs <demo-url>");
const base = new URL(raw);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
if (base.protocol !== "https:" && !(local && base.protocol === "http:")) {
  throw new Error("Use HTTPS or local HTTP");
}
const origin = base.origin;
const own = (path) => {
  if (typeof path !== "string" || !path) throw new Error("Missing endpoint");
  const url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password) throw new Error("Endpoint left the selected origin");
  return url.href;
};
const read = async (path, options = {}) => {
  const response = await fetch(own(path), { redirect: "error", ...options });
  if (!response.ok) throw new Error(`${new URL(own(path)).pathname} returned ${response.status}`);
  return response;
};
const json = async (path, options) => (await read(path, options)).json();
const form = (data) => ({ method: "POST", body: new URLSearchParams(data) });

const instructions = await (await read("/auth.md")).text();
if (!instructions.includes("anonymous") || !instructions.includes(origin)) throw new Error("Discovery instructions do not match the service");
const resource = await json("/.well-known/oauth-protected-resource");
if (resource.resource !== origin || resource.authorization_servers?.[0] !== origin) throw new Error("Unexpected resource metadata");
const metadata = await json("/.well-known/oauth-authorization-server");
if (metadata.issuer !== origin || !metadata.agent_auth?.identity_types_supported?.includes("anonymous")) {
  throw new Error("No anonymous registration advertised");
}
own(metadata.token_endpoint);
own(metadata.revocation_endpoint);
const identity = await json(metadata.agent_auth.identity_endpoint, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "anonymous" }),
});
if (!identity.identity_assertion) throw new Error("Registration returned no identity");
try {
  const result = await json(metadata.token_endpoint, form({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: identity.identity_assertion, resource: origin,
  }));
  if (!result.access_token) throw new Error("No token issued");
  const scopes = String(result.scope ?? "").split(" ").filter(Boolean);
  if (!scopes.includes("sandbox:preview") || scopes.some(s => !["product:read", "sandbox:preview"].includes(s))) {
    throw new Error("Unexpected scopes");
  }
  const headers = { authorization: `Bearer ${result.access_token}`, "content-type": "application/json" };
  const product = await json("/api/product", { headers });
  const created = await json("/api/previews", { method: "POST", headers, body: JSON.stringify({ prompt: "Test agent onboarding" }) });
  const found = await json(`/api/previews/${encodeURIComponent(created.id)}`, { headers });
  if (found.id !== created.id || found.output !== created.output || found.status !== "complete") {
    throw new Error("Could not retrieve our own preview");
  }
  console.log(JSON.stringify({ origin, result: "pass", product: product.name, scopes, preview: found.output, humanLoginRequired: false }, null, 2));
} finally {
  await read(metadata.revocation_endpoint, form({ token: identity.identity_assertion }));
}
