/** A small agent-side client: starting from a URL, discover, register and authenticate. */

export interface AgentCredential {
  origin: string;
  /** Secret. Store it somewhere protected and reuse it instead of registering again. */
  assertion: string;
  expiresAt: string;
}

export interface Session {
  credential: AgentCredential;
  scopes: string[];
  /** fetch for same-origin paths, with the access token attached and renewed once on 401. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

/**
 * Discovery documents are untrusted input. Every endpoint must stay on the origin the
 * caller named, and redirects are refused, so a document cannot send credentials elsewhere.
 */
function sameOrigin(origin: string, value: unknown): string {
  if (typeof value !== "string") throw new Error("discovery: missing endpoint");
  const url = new URL(value, origin);
  if (url.origin !== origin) throw new Error(`discovery: endpoint leaves ${origin}`);
  return url.href;
}

async function request(url: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(url, { ...init, redirect: "error" });
  if (!response.ok) throw new Error(`${new URL(url).pathname} returned ${response.status}`);
  return response.json();
}

export async function connect(serviceUrl: string, saved?: AgentCredential): Promise<Session> {
  const base = new URL(serviceUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !local) throw new Error("refusing to use http for a remote host");
  const origin = base.origin;

  const resource = await request(`${origin}/.well-known/oauth-protected-resource`);
  const issuer = sameOrigin(origin, resource.authorization_servers?.[0]);
  const server = await request(new URL("/.well-known/oauth-authorization-server", issuer).href);
  const tokenEndpoint = sameOrigin(origin, server.token_endpoint);

  let credential = saved;
  if (credential && credential.origin !== origin) {
    throw new Error("saved credential belongs to another origin");
  }
  if (!credential) {
    if (!server.agent_auth?.identity_types_supported?.includes("anonymous")) {
      throw new Error("service does not offer anonymous agent registration");
    }
    const registration = await request(sameOrigin(origin, server.agent_auth.identity_endpoint), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "anonymous" }),
    });
    credential = {
      origin,
      assertion: registration.identity_assertion,
      expiresAt: registration.assertion_expires,
    };
  }

  const exchange = () =>
    request(tokenEndpoint, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: credential.assertion,
        resource: origin,
      }),
    });
  let token = await exchange();

  return {
    credential,
    scopes: String(token.scope ?? "").split(" "),
    async fetch(path, init = {}) {
      const url = sameOrigin(origin, path);
      const send = () => {
        const headers = new Headers(init.headers);
        headers.set("authorization", `Bearer ${token.access_token}`);
        return fetch(url, { ...init, headers, redirect: "error" });
      };
      const response = await send();
      if (response.status !== 401) return response;
      token = await exchange();
      return send();
    },
  };
}
