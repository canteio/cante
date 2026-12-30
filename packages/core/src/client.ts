/** A small agent-side client: starting from a URL, discover, register and authenticate. */

export interface AgentCredential {
  origin: string;
  /** Secret. Store it somewhere protected and reuse it instead of registering again. */
  assertion: string;
  expiresAt: string;
  /** Secret. Only used to ask a person for approval. */
  claimToken?: string;
}

export interface ClaimRequest {
  /** Show both to your user. */
  userCode: string;
  verificationUri: string;
  /** Resolves once approved; throws if declined or the code expires. */
  wait(): Promise<void>;
}

export interface Session {
  credential: AgentCredential;
  scopes: string[];
  /**
   * fetch for same-origin paths, with the access token attached and renewed once on 401. Still 401
   * means the account is gone (signed out, revoked or expired): connect again to start over.
   */
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** Ask a person to approve this agent. On success the session gains their scopes. */
  requestApproval(): Promise<ClaimRequest>;
  /** End this agent's account on the service. The saved credential stops working. */
  signOut(): Promise<void>;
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
  const scopesOf = (value: unknown) => String(value ?? "").split(" ").filter(Boolean);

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
      claimToken: registration.claim_token,
    };
  }

  const exchange = () =>
    request(tokenEndpoint, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: credential!.assertion,
        resource: origin,
      }),
    });
  let token = await exchange();

  const session: Session = {
    credential,
    scopes: scopesOf(token.scope),
    async requestApproval() {
      const { claimToken } = session.credential;
      if (!claimToken) throw new Error("this service has no approval flow");
      const endpoint = sameOrigin(origin, server.agent_auth?.claim_endpoint);
      const started = await request(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claim_token: claimToken }),
      });
      const claim = started.claim_attempt ?? started.claim;
      return {
        userCode: claim.user_code,
        // The one-tap link when the service gives one, else the page where the code is typed.
        verificationUri: sameOrigin(origin, claim.verification_uri_complete ?? claim.verification_uri),
        async wait() {
          const deadline = Date.now() + claim.expires_in * 1000;
          let interval = claim.interval * 1000;
          while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, interval));
            const response = await fetch(tokenEndpoint, {
              method: "POST",
              redirect: "error",
              body: new URLSearchParams({
                grant_type: "urn:workos:agent-auth:grant-type:claim",
                claim_token: claimToken,
              }),
            });
            const body: any = await response.json();
            if (response.ok) {
              token = body;
              credential = { origin, assertion: body.identity_assertion, expiresAt: body.assertion_expires };
              session.credential = credential;
              session.scopes = scopesOf(body.scope);
              return;
            }
            if (body.error === "slow_down") interval += 5000;
            else if (body.error !== "authorization_pending") throw new Error(`approval: ${body.error}`);
          }
          throw new Error("approval: expired_token");
        },
      };
    },
    async signOut() {
      await request(sameOrigin(origin, server.revocation_endpoint), {
        method: "POST",
        body: new URLSearchParams({ token: session.credential.assertion }),
      });
    },
    async fetch(path, init = {}) {
      const url = sameOrigin(origin, path);
      const send = () => {
        const headers = new Headers(init.headers);
        headers.set("authorization", `Bearer ${token.access_token}`);
        return fetch(url, { ...init, headers, redirect: "error" });
      };
      const response = await send();
      if (response.status !== 401) return response;
      // The key may just have expired. If the account itself is gone, hand back the 401.
      try {
        token = await exchange();
      } catch {
        return response;
      }
      return send();
    },
  };
  return session;
}
