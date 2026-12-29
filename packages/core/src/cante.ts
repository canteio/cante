import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Account, Limit, Store } from "./store.js";

export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const ASSERTION_TYP = "oauth-id-jag+jwt";
const MAX_BODY_BYTES = 8 * 1024;
export const CLAIM_GRANT = "urn:workos:agent-auth:grant-type:claim";
const CODE_TTL_SECONDS = 10 * 60;
const POLL_SECONDS = 5;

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
  /**
   * Let a signed-in person approve an agent, linking it to them with more scopes.
   * Your app provides the page at `verificationPath` and calls `decideClaim` from it.
   */
  claim?: {
    verificationPath: string;
    scopes: Record<string, string>;
    accountTtlSeconds?: number;
  };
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
  type:
    | "account.created"
    | "account.claimed"
    | "account.revoked"
    | "claim.denied"
    | "token.issued"
    | "token.revoked";
  accountId: string;
};

export interface Agent {
  accountId: string;
  scopes: string[];
  /** Set once a person has approved this agent. */
  ownerId: string | null;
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
  const { claim } = config;
  const claimedTtl = claim?.accountTtlSeconds ?? 30 * 24 * 3600;
  const claimScopes = Object.keys(claim?.scopes ?? {});
  const scopesFor = (a: Account) => (a.ownerId ? [...new Set([...scopeNames, ...claimScopes])] : scopeNames);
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
    claim: "/agent/identity/claim",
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
    scopes_supported: [...new Set([...scopeNames, ...claimScopes])],
    bearer_methods_supported: ["header"],
  });

  const serverMetadata = () => ({
    issuer: origin,
    token_endpoint: url(paths.token),
    revocation_endpoint: url(paths.revoke),
    scopes_supported: [...new Set([...scopeNames, ...claimScopes])],
    grant_types_supported: [JWT_BEARER_GRANT, "refresh_token", ...(claim ? [CLAIM_GRANT] : [])],
    protected_resources: [origin],
    token_endpoint_auth_methods_supported: ["none"],
    agent_auth: {
      skill: url(paths.authMd),
      identity_endpoint: url(paths.identity),
      ...(claim && { claim_endpoint: url(paths.claim) }),
      identity_types_supported: ["anonymous"],
    },
  });

  const apis = config.apis ?? [];

  const claimDocs = () =>
    !claim
      ? "This service has no claim flow, so an agent account cannot be linked to a person or upgraded.\n"
      : `
## 4. Ask your user for approval (only when you need it)

Extra scopes, after a person approves:

${claimScopes.map((s) => `- \`${s}\`: ${claim.scopes[s]}`).join("\n")}

1. \`POST ${url(paths.claim)}\` with JSON \`{"claim_token":"..."}\` (from registration).
2. Show your user \`claim_attempt.verification_uri\` and \`claim_attempt.user_code\`. They approve
   while signed in.
   Never approve it yourself and never ask for their password.
3. Every \`interval\` seconds, \`POST ${url(paths.token)}\` with form fields
   \`grant_type=${CLAIM_GRANT}\` and \`claim_token\`.
4. On success, replace your old \`identity_assertion\` with the new one. Old credentials stop working.
`;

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
${claimDocs()}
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

    const claimToken = claim ? `cante_ct_${randomBytes(32).toString("base64url")}` : null;
    const account: Account = {
      id: `agent_${randomUUID()}`,
      createdAt: time,
      expiresAt: time + accountTtl * 1000,
      revokedAt: null,
      ownerId: null,
      claimHash: claimToken ? hash(claimToken) : null,
      codeHash: null,
      codeExpiresAt: null,
      deniedAt: null,
    };
    await store.createAccount(account);
    const assertion = await sign(account, false);
    config.onEvent?.({ type: "account.created", accountId: account.id });

    return json({
      registration_id: account.id,
      registration_type: "anonymous",
      identity_assertion: assertion,
      assertion_expires: new Date(account.expiresAt).toISOString(),
      pre_claim_scopes: scopeNames,
      ...(claimToken && {
        claim_url: url(paths.claim),
        claim_token: claimToken,
        claim_token_expires: new Date(account.expiresAt).toISOString(),
        post_claim_scopes: claimScopes,
      }),
    });
  }

  /** `claimed` pins an assertion to the account's state, so approval retires the old one. */
  function sign(account: Account, claimed: boolean): Promise<string> {
    return new SignJWT({ claimed })
      .setProtectedHeader({ alg: "HS256", typ: ASSERTION_TYP })
      .setIssuer(origin)
      .setAudience(origin)
      .setSubject(account.id)
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(now() / 1000))
      .setExpirationTime(Math.floor(account.expiresAt / 1000))
      .sign(key);
  }

  async function activeAccount(id: string): Promise<Account | null> {
    const account = await store.getAccount(id);
    return account && account.revokedAt === null && account.expiresAt > now() ? account : null;
  }

  async function verifyAssertion(assertion: string): Promise<{ id: string; claimed: boolean } | null> {
    try {
      const { payload } = await jwtVerify(assertion, key, {
        algorithms: ["HS256"],
        typ: ASSERTION_TYP,
        issuer: origin,
        audience: origin,
        requiredClaims: ["sub", "exp"],
        currentDate: new Date(now()),
      });
      return payload.sub ? { id: payload.sub, claimed: payload.claimed === true } : null;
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
    if (grant === CLAIM_GRANT && claim) return claimGrant(params.get("claim_token") ?? "");
    if (grant !== JWT_BEARER_GRANT && grant !== "refresh_token") {
      return oauthError("unsupported_grant_type", `use ${JWT_BEARER_GRANT} or refresh_token`);
    }
    const resource = params.get("resource");
    if (resource !== null && resource.replace(/\/$/, "") !== origin) {
      return oauthError("invalid_target", "unknown resource");
    }

    let subject: string | null = null;
    let allowed: string[] | null = null;
    let claimed: boolean | null = null;
    if (grant === JWT_BEARER_GRANT) {
      const assertion = await verifyAssertion(params.get("assertion") ?? "");
      subject = assertion?.id ?? null;
      claimed = assertion?.claimed ?? null;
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
    if (!account || (claimed !== null && claimed !== (account.ownerId !== null))) {
      return oauthError("invalid_grant", "grant is invalid, expired or revoked");
    }
    allowed ??= scopesFor(account);

    const requested = params.get("scope")?.split(" ").filter(Boolean);
    if (requested?.some((s) => !allowed.includes(s))) {
      return oauthError("invalid_scope", "scope is not available to this account");
    }
    const scopes = requested?.length ? requested : allowed;

    if (!(await store.consume([tokenQuota(account)], now()))) {
      return oauthError("rate_limited", "token quota reached", 429);
    }
    return json(await issue(account, scopes));
  }

  const tokenQuota = (account: Account): Limit => ({
    key: `token:${account.id}`,
    max: limits.tokensPerAccountPerHour,
    windowSeconds: 3600,
  });

  async function issue(account: Account, scopes: string[]) {
    const time = now();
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
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: Math.floor((expiresAt - time) / 1000),
      scope: scopes.join(" "),
      refresh_token: refreshToken,
    };
  }

  async function requestClaim(request: Request): Promise<Response> {
    const body = await readBody(request);
    if (body === null) return oauthError("invalid_request", "body too large", 413);
    let claimToken: unknown;
    try {
      claimToken = (JSON.parse(body) as { claim_token?: unknown } | null)?.claim_token;
    } catch {
      return oauthError("invalid_request", "body must be JSON");
    }
    const account = await byClaimToken(typeof claimToken === "string" ? claimToken : "");
    if (!account) return oauthError("invalid_claim_token", "claim token is invalid or expired");
    if (account.ownerId || account.deniedAt) {
      return oauthError("claimed_or_in_flight", "this agent was already approved or declined");
    }
    const time = now();
    const quota = { key: `claim:${account.id}`, max: 5, windowSeconds: 3600 };
    if (!(await store.consume([quota], time))) {
      return oauthError("rate_limited", "too many codes requested", 429);
    }

    let code = "";
    do code = String(randomInt(1_000_000)).padStart(6, "0");
    while ((await byCode(code)) !== null);
    await store.updateAccount(account.id, {
      codeHash: hash(code),
      codeExpiresAt: time + CODE_TTL_SECONDS * 1000,
    });
    const attempt = {
      user_code: code,
      // The code is typed by the person, never carried in the link, to resist phishing.
      verification_uri: url(claim!.verificationPath),
      expires_in: CODE_TTL_SECONDS,
      interval: POLL_SECONDS,
    };
    return json({
      registration_id: account.id,
      claim_attempt_id: `cla_${randomUUID()}`,
      status: "initiated",
      expires_at: new Date(time + CODE_TTL_SECONDS * 1000).toISOString(),
      claim_attempt: attempt,
      // Same block under its older name, for clients written before claim_attempt.
      claim: attempt,
    });
  }

  async function byClaimToken(claimToken: string): Promise<Account | null> {
    const [found] = await store.findAccounts({ claimHash: hash(claimToken) });
    return found ? activeAccount(found.id) : null;
  }

  /** The account waiting on this code, if the code is still usable. */
  async function byCode(code: string): Promise<Account | null> {
    const found = await store.findAccounts({ codeHash: hash(code) });
    const live = found.find((a) => (a.codeExpiresAt ?? 0) > now());
    return live ? activeAccount(live.id) : null;
  }

  async function claimGrant(claimToken: string): Promise<Response> {
    const account = await byClaimToken(claimToken);
    if (!account) return oauthError("invalid_grant", "claim token is invalid, expired or revoked");
    const poll = { key: `claim-poll:${account.id}`, max: 1, windowSeconds: POLL_SECONDS };
    if (!(await store.consume([poll], now()))) return oauthError("slow_down", "poll less often");
    if (account.deniedAt) return oauthError("access_denied", "the person declined");
    if (!account.ownerId) {
      return account.codeExpiresAt && account.codeExpiresAt > now()
        ? oauthError("authorization_pending", "waiting for the person to approve")
        : oauthError("expired_token", "request a new code");
    }
    const once = { key: `claim-use:${account.id}`, max: 1, windowSeconds: claimedTtl };
    if (!(await store.consume([once], now()))) {
      return oauthError("invalid_grant", "claim token already used");
    }
    return json({
      ...(await issue(account, scopesFor(account))),
      identity_assertion: await sign(account, true),
      assertion_expires: new Date(account.expiresAt).toISOString(),
    });
  }

  /** What a signed-in person is being asked to approve. `personId` comes from your own login. */
  async function lookupClaim(code: string, personId: string) {
    const quota = [
      { key: `code:${hash(personId)}`, max: 10, windowSeconds: 3600 },
      { key: "code:global", max: 500, windowSeconds: 3600 },
    ];
    if (!claim || !(await store.consume(quota, now()))) return null;
    const account = await byCode(code.trim());
    if (!account || account.ownerId || account.deniedAt) return null;
    return { accountId: account.id, createdAt: account.createdAt, scopes: claim.scopes };
  }

  /** Approve or decline. Only call this for a signed-in person, on a request your app protects from CSRF. */
  async function decideClaim(code: string, personId: string, approve: boolean): Promise<boolean> {
    const pending = await lookupClaim(code, personId);
    if (!pending) return false;
    const once = { key: `claim-decide:${pending.accountId}`, max: 1, windowSeconds: claimedTtl };
    if (!(await store.consume([once], now()))) return false;
    const { accountId } = pending;
    if (!approve) {
      await store.updateAccount(accountId, { deniedAt: now(), codeHash: null });
      config.onEvent?.({ type: "claim.denied", accountId });
      return true;
    }
    await store.updateAccount(accountId, {
      ownerId: personId,
      codeHash: null,
      expiresAt: now() + claimedTtl * 1000,
    });
    await store.deleteAccountTokens(accountId);
    config.onEvent?.({ type: "account.claimed", accountId });
    return true;
  }

  /** The agents a person has approved and that still work. */
  async function listAgents(personId: string) {
    const accounts = await store.findAccounts({ ownerId: personId });
    return accounts
      .filter((a) => a.revokedAt === null && a.expiresAt > now())
      .map((a) => ({ accountId: a.id, createdAt: a.createdAt, expiresAt: a.expiresAt }));
  }

  async function revokeOwnedAgent(personId: string, accountId: string): Promise<boolean> {
    if ((await store.getAccount(accountId))?.ownerId !== personId) return false;
    await revokeAccount(accountId);
    return true;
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
      const assertion = await verifyAssertion(value);
      if (assertion) await revokeAccount(assertion.id);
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
      ...(claim && { [paths.claim]: requestClaim }),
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
    const agent = { accountId: account.id, scopes: record.scopes, ownerId: account.ownerId };
    return { ok: true, agent };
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
    lookupClaim,
    decideClaim,
    listAgents,
    revokeOwnedAgent,
    cleanup: () => store.cleanup(now()),
  };
}
