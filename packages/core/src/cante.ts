import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Account, Limit, Store } from "./store.js";

export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const ASSERTION_TYP = "cante-assertion+jwt";
const MAX_BODY_BYTES = 8 * 1024;

export interface CanteConfig {
  /** Public origin of your app, e.g. "https://app.example.com". http is allowed for localhost only. */
  origin: string;
  /** At least 32 bytes of random secret used to sign identity assertions. */
  secret: string;
  store: Store;
  serviceName: string;
  /** Every scope a new anonymous agent receives, with a description agents can read. */
  scopes: Record<string, string>;
  /** Extra markdown appended to /auth.md, e.g. the endpoints each scope unlocks. */
  docs?: string;
  /** MCP servers and OpenAPI documents to list in llms.txt and poppy.json. */
  apis?: { type: "mcp" | "openapi"; path: string; description: string }[];
  accountTtlSeconds?: number;
  tokenTtlSeconds?: number;
  limits?: {
    /** Across all callers. Anonymous identities are free to mint, so keep this bounded. */
    registrationsPerHour?: number;
    /** Per value returned by `clientKey`. */
    registrationsPerClientPerHour?: number;
    tokensPerAccountPerHour?: number;
    requestsPerAccountPerMinute?: number;
  };
  /**
   * A rate-limit signal such as a client IP, taken from a header your own proxy sets.
   * It is never treated as identity.
   */
  clientKey?: (request: Request) => string | null;
  /** Account and session events. Never receives tokens or assertions. */
  onEvent?: (event: CanteEvent) => void;
  now?: () => number;
}

export type CanteEvent = {
  type: "account.created" | "account.revoked" | "token.issued" | "token.revoked";
  accountId: string;
};

export interface Agent {
  accountId: string;
  scopes: string[];
}

export type AuthResult = { ok: true; agent: Agent } | { ok: false; response: Response };

export type Cante = ReturnType<typeof createCante>;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
}

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

/** Read at most MAX_BODY_BYTES; returns null when the body is larger. */
async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseOrigin(value: string): string {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("cante: origin must use https (http is allowed for localhost only)");
  }
  return url.origin;
}

export function createCante(config: CanteConfig) {
  const origin = parseOrigin(config.origin);
  if (Buffer.byteLength(config.secret) < 32) {
    throw new Error("cante: secret must be at least 32 bytes");
  }
  const key = new TextEncoder().encode(config.secret);
  const { store } = config;
  const now = config.now ?? Date.now;
  const scopeNames = Object.keys(config.scopes);
  const accountTtl = config.accountTtlSeconds ?? 24 * 3600;
  const tokenTtl = config.tokenTtlSeconds ?? 15 * 60;
  const limits = {
    registrationsPerHour: 100,
    registrationsPerClientPerHour: 5,
    tokensPerAccountPerHour: 20,
    requestsPerAccountPerMinute: 60,
    ...config.limits,
  };

  const paths = {
    resourceMetadata: "/.well-known/oauth-protected-resource",
    serverMetadata: "/.well-known/oauth-authorization-server",
    authMd: "/auth.md",
    llmsTxt: "/llms.txt",
    poppy: "/.well-known/poppy.json",
    identity: "/agent/identity",
    token: "/oauth2/token",
    revoke: "/oauth2/revoke",
  } as const;
  const url = (path: string) => origin + path;
  const challenge = (extra = "") =>
    `Bearer resource_metadata="${url(paths.resourceMetadata)}"${extra}`;

  const refreshAudience = url(paths.token);

  const resourceMetadata = () => ({
    resource: origin,
    resource_name: config.serviceName,
    authorization_servers: [origin],
    scopes_supported: scopeNames,
    bearer_methods_supported: ["header"],
  });

  const serverMetadata = () => ({
    issuer: origin,
    token_endpoint: url(paths.token),
    revocation_endpoint: url(paths.revoke),
    scopes_supported: scopeNames,
    grant_types_supported: [JWT_BEARER_GRANT, "refresh_token"],
    protected_resources: [origin],
    token_endpoint_auth_methods_supported: ["none"],
    agent_auth: {
      skill: url(paths.authMd),
      identity_endpoint: url(paths.identity),
      identity_types_supported: ["anonymous"],
    },
  });

  const apis = config.apis ?? [];

  const llmsTxt = () => `# ${config.serviceName}

> AI agents can create their own restricted account here. No human sign-up or API key.

- [Agent registration and authentication](${url(paths.authMd)})
${apis.map((a) => `- [${a.type === "mcp" ? "MCP server" : "OpenAPI"}](${url(a.path)}): ${a.description}`).join("\n")}
`;

  // Poppy 1.0 discovery only: no user sign-in, and Poppy-Session headers are not verified.
  const poppy = () => ({
    protocol_version: "1.0",
    organization: { domain: new URL(origin).host, name: config.serviceName },
    auth: { disabled: true },
    apis: apis.map((a) => ({ type: a.type, url: url(a.path), description: a.description })),
  });

  const authMd = () => `# auth.md

How an AI agent gets its own restricted account on ${config.serviceName}. No human sign-up,
email address or API key is needed. (Experimental implementation of the auth.md anonymous flow.)

## 1. Register

\`\`\`
POST ${url(paths.identity)}
content-type: application/json

{"type":"anonymous"}
\`\`\`

The response holds \`identity_assertion\` (valid until \`assertion_expires\`). It is a secret:
keep it in protected storage, never in logs or conversation history. It cannot be recovered.

## 2. Get an access token

\`\`\`
POST ${url(paths.token)}
content-type: application/x-www-form-urlencoded

grant_type=${JWT_BEARER_GRANT}&assertion=<identity_assertion>
\`\`\`

Send it as \`Authorization: Bearer <access_token>\`. When it expires (${tokenTtl}s), repeat this
step with the same assertion (or use \`grant_type=refresh_token\`). Do not register again.

## 3. Scopes

${scopeNames.map((s) => `- \`${s}\`: ${config.scopes[s]}`).join("\n")}

Anything not listed here is unavailable to agent accounts. Accounts expire after ${accountTtl}s.
This service has no claim flow, so an agent account cannot be linked to a person or upgraded.

## Revoke

\`POST ${url(paths.revoke)}\` with form field \`token\`. Revoking an access token ends that
token. Revoking the identity_assertion closes the account.

## Errors

\`429\` means a quota is spent: wait, do not register a new account to get around it.
${config.docs ? `\n${config.docs}\n` : ""}`;

  async function register(request: Request): Promise<Response> {
    const body = await readBody(request);
    if (body === null) return oauthError("invalid_request", "body too large", 413);
    let type: unknown;
    try {
      type = (JSON.parse(body) as { type?: unknown } | null)?.type;
    } catch {
      return oauthError("invalid_request", "body must be JSON");
    }
    if (type !== "anonymous") {
      return oauthError("invalid_request", 'only type "anonymous" is supported');
    }

    const time = now();
    const quota: Limit[] = [
      { key: "register:global", max: limits.registrationsPerHour, windowSeconds: 3600 },
    ];
    const client = config.clientKey?.(request);
    if (client) {
      quota.push({
        key: `register:client:${hash(client)}`,
        max: limits.registrationsPerClientPerHour,
        windowSeconds: 3600,
      });
    }
    if (!(await store.consume(quota, time))) {
      return oauthError("rate_limited", "registration quota reached", 429);
    }

    const account: Account = {
      id: `agent_${randomUUID()}`,
      createdAt: time,
      expiresAt: time + accountTtl * 1000,
      revokedAt: null,
    };
    await store.createAccount(account);
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256", typ: ASSERTION_TYP })
      .setIssuer(origin)
      .setAudience(origin)
      .setSubject(account.id)
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(time / 1000))
      .setExpirationTime(Math.floor(account.expiresAt / 1000))
      .sign(key);
    config.onEvent?.({ type: "account.created", accountId: account.id });

    return json({
      registration_id: account.id,
      registration_type: "anonymous",
      identity_assertion: assertion,
      assertion_expires: new Date(account.expiresAt).toISOString(),
      pre_claim_scopes: scopeNames,
    });
  }

  async function activeAccount(id: string): Promise<Account | null> {
    const account = await store.getAccount(id);
    return account && account.revokedAt === null && account.expiresAt > now() ? account : null;
  }

  async function assertionSubject(assertion: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(assertion, key, {
        algorithms: ["HS256"],
        typ: ASSERTION_TYP,
        issuer: origin,
        audience: origin,
        requiredClaims: ["sub", "exp"],
        currentDate: new Date(now()),
      });
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }

  async function form(request: Request): Promise<URLSearchParams | null> {
    const body = await readBody(request);
    return body === null ? null : new URLSearchParams(body);
  }

  async function token(request: Request): Promise<Response> {
    const params = await form(request);
    if (!params) return oauthError("invalid_request", "body too large", 413);
    const grant = params.get("grant_type");
    if (grant !== JWT_BEARER_GRANT && grant !== "refresh_token") {
      return oauthError("unsupported_grant_type", `use ${JWT_BEARER_GRANT} or refresh_token`);
    }
    const resource = params.get("resource");
    if (resource !== null && resource.replace(/\/$/, "") !== origin) {
      return oauthError("invalid_target", "unknown resource");
    }

    let subject: string | null = null;
    let allowed = scopeNames;
    if (grant === JWT_BEARER_GRANT) {
      subject = await assertionSubject(params.get("assertion") ?? "");
    } else {
      const record = await store.getToken(hash(params.get("refresh_token") ?? ""));
      if (record && record.audience === refreshAudience && record.expiresAt > now()) {
        // The store's atomic counter makes each refresh token single use.
        const once = { key: `refresh:${record.hash}`, max: 1, windowSeconds: accountTtl };
        if (await store.consume([once], now())) {
          await store.deleteToken(record.hash);
          subject = record.accountId;
          allowed = record.scopes;
        }
      }
    }
    const account = subject ? await activeAccount(subject) : null;
    if (!account) return oauthError("invalid_grant", "grant is invalid, expired or revoked");

    const requested = params.get("scope")?.split(" ").filter(Boolean);
    if (requested?.some((s) => !allowed.includes(s))) {
      return oauthError("invalid_scope", "scope is not available to this account");
    }
    const scopes = requested?.length ? requested : allowed;

    const time = now();
    const quota = {
      key: `token:${account.id}`,
      max: limits.tokensPerAccountPerHour,
      windowSeconds: 3600,
    };
    if (!(await store.consume([quota], time))) {
      return oauthError("rate_limited", "token quota reached", 429);
    }

    const accessToken = `cante_at_${randomBytes(32).toString("base64url")}`;
    const expiresAt = Math.min(time + tokenTtl * 1000, account.expiresAt);
    await store.saveToken({
      hash: hash(accessToken),
      accountId: account.id,
      scopes,
      audience: origin,
      expiresAt,
    });
    // Stored under a different audience, so it can never be used as an access token.
    const refreshToken = `cante_rt_${randomBytes(32).toString("base64url")}`;
    await store.saveToken({
      hash: hash(refreshToken),
      accountId: account.id,
      scopes,
      audience: refreshAudience,
      expiresAt: account.expiresAt,
    });
    config.onEvent?.({ type: "token.issued", accountId: account.id });
    return json({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: Math.floor((expiresAt - time) / 1000),
      scope: scopes.join(" "),
      refresh_token: refreshToken,
    });
  }

  async function revokeAccount(accountId: string): Promise<void> {
    await store.revokeAccount(accountId, now());
    config.onEvent?.({ type: "account.revoked", accountId });
  }

  // RFC 7009: answer 200 whether or not the token was known.
  async function revoke(request: Request): Promise<Response> {
    const params = await form(request);
    const value = params?.get("token");
    if (!value) return oauthError("invalid_request", "token is required");
    const record = await store.getToken(hash(value));
    if (record) {
      await store.deleteToken(record.hash);
      config.onEvent?.({ type: "token.revoked", accountId: record.accountId });
    } else {
      const subject = await assertionSubject(value);
      if (subject) await revokeAccount(subject);
    }
    return json({});
  }

  /** Serve the discovery and OAuth routes. Returns 404 for any other path. */
  async function handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const get: Record<string, () => Response> = {
      [paths.resourceMetadata]: () => json(resourceMetadata()),
      [paths.serverMetadata]: () => json(serverMetadata()),
      [paths.authMd]: () =>
        new Response(authMd(), { headers: { "content-type": "text/markdown; charset=utf-8" } }),
    };
    const text = (body: string) =>
      new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8" } });
    get[paths.llmsTxt] = () => text(llmsTxt());
    if (apis.length) get[paths.poppy] = () => json(poppy());
    const post: Record<string, (r: Request) => Promise<Response>> = {
      [paths.identity]: register,
      [paths.token]: token,
      [paths.revoke]: revoke,
    };
    if (request.method === "GET" && Object.hasOwn(get, pathname)) return get[pathname]!();
    if (request.method === "POST" && Object.hasOwn(post, pathname)) return post[pathname]!(request);
    return json({ error: "not_found" }, 404);
  }

  /** Check the bearer token and one scope. Call this on every agent operation. */
  async function authorize(request: Request, scope: string): Promise<AuthResult> {
    const deny = (status: number, error: string, extra: string): AuthResult => ({
      ok: false,
      response: json({ error }, status, { "www-authenticate": challenge(extra) }),
    });
    const header = request.headers.get("authorization");
    const bearer = header?.match(/^Bearer +([^ ]+)$/i)?.[1];
    if (!bearer) return deny(401, "unauthorized", "");

    const record = await store.getToken(hash(bearer));
    const account =
      record && record.audience === origin && record.expiresAt > now()
        ? await activeAccount(record.accountId)
        : null;
    if (!record || !account) return deny(401, "invalid_token", ', error="invalid_token"');
    if (!record.scopes.includes(scope)) {
      return deny(403, "insufficient_scope", `, error="insufficient_scope", scope="${scope}"`);
    }
    const quota = {
      key: `request:${account.id}`,
      max: limits.requestsPerAccountPerMinute,
      windowSeconds: 60,
    };
    if (!(await store.consume([quota], now()))) {
      return { ok: false, response: json({ error: "rate_limited" }, 429) };
    }
    return { ok: true, agent: { accountId: account.id, scopes: record.scopes } };
  }

  /**
   * Spend from a budget for a costly operation: per account and across all accounts.
   * The global cap is what bounds spend when someone mints many identities.
   */
  function consumeBudget(
    agent: Agent,
    name: string,
    budget: { perAccount: number; global: number; windowSeconds: number },
  ): Promise<boolean> {
    const { windowSeconds } = budget;
    return store.consume(
      [
        { key: `budget:${name}:${agent.accountId}`, max: budget.perAccount, windowSeconds },
        { key: `budget:${name}:global`, max: budget.global, windowSeconds },
      ],
      now(),
    );
  }

  return {
    origin,
    paths,
    handle,
    authorize,
    consumeBudget,
    revokeAccount,
    cleanup: () => store.cleanup(now()),
  };
}
