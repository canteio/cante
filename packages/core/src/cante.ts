import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify, type JWTVerifyOptions } from "jose";
import {
  PoppyError,
  cachedFetch,
  isAllowedRedirect,
  isClientIdUrl,
  redirectMatches,
  resolveClientMetadata,
  safeFetchJson,
  verifyClientAssertion,
  verifyPoppySession,
  type ClientInfo,
  type FetchJson,
  type PoppySession,
} from "./clients.js";
import type { Account, Limit, Store } from "./store.js";

export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const ASSERTION_TYP = "oauth-id-jag+jwt";
const MAX_BODY_BYTES = 8 * 1024;
export const CLAIM_GRANT = "urn:workos:agent-auth:grant-type:claim";
const CODE_TTL_SECONDS = 10 * 60;
const POLL_SECONDS = 5;
const CLIENT_ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const DCR_PREFIX = "cante_dcr_";
const CLIENT_TYP = "cante-client+jwt";
const REQUEST_TYP = "cante-authz+jwt";
const CODE_TYP = "cante-code+jwt";
const AUTH_CODE_SECONDS = 60;
export const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const DEVICE_SECONDS = 10 * 60;
// RFC 8628 section 6.1: no vowels, so codes don't spell words.
const USER_CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";

export interface CanteConfig {
  /** Public origin of your app, e.g. "https://app.example.com". http is allowed for localhost only. */
  origin: string;
  /** At least 32 bytes of random secret used to sign identity assertions. */
  secret: string;
  /**
   * Old secrets still accepted when checking, never used to sign. To rotate, set a new `secret`
   * and move the old one here until everything it signed has expired (24 hours by default).
   */
  previousSecrets?: string[];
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
  /**
   * Experimental. OAuth authorization code with PKCE, for MCP clients and other OAuth clients that
   * identify with a Client ID Metadata Document (or, for older clients, RFC 7591 registration).
   * A signed-in person approves each client on your page at `consentPath`, which calls
   * `lookupAuthorization` and `decideAuthorization`. Clients may ask for `scopes` and `claim.scopes`.
   */
  oauth?: {
    consentPath: string;
    /**
     * Device sign-in (RFC 8628) for agents with no browser. The agent shows the person a code, and
     * the person types it on your page at `devicePath`, which calls `lookupDevice` and `decideDevice`.
     */
    devicePath?: string;
    /** RFC 7591 registration for clients without a metadata document. MCP deprecates it. Default true. */
    dynamicRegistration?: boolean;
    accountTtlSeconds?: number;
  };
  /** Fetches client metadata and keys. The default refuses redirects and private addresses. */
  fetchJson?: FetchJson;
  /**
   * Poppy 1.0 scope hints for poppy.json: whether a scope's actions change anything, and whether
   * they show or change personal data. Each entry needs both fields.
   */
  scopeHints?: Record<string, { changes: "none" | "reversible" | "irreversible"; personal_data: boolean }>;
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
    /** Client metadata and key documents fetched (cache misses), across all callers. */
    metadataFetchesPerHour?: number;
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
    | "client.approved"
    | "client.revoked"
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

export type PoppyResult = { ok: true; session: PoppySession } | { ok: false; response: Response };
export type { PoppySession };

export type Cante = ReturnType<typeof createCante>;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  // RFC 6749 5.1 asks for both on token responses. Nothing Cante returns should be cached.
  return Response.json(body, { status, headers: { "cache-control": "no-store", pragma: "no-cache", ...headers } });
}

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

/** A spent quota. Retry-After is the longest window that could be holding it, so waiting that long always works. */
const rateLimited = (description: string, seconds: number) =>
  json({ error: "rate_limited", error_description: description }, 429, { "retry-after": String(seconds) });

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
  if ([config.secret, ...(config.previousSecrets ?? [])].some((s) => Buffer.byteLength(s) < 32)) {
    throw new Error("cante: secret must be at least 32 bytes");
  }
  const key = new TextEncoder().encode(config.secret);
  const oldKeys = (config.previousSecrets ?? []).map((s) => new TextEncoder().encode(s));
  async function verifyJwt(token: string, options: JWTVerifyOptions) {
    try {
      return await jwtVerify(token, key, options);
    } catch (error) {
      // Only a bad signature is worth trying again with an old secret.
      if ((error as { code?: string }).code !== "ERR_JWS_SIGNATURE_VERIFICATION_FAILED") throw error;
      for (const old of oldKeys) {
        const result = await jwtVerify(token, old, options).catch(() => null);
        if (result) return result;
      }
      throw error;
    }
  }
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
    metadataFetchesPerHour: 1000,
    ...config.limits,
  };
  const { oauth } = config;
  const oauthTtl = oauth?.accountTtlSeconds ?? claimedTtl;
  const dynamicRegistration = Boolean(oauth) && oauth?.dynamicRegistration !== false;
  const oauthScopes: Record<string, string> = { ...config.scopes, ...claim?.scopes };
  const device = oauth?.devicePath ? oauth.devicePath : null;
  const hints = config.scopeHints;
  for (const [scope, hint] of Object.entries(hints ?? {})) {
    if (!Object.hasOwn(oauthScopes, scope)) throw new Error(`cante: scopeHints names unknown scope ${scope}`);
    if (!["none", "reversible", "irreversible"].includes(hint.changes) || typeof hint.personal_data !== "boolean") {
      throw new Error(`cante: scopeHints.${scope} needs changes and personal_data`);
    }
  }
  // Anyone can name a new client_id URL, so outgoing fetches get a global cap of their own.
  const fetchJson = cachedFetch(async (target) => {
    const quota = { key: "fetch:global", max: limits.metadataFetchesPerHour, windowSeconds: 3600 };
    if (!(await store.consume([quota], now()))) throw new Error("too many metadata fetches");
    return (config.fetchJson ?? safeFetchJson)(target);
  }, now);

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
    authorize: "/oauth2/authorize",
    register: "/oauth2/register",
    device: "/oauth2/device_authorization",
  } as const;
  const url = (path: string) => origin + path;
  const challenge = (extra = "") =>
    `Bearer resource_metadata="${url(paths.resourceMetadata)}"${extra}`;

  const refreshAudience = url(paths.token);
  // Markers for refresh tokens already used, and the scopes a device request asked for. Stored with
  // the tokens under audiences of their own, so neither can ever be used as a token.
  const usedAudience = `${refreshAudience}#used`;
  const deviceAudience = url(paths.device);
  const usedMarker = (tokenHash: string) => hash(`used ${tokenHash}`);
  const deviceScopes = (accountId: string) => hash(`device ${accountId}`);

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
    grant_types_supported: [
      JWT_BEARER_GRANT,
      "refresh_token",
      ...(claim ? [CLAIM_GRANT] : []),
      ...(oauth ? ["authorization_code"] : []),
      ...(device ? [DEVICE_GRANT] : []),
    ],
    protected_resources: [origin],
    token_endpoint_auth_methods_supported: oauth ? ["none", "private_key_jwt"] : ["none"],
    ...(oauth && {
      authorization_endpoint: url(paths.authorize),
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_signing_alg_values_supported: ["ES256", "PS384"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      ...(dynamicRegistration && { registration_endpoint: url(paths.register) }),
      ...(device && { device_authorization_endpoint: url(paths.device) }),
    }),
    agent_auth: {
      skill: url(paths.authMd),
      identity_endpoint: url(paths.identity),
      ...(claim && { claim_endpoint: url(paths.claim) }),
      identity_types_supported: ["anonymous"],
    },
  });

  const apis = config.apis ?? [];
  /** RFC 8707: this origin, or one of its listed APIs. Tokens are always issued for the origin. */
  const knownResource = (value: string) =>
    value.replace(/\/$/, "") === origin || apis.some((a) => url(a.path) === value);

  const claimDocs = () =>
    !claim
      ? "This service has no claim flow, so an agent account cannot be linked to a person or upgraded.\n"
      : `
## 4. Ask your user for approval (only when you need it)

Extra scopes, after a person approves:

${claimScopes.map((s) => `- \`${s}\`: ${claim.scopes[s]}`).join("\n")}

1. \`POST ${url(paths.claim)}\` with JSON \`{"claim_token":"..."}\` (from registration).
2. Show your user the link \`claim_attempt.verification_uri_complete\` and the code
   \`claim_attempt.user_code\`. They open the link, sign in, check the code matches, and tap Approve.
   Never approve it yourself and never ask for their password.
3. Every \`interval\` seconds, \`POST ${url(paths.token)}\` with form fields
   \`grant_type=${CLAIM_GRANT}\` and \`claim_token\`.
4. On success, replace your old \`identity_assertion\` with the new one. Old credentials stop working.
`;

  const llmsTxt = () => `# ${config.serviceName}

> AI agents can make their own limited account here and log in, with no sign-up form, password or API key. Read auth.md first.

## Sign in

- [Agent registration and authentication](${url(paths.authMd)}): how to register and get a token
${oauth ? `- [OAuth sign-in for MCP clients and personal agents](${url(paths.serverMetadata)}): authorization code with PKCE${device ? " or device sign-in" : ""}, a person approves. Client ID Metadata Documents supported.\n` : ""}${apis.length ? `- [Poppy discovery](${url(paths.poppy)}): tools for personal agents\n\n## APIs\n\n${apis.map((a) => `- [${a.type === "mcp" ? "MCP server" : "OpenAPI"}](${url(a.path)}): ${a.description}`).join("\n")}\n` : ""}`;

  // Poppy 1.0 discovery. Sign-in is not offered over Poppy yet; poppySession() verifies sessions.
  const poppy = () => ({
    protocol_version: "1.0",
    organization: { domain: new URL(origin).host, name: config.serviceName },
    // Sign-in is Poppy's Direct Sign-In (authorization code) and, with devicePath, Device Sign-In.
    auth: oauth ? { scopes: oauthScopes, ...(hints && { scope_hints: hints }) } : { disabled: true },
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

\`429\` means a quota is spent: wait the \`Retry-After\` seconds, do not register a new account to get around it.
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
      return rateLimited("registration quota reached", 3600);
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
      clientId: null,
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
    const usable = account && account.revokedAt === null && account.expiresAt > now() && !account.pendingUntil;
    return usable ? account : null;
  }

  async function verifyAssertion(assertion: string): Promise<{ id: string; claimed: boolean } | null> {
    try {
      const { payload } = await verifyJwt(assertion, {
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
    const resource = params.get("resource");
    if (resource !== null && !knownResource(resource)) {
      return oauthError("invalid_target", "unknown resource");
    }
    if (grant === "authorization_code" && oauth) return codeGrant(params);
    if (grant === DEVICE_GRANT && device) return deviceGrant(params);
    if (grant !== JWT_BEARER_GRANT && grant !== "refresh_token") {
      return oauthError("unsupported_grant_type", `use ${JWT_BEARER_GRANT} or refresh_token`);
    }

    let subject: string | null = null;
    let allowed: string[] | null = null;
    let claimed: boolean | null = null;
    let quotaSpent = false;
    if (grant === JWT_BEARER_GRANT) {
      const assertion = await verifyAssertion(params.get("assertion") ?? "");
      subject = assertion?.id ?? null;
      claimed = assertion?.claimed ?? null;
    } else {
      const presented = hash(params.get("refresh_token") ?? "");
      const record = await store.getToken(presented);
      // A used refresh token coming back means it leaked, so everything issued after it goes too.
      const used = record ? null : await store.getToken(usedMarker(presented));
      if (used?.audience === usedAudience) {
        await endTokens(used.accountId);
        return oauthError("invalid_grant", "refresh token was already used, so this sign-in has ended");
      }
      if (record && record.audience === refreshAudience && record.expiresAt > now()) {
        // A refresh token from the authorization code flow only works for the client it was issued to.
        const clientId = (await store.getAccount(record.accountId))?.clientId;
        if (clientId) {
          const client = await authenticateClient(params, clientId);
          if (!client.ok) return client.response;
        }
        // Check everything that can still fail before the refresh token is spent, so a bad scope
        // or a spent quota leaves it usable instead of signing the agent out on its retry.
        const holder = await activeAccount(record.accountId);
        if (!holder) return oauthError("invalid_grant", "grant is invalid, expired or revoked");
        const asked = params.get("scope")?.split(" ").filter(Boolean);
        if (asked?.some((s) => !record.scopes.includes(s))) {
          return oauthError("invalid_scope", "scope is not available to this account");
        }
        if (!(await store.consume([tokenQuota(holder)], now()))) {
          return rateLimited("token quota reached", 3600);
        }
        quotaSpent = true;
        // The store's atomic counter makes each refresh token single use, even under a race.
        const once = { key: `refresh:${record.hash}`, max: 1, windowSeconds: accountTtl };
        if (!(await store.consume([once], now()))) {
          await endTokens(record.accountId);
          return oauthError("invalid_grant", "refresh token was already used, so this sign-in has ended");
        }
        await store.deleteToken(record.hash);
        await store.saveToken({
          hash: usedMarker(record.hash),
          accountId: record.accountId,
          scopes: [],
          audience: usedAudience,
          expiresAt: record.expiresAt,
        });
        subject = record.accountId;
        allowed = record.scopes;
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

    if (!quotaSpent && !(await store.consume([tokenQuota(account)], now()))) {
      return rateLimited("token quota reached", 3600);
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
      return rateLimited("too many codes requested", 3600);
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
      verification_uri: url(claim!.verificationPath),
      // One tap: the link opens the Approve screen with the code shown. Opening it approves nothing;
      // the person checks the code matches what their agent shows, then taps Approve.
      verification_uri_complete: `${url(claim!.verificationPath)}?code=${code}`,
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
      .filter((a) => a.revokedAt === null && a.expiresAt > now() && !a.pendingUntil)
      .map((a) => ({
        accountId: a.id,
        createdAt: a.createdAt,
        expiresAt: a.expiresAt,
        clientId: a.clientId ?? null,
      }));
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

  /**
   * End every token of an account. An account made by an OAuth client has nothing else to sign in
   * with, so it is closed too: the person approves the client again to get it back.
   */
  async function endTokens(accountId: string): Promise<void> {
    await store.deleteAccountTokens(accountId);
    config.onEvent?.({ type: "token.revoked", accountId });
    if ((await store.getAccount(accountId))?.clientId) await revokeAccount(accountId);
  }

  /**
   * Block one OAuth client, registered or metadata document, and close every account it holds.
   * It can't sign in again on this server. Returns how many accounts were closed.
   */
  async function revokeClient(clientId: string): Promise<number> {
    await store.revokeClient(hash(clientId), now());
    const accounts = await store.findAccounts({ clientId });
    for (const account of accounts) {
      await store.deleteAccountTokens(account.id);
      if (account.revokedAt === null) await revokeAccount(account.id);
      config.onEvent?.({ type: "client.revoked", accountId: account.id });
    }
    return accounts.length;
  }

  // RFC 7009: answer 200 whether or not the token was known.
  async function revoke(request: Request): Promise<Response> {
    const params = await form(request);
    const value = params?.get("token");
    if (!value) return oauthError("invalid_request", "token is required");
    const record = await store.getToken(hash(value));
    if (record?.audience === origin || record?.audience === refreshAudience) {
      // RFC 7009: a client's token is revoked only by that client.
      const clientId = (await store.getAccount(record.accountId))?.clientId;
      if (clientId) {
        const client = await authenticateClient(params!, clientId);
        if (!client.ok) return client.response;
      }
      if (record.audience === refreshAudience) {
        // Signing out: the refresh token takes the access tokens issued with it along.
        await endTokens(record.accountId);
      } else {
        await store.deleteToken(record.hash);
        config.onEvent?.({ type: "token.revoked", accountId: record.accountId });
      }
    } else if (!record) {
      const assertion = await verifyAssertion(value);
      if (assertion) await revokeAccount(assertion.id);
    }
    return json({});
  }

  // OAuth authorization code flow (experimental). Clients identify with a Client ID Metadata
  // Document URL, or with a client_id from /oauth2/register. Nothing about a client is stored:
  // a registered client_id, the pending request and the code are all signed by this server.

  const redirectTo = (target: string, params: Record<string, string | null | undefined>) => {
    const location = new URL(target);
    for (const [name, value] of Object.entries(params)) {
      if (value != null) location.searchParams.set(name, value);
    }
    return location.href;
  };
  const redirect = (location: string) =>
    new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });

  async function resolveClient(clientId: string): Promise<ClientInfo> {
    if (await store.isClientRevoked(hash(clientId))) throw new Error("this client was revoked");
    if (!clientId.startsWith(DCR_PREFIX)) return resolveClientMetadata(clientId, fetchJson);
    if (!dynamicRegistration) throw new Error("registration is off on this server");
    const { payload } = await verifyJwt(clientId.slice(DCR_PREFIX.length), {
      algorithms: ["HS256"],
      typ: CLIENT_TYP,
      issuer: origin,
    });
    return {
      clientId,
      clientName: String(payload.client_name),
      redirectUris: payload.redirect_uris as string[],
      authMethod: "none",
    };
  }

  type ClientAuth = { ok: true; client: ClientInfo } | { ok: false; response: Response };

  /** Public clients send their client_id; private_key_jwt clients also send a signed assertion. */
  async function authenticateClient(params: URLSearchParams, expected: string): Promise<ClientAuth> {
    const deny = (why: string): ClientAuth => ({ ok: false, response: oauthError("invalid_client", why, 401) });
    const assertion = params.get("client_assertion");
    if (params.get("client_id") === null && assertion === null) return deny("client_id is required");
    const id = params.get("client_id") ?? expected;
    if (id !== expected) return deny("client_id does not match");
    let client: ClientInfo;
    try {
      client = await resolveClient(id);
    } catch (error) {
      return deny(`client_id: ${(error as Error).message}`);
    }
    if (client.authMethod === "none") {
      return assertion === null ? { ok: true, client } : deny("this client is public and sends no assertion");
    }
    if (params.get("client_assertion_type") !== CLIENT_ASSERTION_TYPE || !assertion) {
      return deny("this client must authenticate with private_key_jwt");
    }
    try {
      const jti = await verifyClientAssertion(assertion, client, origin, fetchJson, now());
      const once = { key: `client-jti:${hash(`${id} ${jti}`)}`, max: 1, windowSeconds: 600 };
      if (!(await store.consume([once], now()))) return deny("client assertion already used");
    } catch (error) {
      return deny(`client assertion: ${(error as Error).message}`);
    }
    return { ok: true, client };
  }

  async function authorizeEndpoint(request: Request): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const quota: Limit[] = [{ key: "authorize:global", max: 1000, windowSeconds: 3600 }];
    const caller = config.clientKey?.(request);
    if (caller) quota.push({ key: `authorize:client:${hash(caller)}`, max: 30, windowSeconds: 3600 });
    if (!(await store.consume(quota, now()))) {
      return rateLimited("too many authorization requests", 3600);
    }

    // Until the redirect URI is known to be the client's, errors stay on this server.
    let client: ClientInfo;
    try {
      client = await resolveClient(query.get("client_id") ?? "");
    } catch (error) {
      return oauthError("invalid_client", `client_id: ${(error as Error).message}`);
    }
    const given = query.get("redirect_uri");
    const redirectUri = given ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
    if (!redirectMatches(client.redirectUris, redirectUri)) {
      return oauthError("invalid_request", "redirect_uri is not registered for this client");
    }
    const state = query.get("state");
    if (state && state.length > 1024) return oauthError("invalid_request", "state is too long");

    const back = (error: string, description: string) =>
      redirect(redirectTo(redirectUri, { error, error_description: description, state, iss: origin }));
    if (query.get("response_type") !== "code") {
      return back("unsupported_response_type", 'use response_type "code"');
    }
    const challenge = query.get("code_challenge") ?? "";
    if (query.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return back("invalid_request", "PKCE with S256 is required");
    }
    const resource = query.get("resource");
    if (resource !== null && !knownResource(resource)) return back("invalid_target", "unknown resource");
    const requested = query.get("scope")?.split(" ").filter(Boolean) ?? [];
    if (requested.some((s) => !Object.hasOwn(oauthScopes, s))) {
      return back("invalid_scope", "unknown scope");
    }
    const scopes = requested.length ? [...new Set(requested)] : scopeNames;

    const ticket = await new SignJWT({
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uri: redirectUri,
      explicit: given !== null,
      code_challenge: challenge,
      scope: scopes.join(" "),
      state,
    })
      .setProtectedHeader({ alg: "HS256", typ: REQUEST_TYP })
      .setIssuer(origin)
      .setAudience(url(oauth!.consentPath))
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(now() / 1000))
      .setExpirationTime(Math.floor(now() / 1000) + CODE_TTL_SECONDS)
      .sign(key);
    return redirect(redirectTo(url(oauth!.consentPath), { request: ticket }));
  }

  type Ticket = {
    jti: string;
    client_id: string;
    client_name: string;
    redirect_uri: string;
    explicit: boolean;
    code_challenge: string;
    scope: string;
    state: string | null;
  };

  async function readTicket(ticket: string): Promise<Ticket | null> {
    if (!oauth) return null;
    try {
      const { payload } = await verifyJwt(ticket, {
        algorithms: ["HS256"],
        typ: REQUEST_TYP,
        issuer: origin,
        audience: url(oauth.consentPath),
        requiredClaims: ["jti", "exp"],
        currentDate: new Date(now()),
      });
      return payload as unknown as Ticket;
    } catch {
      return null;
    }
  }

  const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

  /**
   * What a signed-in person is asked to approve. `personId` comes from your own login.
   * `clientName` is chosen by the client itself; show `clientHost` as the name to trust.
   */
  async function lookupAuthorization(ticket: string, personId: string) {
    const quota = { key: `consent:${hash(personId)}`, max: 30, windowSeconds: 3600 };
    const pending = await readTicket(ticket);
    if (!pending || !(await store.consume([quota], now()))) return null;
    const target = new URL(pending.redirect_uri);
    return {
      clientId: pending.client_id,
      clientName: pending.client_name,
      /** Null for a client registered with /oauth2/register, which proves no domain. */
      clientHost: pending.client_id.startsWith(DCR_PREFIX) ? null : new URL(pending.client_id).host,
      redirectHost: target.host,
      /** The code goes to a program on the person's own computer, which any local app could pose as. */
      localRedirect: LOOPBACK.has(target.hostname),
      scopes: Object.fromEntries(pending.scope.split(" ").map((s) => [s, oauthScopes[s] ?? s])),
    };
  }

  /**
   * Approve or decline, then send the browser to the returned URL. Null means the request is
   * invalid, expired or already decided. Call it for a signed-in person, on a CSRF-protected request.
   */
  async function decideAuthorization(ticket: string, personId: string, approve: boolean): Promise<string | null> {
    const pending = await readTicket(ticket);
    if (!pending) return null;
    const quota = [
      { key: `consent-decide:${pending.jti}`, max: 1, windowSeconds: CODE_TTL_SECONDS },
      { key: `consent:${hash(personId)}`, max: 30, windowSeconds: 3600 },
    ];
    if (!(await store.consume(quota, now()))) return null;
    const back = (params: Record<string, string>) =>
      redirectTo(pending.redirect_uri, { ...params, state: pending.state, iss: origin });
    if (!approve) return back({ error: "access_denied", error_description: "the person declined" });

    // The account stays pending, unusable and unlisted, until the client redeems its code. If the
    // code is never redeemed, the account expires with it.
    const time = now();
    const pickUpBy = time + AUTH_CODE_SECONDS * 2 * 1000;
    const account: Account = {
      id: `agent_${randomUUID()}`,
      createdAt: time,
      expiresAt: pickUpBy,
      revokedAt: null,
      ownerId: personId,
      claimHash: null,
      codeHash: null,
      codeExpiresAt: null,
      deniedAt: null,
      clientId: pending.client_id,
      pendingUntil: pickUpBy,
    };
    await store.createAccount(account);
    // The code names only the new account, so the person's own id never reaches the client.
    const code = await new SignJWT({
      client_id: pending.client_id,
      redirect_uri: pending.redirect_uri,
      explicit: pending.explicit,
      code_challenge: pending.code_challenge,
      scope: pending.scope,
    })
      .setProtectedHeader({ alg: "HS256", typ: CODE_TYP })
      .setIssuer(origin)
      .setAudience(url(paths.token))
      .setSubject(account.id)
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(time / 1000))
      .setExpirationTime(Math.floor(time / 1000) + AUTH_CODE_SECONDS)
      .sign(key);
    config.onEvent?.({ type: "client.approved", accountId: account.id });
    return back({ code });
  }

  async function codeGrant(params: URLSearchParams): Promise<Response> {
    let code: { sub: string; jti: string } & Omit<Ticket, "jti" | "client_name" | "state">;
    try {
      const { payload } = await verifyJwt(params.get("code") ?? "", {
        algorithms: ["HS256"],
        typ: CODE_TYP,
        issuer: origin,
        audience: url(paths.token),
        requiredClaims: ["sub", "jti", "exp"],
        currentDate: new Date(now()),
      });
      code = payload as unknown as typeof code;
    } catch {
      return oauthError("invalid_grant", "code is invalid or expired");
    }
    const auth = await authenticateClient(params, code.client_id);
    if (!auth.ok) return auth.response;
    const redirectUri = params.get("redirect_uri");
    if ((code.explicit || redirectUri !== null) && redirectUri !== code.redirect_uri) {
      return oauthError("invalid_grant", "redirect_uri does not match");
    }
    const verifier = params.get("code_verifier") ?? "";
    const digest = createHash("sha256").update(verifier).digest("base64url");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || digest !== code.code_challenge) {
      return oauthError("invalid_grant", "code_verifier does not match");
    }
    // Single use. A second use means the code leaked, so the account it made is closed.
    const once = { key: `code-use:${code.jti}`, max: 1, windowSeconds: AUTH_CODE_SECONDS * 2 };
    if (!(await store.consume([once], now()))) {
      await revokeAccount(code.sub);
      return oauthError("invalid_grant", "code already used");
    }
    const account = await activate(code.sub, code.client_id);
    if (!account) return oauthError("invalid_grant", "grant is invalid, expired or revoked");
    if (!(await store.consume([tokenQuota(account)], now()))) {
      return rateLimited("token quota reached", 3600);
    }
    return json(await issue(account, code.scope.split(" ")));
  }

  /** Turn a pending account into a working one, now that its client has picked it up. */
  async function activate(accountId: string, clientId: string): Promise<Account | null> {
    const found = await store.getAccount(accountId);
    if (!found || found.revokedAt !== null || found.clientId !== clientId || !found.ownerId) return null;
    if (!found.pendingUntil || found.pendingUntil <= now()) return null;
    const patch = {
      pendingUntil: null,
      claimHash: null,
      codeHash: null,
      codeExpiresAt: null,
      expiresAt: now() + oauthTtl * 1000,
    };
    await store.updateAccount(found.id, patch);
    return { ...found, ...patch };
  }

  // Device sign-in (RFC 8628, experimental). The pending request is an account that can't be used
  // yet: its claimHash holds the device code and its codeHash the user code, both hashed.

  const normalizeUserCode = (code: string) => code.toUpperCase().replace(/[^A-Z]/g, "");

  async function deviceAuthorization(request: Request): Promise<Response> {
    const params = await form(request);
    if (!params) return oauthError("invalid_request", "body too large", 413);
    const quota: Limit[] = [{ key: "device:global", max: limits.registrationsPerHour, windowSeconds: 3600 }];
    const caller = config.clientKey?.(request);
    if (caller) {
      quota.push({ key: `device:client:${hash(caller)}`, max: limits.registrationsPerClientPerHour, windowSeconds: 3600 });
    }
    if (!(await store.consume(quota, now()))) {
      return rateLimited("too many device requests", 3600);
    }
    const clientId = params.get("client_id");
    if (!clientId) return oauthError("invalid_client", "client_id is required", 401);
    const auth = await authenticateClient(params, clientId);
    if (!auth.ok) return auth.response;
    const resource = params.get("resource");
    if (resource !== null && !knownResource(resource)) return oauthError("invalid_target", "unknown resource");
    const requested = params.get("scope")?.split(" ").filter(Boolean) ?? [];
    if (requested.some((s) => !Object.hasOwn(oauthScopes, s))) return oauthError("invalid_scope", "unknown scope");
    const scopes = requested.length ? [...new Set(requested)] : scopeNames;

    const time = now();
    const deviceCode = `cante_dc_${randomBytes(32).toString("base64url")}`;
    let userCode = "";
    do userCode = Array.from({ length: 8 }, () => USER_CODE_LETTERS[randomInt(USER_CODE_LETTERS.length)]).join("");
    while ((await byUserCode(userCode)) !== null);
    const until = time + DEVICE_SECONDS * 1000;
    const account: Account = {
      id: `agent_${randomUUID()}`,
      createdAt: time,
      expiresAt: until,
      revokedAt: null,
      ownerId: null,
      claimHash: hash(deviceCode),
      codeHash: hash(userCode),
      codeExpiresAt: until,
      deniedAt: null,
      clientId,
      pendingUntil: until,
    };
    await store.createAccount(account);
    await store.saveToken({ hash: deviceScopes(account.id), accountId: account.id, scopes, audience: deviceAudience, expiresAt: until });
    return json({
      device_code: deviceCode,
      user_code: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
      verification_uri: url(device!),
      // Opening the link approves nothing. The person checks the code matches, then taps Approve.
      verification_uri_complete: `${url(device!)}?code=${userCode.slice(0, 4)}-${userCode.slice(4)}`,
      expires_in: DEVICE_SECONDS,
      interval: POLL_SECONDS,
    });
  }

  /** The device request waiting on this user code, if it can still be decided. */
  async function byUserCode(code: string): Promise<Account | null> {
    const normalized = normalizeUserCode(code);
    if (normalized.length !== 8) return null;
    const found = await store.findAccounts({ codeHash: hash(normalized) });
    return (
      found.find(
        (a) => a.clientId && a.revokedAt === null && (a.pendingUntil ?? 0) > now() && (a.codeExpiresAt ?? 0) > now(),
      ) ?? null
    );
  }

  /**
   * What a signed-in person is asked to approve for device sign-in. `personId` comes from your login.
   * `clientName` is chosen by the client itself; show `clientHost` as the name to trust.
   */
  async function lookupDevice(userCode: string, personId: string) {
    const quota = [
      { key: `code:${hash(personId)}`, max: 10, windowSeconds: 3600 },
      { key: "code:global", max: 500, windowSeconds: 3600 },
    ];
    if (!device || !(await store.consume(quota, now()))) return null;
    const account = await byUserCode(userCode);
    if (!account || account.ownerId || account.deniedAt) return null;
    const asked = await store.getToken(deviceScopes(account.id));
    let client: ClientInfo;
    try {
      client = await resolveClient(account.clientId!);
    } catch {
      return null;
    }
    return {
      accountId: account.id,
      clientId: client.clientId,
      clientName: client.clientName,
      /** Null for a client registered with /oauth2/register, which proves no domain. */
      clientHost: client.clientId.startsWith(DCR_PREFIX) ? null : new URL(client.clientId).host,
      scopes: Object.fromEntries((asked?.scopes ?? []).map((s) => [s, oauthScopes[s] ?? s])),
    };
  }

  /** Approve or decline a device request. Call it for a signed-in person, on a CSRF-protected request. */
  async function decideDevice(userCode: string, personId: string, approve: boolean): Promise<boolean> {
    const pending = await lookupDevice(userCode, personId);
    if (!pending) return false;
    const once = { key: `device-decide:${pending.accountId}`, max: 1, windowSeconds: DEVICE_SECONDS };
    if (!(await store.consume([once], now()))) return false;
    if (!approve) {
      await store.updateAccount(pending.accountId, { deniedAt: now(), codeHash: null });
      config.onEvent?.({ type: "claim.denied", accountId: pending.accountId });
      return true;
    }
    await store.updateAccount(pending.accountId, { ownerId: personId, codeHash: null });
    config.onEvent?.({ type: "client.approved", accountId: pending.accountId });
    return true;
  }

  async function deviceGrant(params: URLSearchParams): Promise<Response> {
    const [found] = await store.findAccounts({ claimHash: hash(params.get("device_code") ?? "") });
    if (!found?.clientId || found.revokedAt !== null || !found.pendingUntil) {
      return oauthError("invalid_grant", "device code is invalid or was already used");
    }
    // Every poll carries the client's own authentication.
    const auth = await authenticateClient(params, found.clientId);
    if (!auth.ok) return auth.response;
    const poll = { key: `device-poll:${found.id}`, max: 1, windowSeconds: POLL_SECONDS };
    if (!(await store.consume([poll], now()))) return oauthError("slow_down", "poll less often");
    if (found.deniedAt) return oauthError("access_denied", "the person declined");
    if (found.pendingUntil <= now()) return oauthError("expired_token", "start device sign-in again");
    if (!found.ownerId) return oauthError("authorization_pending", "waiting for the person to approve");
    const once = { key: `device-use:${found.id}`, max: 1, windowSeconds: DEVICE_SECONDS * 2 };
    if (!(await store.consume([once], now()))) return oauthError("invalid_grant", "device code was already used");
    const asked = await store.getToken(deviceScopes(found.id));
    const account = asked ? await activate(found.id, found.clientId) : null;
    if (!account) return oauthError("invalid_grant", "grant is invalid, expired or revoked");
    await store.deleteToken(asked!.hash);
    if (!(await store.consume([tokenQuota(account)], now()))) {
      return rateLimited("token quota reached", 3600);
    }
    return json(await issue(account, asked!.scopes));
  }

  /** RFC 7591 for older MCP clients. Public clients only; the client_id carries its own metadata. */
  async function registerClient(request: Request): Promise<Response> {
    const body = await readBody(request);
    if (body === null) return oauthError("invalid_request", "body too large", 413);
    let meta: Record<string, unknown>;
    try {
      meta = JSON.parse(body);
      if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error();
    } catch {
      return oauthError("invalid_client_metadata", "body must be a JSON object");
    }
    const quota: Limit[] = [{ key: "dcr:global", max: limits.registrationsPerHour, windowSeconds: 3600 }];
    const caller = config.clientKey?.(request);
    if (caller) {
      quota.push({ key: `dcr:client:${hash(caller)}`, max: limits.registrationsPerClientPerHour, windowSeconds: 3600 });
    }
    if (!(await store.consume(quota, now()))) {
      return rateLimited("registration quota reached", 3600);
    }
    const redirects = meta.redirect_uris;
    if (
      !Array.isArray(redirects) ||
      !redirects.length ||
      redirects.length > 10 ||
      !redirects.every((r) => typeof r === "string" && r.length <= 512 && isAllowedRedirect(r))
    ) {
      return oauthError("invalid_redirect_uri", "redirect_uris must be https or loopback URLs");
    }
    if ((meta.token_endpoint_auth_method ?? "none") !== "none") {
      return oauthError(
        "invalid_client_metadata",
        "only public clients can register here; use a Client ID Metadata Document for private_key_jwt",
      );
    }
    const grants = meta.grant_types ?? ["authorization_code"];
    const responses = meta.response_types ?? ["code"];
    if (
      !Array.isArray(grants) ||
      !grants.every((g) => g === "authorization_code" || g === "refresh_token") ||
      !Array.isArray(responses) ||
      !responses.every((r) => r === "code")
    ) {
      return oauthError("invalid_client_metadata", "only authorization_code, refresh_token and code are supported");
    }
    const name =
      typeof meta.client_name === "string" && meta.client_name.trim()
        ? meta.client_name.trim().slice(0, 100)
        : "Unnamed client";
    const issuedAt = Math.floor(now() / 1000);
    // The jti makes each registration its own client, so one can be revoked alone.
    const signed = await new SignJWT({ client_name: name, redirect_uris: redirects })
      .setProtectedHeader({ alg: "HS256", typ: CLIENT_TYP })
      .setIssuer(origin)
      .setJti(randomUUID())
      .setIssuedAt(issuedAt)
      .sign(key);
    return json(
      {
        client_id: DCR_PREFIX + signed,
        client_id_issued_at: issuedAt,
        client_name: name,
        redirect_uris: redirects,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  }

  /**
   * Poppy 1.0 (experimental). Verifies the Poppy-Session header, its delegation and the agent's
   * published keys. Returns null when the request has no Poppy-Session header. Call it before you
   * rely on any session claim, such as `sub` to tell users apart.
   */
  async function poppySession(request: Request): Promise<PoppyResult | null> {
    const jwt = request.headers.get("poppy-session");
    if (jwt === null) return null;
    const fail = (error: string, description: string): PoppyResult => ({
      ok: false,
      response: json({ error, error_description: description }, 400),
    });
    if (!/^1(\.\d+)?$/.test(request.headers.get("poppy-version") ?? "")) {
      return fail("version_unsupported", "send Poppy-Version: 1.0");
    }
    let session: PoppySession;
    try {
      session = await verifyPoppySession(
        jwt,
        {
          audience: `https://${new URL(origin).host}`,
          htm: request.method,
          htu: origin + new URL(request.url).pathname,
        },
        fetchJson,
        now(),
      );
    } catch (error) {
      if (error instanceof PoppyError) return fail(error.code, error.message);
      throw error;
    }
    const replay = { key: `poppy-jti:${hash(`${session.clientId} ${session.jti}`)}`, max: 1, windowSeconds: 120 };
    if (!(await store.consume([replay], now()))) return fail("invalid_session", "jti was already used");

    const bearer = request.headers.get("authorization")?.match(/^Bearer +([^ ]+)$/i)?.[1];
    const { ath, ...claims } = session;
    if (bearer) {
      if (ath !== createHash("sha256").update(bearer).digest("base64url")) {
        return fail("invalid_session", "ath does not match the access token");
      }
      const record = await store.getToken(hash(bearer));
      const account = record ? await store.getAccount(record.accountId) : null;
      if (!account?.clientId || account.clientId !== session.clientId) {
        return fail("invalid_session", "the access token was not issued to this agent");
      }
    } else if (ath !== undefined) {
      return fail("invalid_session", "ath without an access token");
    }
    return { ok: true, session: claims };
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
      ...(dynamicRegistration && { [paths.register]: registerClient }),
      ...(device && { [paths.device]: deviceAuthorization }),
    };
    if (request.method === "GET" && oauth && pathname === paths.authorize) return authorizeEndpoint(request);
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
      return { ok: false, response: json({ error: "rate_limited" }, 429, { "retry-after": "60" }) };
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
    lookupAuthorization,
    decideAuthorization,
    lookupDevice,
    decideDevice,
    revokeClient,
    poppySession,
    listAgents,
    revokeOwnedAgent,
    cleanup: () => store.cleanup(now()),
  };
}
