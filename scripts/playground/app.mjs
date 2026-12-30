// A tiny notes app with Cante in front of it, all inside one browser tab.
// The agent below talks to it with ordinary fetch-style Requests; nothing goes over the network.
import { createCante, memoryStore } from "../../packages/core/dist/index.js";

export function createPlayground(origin) {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  const cante = createCante({
    origin,
    secret,
    store: memoryStore(),
    serviceName: "Acme Notes",
    scopes: {
      "notes:read": "Read your own notes.",
      "notes:write": "Write notes.",
    },
    docs: "GET /api/notes lists your notes. POST /api/notes with {\"text\"} adds one. Upgrading the plan needs a person.",
    // Refuse every outgoing fetch: the playground has no network and no OAuth clients.
    fetchJson: async () => { throw new Error("no network in the playground"); },
  });
  const notes = new Map();

  async function app(request) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return cante.handle(request);

    if (pathname === "/api/notes") {
      const write = request.method === "POST";
      const auth = await cante.authorize(request, write ? "notes:write" : "notes:read");
      if (!auth.ok) return auth.response;
      const mine = notes.get(auth.agent.accountId) ?? [];
      notes.set(auth.agent.accountId, mine);
      if (!write) return Response.json({ notes: mine });
      const { text } = await request.json();
      const note = { id: mine.length + 1, text: String(text).slice(0, 200) };
      mine.push(note);
      return Response.json(note, { status: 201 });
    }
    if (pathname === "/api/plan/upgrade" && request.method === "POST") {
      // No anonymous agent ever gets this scope, so this always says no.
      const auth = await cante.authorize(request, "billing:write");
      if (!auth.ok) return auth.response;
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  /** Call the app like fetch, and say how long it took. */
  async function call(method, path, { json, form, token } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    let body;
    if (json) { headers["content-type"] = "application/json"; body = JSON.stringify(json); }
    if (form) body = new URLSearchParams(form);
    const started = performance.now();
    const response = await app(new Request(new URL(path, origin), { method, headers, body }));
    const ms = performance.now() - started;
    const type = response.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await response.json() : await response.text();
    return { method, path, status: response.status, ms, data };
  }

  return { call };
}

/** The same steps a real agent takes, one at a time, so the page can show each. */
export async function* runAgent(origin) {
  const { call } = createPlayground(origin);

  const doc = await call("GET", "/auth.md");
  yield { ...doc, note: "Reads the sign-up instructions" };

  const meta = await call("GET", "/.well-known/oauth-authorization-server");
  yield { ...meta, note: "Finds the endpoints" };
  const { identity_endpoint } = meta.data.agent_auth;

  const id = await call("POST", new URL(identity_endpoint).pathname, { json: { type: "anonymous" } });
  yield { ...id, note: "Signs up. No email, no password" };

  const token = await call("POST", new URL(meta.data.token_endpoint).pathname, {
    form: {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: id.data.identity_assertion,
      resource: origin,
    },
  });
  yield { ...token, note: "Swaps it for a short-lived key" };
  const key = token.data.access_token;

  yield { ...(await call("POST", "/api/notes", { token: key, json: { text: "Buy milk" } })), note: "Uses the app" };
  yield { ...(await call("GET", "/api/notes", { token: key })), note: "Reads its own notes" };
  yield { ...(await call("POST", "/api/plan/upgrade", { token: key })), note: "Tries to spend money. Not allowed" };

  const out = await call("POST", new URL(meta.data.revocation_endpoint).pathname, {
    form: { token: id.data.identity_assertion },
  });
  yield { ...out, note: "Signs out" };
  yield { ...(await call("GET", "/api/notes", { token: key })), note: "Old key is dead" };
}
