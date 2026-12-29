# Protocol and threat model

Cante speaks three things from one install. All three are **experimental**.

1. **auth.md** (anonymous flow): an agent makes its own restricted account. Below.
2. **MCP authorization** (2026-07-28): an MCP client signs in for a person with OAuth, identified by a
   Client ID Metadata Document, or by legacy registration. See [MCP clients](#mcp-clients-oauth).
3. **Poppy 1.0**: discovery, plus a check for `Poppy-Session` headers. See [Poppy](#poppy).

## Chosen protocol

The anonymous registration flow of [auth.md](https://github.com/workos/auth.md) on OAuth metadata
(RFC 8414, RFC 9728), JWT-bearer exchange (RFC 7523) and revocation (RFC 7009).

**Experimental.** Checked by hand against auth.md v0.6.0 (README.md, AUTH.md and
agent-services/README.md in workos/auth.md, read Dec 29, 2026). Not run against an official test suite.

Matches the spec: registration fields including `claim_url`, assertion `typ: oauth-id-jag+jwt`, the
`/agent/identity/claim` response (`claim_attempt_id`, `status`, `expires_at`, `claim_attempt`), its
error codes `invalid_claim_token` and `claimed_or_in_flight`, and the claim grant's
`authorization_pending`, `slow_down`, `expired_token` and `access_denied`.

Differs from the spec, on purpose or not yet done:

- **No `email` binding on claim.** The spec has the agent send the person's email so only that
  signed-in user can approve. Cante lets any signed-in person who types the code approve it.
- **Plain approval link.** The spec puts a `claim_attempt_token` in `verification_uri` and routes it
  through login. Cante links to the bare approval page and the person types the code.
- **Refresh tokens.** The spec says the token endpoint never issues one and the agent re-exchanges its
  assertion. Cante issues single-use refresh tokens because Poppy and MCP clients expect them.
  Re-exchanging the assertion also works.
- **Fails closed.** The spec suggests rate limits fail open when the store is down. Cante refuses.
- The `claim` block is also returned under its old name next to `claim_attempt`.

| Path | Purpose |
|---|---|
| `/.well-known/oauth-protected-resource` | Resource metadata |
| `/.well-known/oauth-authorization-server` | Server metadata with the `agent_auth` block |
| `/auth.md` | Instructions an agent can read |
| `POST /agent/identity` | `{"type":"anonymous"}` returns `identity_assertion` and `claim_token` |
| `POST /agent/identity/claim` | `claim_token` returns `user_code` and `verification_uri` |
| `POST /oauth2/token` | Assertion (or single-use refresh token) to short-lived access token |
| `POST /oauth2/revoke` | A token ends that token; an assertion closes the account |
| `GET /oauth2/authorize` | MCP and OAuth clients (when `oauth` is set) |
| `POST /oauth2/register` | Legacy RFC 7591 registration (when `oauth` is set) |
| `/llms.txt` | Pointers to `auth.md` and the listed APIs |
| `/.well-known/poppy.json` | Poppy 1.0 discovery of MCP and OpenAPI (when `apis` is set) |
| `/mcp`, `/openapi.json` | Demo app only, not part of the packages |

## Approval (claim)

The agent shows the person a 6-digit code and a link. The person signs in to the app, types the code,
sees the requested scopes and approves or declines. The agent polls `/oauth2/token` with the
`urn:workos:agent-auth:grant-type:claim` grant. Approval links the account to that person, deletes its
old tokens, rejects the old assertion and issues a new one. Codes last 10 minutes, one person can own
an approval, and code entry is rate limited. The person can list and revoke their agents.

Your app supplies the signed-in person's ID and CSRF protection. The demo's login lets anyone in and
is restricted to localhost. Public demo deployments do not advertise or issue approval grants.

Not implemented: ID-JAG and `service_auth` registration, the events (SET) receiver, proof of
possession.

## MCP clients (OAuth)

Turned on with `oauth: { consentPath }`. Checked by hand against the MCP 2026-07-28 authorization,
client registration and security pages (read Dec 29, 2026).

- Authorization code with PKCE. Only `S256`. `code_challenge_methods_supported` is advertised.
- Clients identify with a [Client ID Metadata Document](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-client-id-metadata-document)
  (`client_id_metadata_document_supported: true`). Cante fetches the `client_id` URL, checks that the
  document's `client_id` matches it exactly, needs `client_name` and `redirect_uris`, and refuses a
  document that holds a `client_secret`.
- Redirect URIs must match exactly, and must be https or loopback. A loopback one may change its port
  (OAuth 2.1 section 8.4.2). Errors go back to the client only after its redirect is checked.
- `iss` is in every authorization response (RFC 9207), and advertised.
- `resource` (RFC 8707) must be the origin or one of the listed APIs. Tokens are issued for the origin.
- Clients authenticate with `none` (public) or `private_key_jwt` (ES256 or PS384, audience is the
  issuer only, single use). Keys come from `jwks_uri` on the `client_id` host, or inline `jwks`.
- Refresh tokens rotate and only work for the client they were issued to.
- Codes last 60 seconds and work once. Using one twice closes the account it made.
- Legacy dynamic registration (RFC 7591) for clients that don't have a metadata document, public
  clients only. Nothing is stored: the `client_id` is signed and carries its own redirect URIs. MCP
  deprecates this, so `dynamicRegistration: false` turns it off.

A person approves each client on your page at `consentPath`. Cante sends the browser there with a
signed, 10-minute `request`. The page calls `lookupAuthorization(request, userId)` and
`decideAuthorization(request, userId, approve)` from a CSRF-protected form, then redirects to the URL
it returns. Show `clientHost` as the name to trust: `clientName` is chosen by the client. When
`localRedirect` is true, warn that a program on the person's computer gets the answer. The code never
holds the person's ID.

Fetching documents an agent points at is a server-side request. The default fetcher only does https
on port 443, follows no redirects, refuses private, loopback, link-local and tunnelled (6to4, Teredo)
addresses (checked on every address it may connect to, so DNS rebinding doesn't get around it), stops
at 5 seconds in total and 64 KB, and caches for 5 minutes. Fetches that miss the cache have a global
cap (`limits.metadataFetchesPerHour`, 1000 by default). Fetch errors are not passed back to the
caller, so they can't be used to map networks. `/oauth2/authorize` is rate limited globally and per
`clientKey`.

Tested with the official MCP TypeScript SDK 1.32.3 client (`auth()`), both with a metadata document and
with registration, in unit tests. Against the running demo, the same SDK registers and reaches the
consent page. The approve click in a browser is not yet tested for this flow.

Not implemented: pre-registered clients, OpenID Connect discovery, trust policies by domain, the
device grant.

## Poppy

Poppy 1.0 (personalagentprotocol.org) is from Sierra and Meta. Checked by hand against the 1.0 spec,
sections 3 to 5 (read Dec 29, 2026).

- `poppy.json` lists the MCP and OpenAPI entries, with sign-in disabled.
- `cante.poppySession(request)` checks `Poppy-Version` (1.x) and the `Poppy-Session` header: the
  delegation is signed by a key from the agent's `jwks_uri` (found through its client metadata, same
  host), lasts at most 24 hours, and names the key that signed the session (`kid` is its RFC 7638
  thumbprint). Then `typ`, exact `aud`, `htm` and `htu`, `iat` within a minute, and `jti` once. With an
  access token, `ath` must match and the token must have been issued to the same `client_id`. Errors are
  400 with `invalid_session` or `version_unsupported`.
- Tested with sessions signed by the community SDK `@descope/poppy-agent` 2.0.0, and with hand-made
  bad ones. That is not a conformance result.

The demo's MCP route doesn't call `poppySession`, because it uses no session claims; Poppy allows that.
Call it before you use `sub` or `sid` to tell users apart.

**Not implemented:** Poppy sign-in (it isn't advertised in `poppy.json` yet), `session_ended`,
conversations, browser join and DPoP.

## Credentials

- Identity assertion: HS256 JWT signed by the service, valid for the account lifetime (24 h by
  default). It is a bearer secret. Losing it loses the account.
- Access token: random, 15 min by default, bound to one origin, stored only as a SHA-256 hash.

## What is defended

| Threat | Control |
|---|---|
| Unlimited free identities | Global and per-client registration limits; global budgets on costly operations |
| Concurrent quota bypass | Atomic all-or-nothing `consume` (memory, or a Postgres function) |
| Cross-tenant access | The app keys its data on `accountId` and checks ownership on every read |
| Scope escalation | Scope checked server-side on every call |
| Malicious discovery documents | The client refuses other origins and redirects |
| Server-side request forgery through `client_id` or `jwks_uri` | https only, no redirects, public addresses only, size and time limits |
| A stolen authorization code | PKCE S256, 60-second single-use codes, exact redirect match |
| Using Cante to flood other servers | Global cap on metadata fetches, 5-minute cache |
| Long-lived Poppy delegations | At most 24 hours, and `iat` can't be in the future |
| Clickjacking the approval pages | The demo sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`; your pages must too |
| Large payloads | 8 KiB limit on OAuth routes |
| Database failure | The Supabase store throws, so requests fail closed |

## What is not defended

- An anonymous account proves nothing about who or what is calling.
- A stolen assertion or token works until it expires or is revoked.
- An attacker can use up the global registration or budget quota and lock out others for that window.
- Requests without a valid token are not rate limited; do that at your proxy.
- Changing `secret` invalidates every assertion. There is no key rotation.
- `cleanup()` runs only when the application calls it.
- Someone can ask a victim to type a code for an agent they did not start. The page warns about it;
  it cannot prevent it.
- The same goes for OAuth: anyone can publish a metadata document and send a person an authorize link.
  The consent page shows the client's real host and warns about loopback redirects; it cannot prevent
  a person from approving.
- A loopback redirect can be answered by any program on the person's computer.
- A client registered at `/oauth2/register` can't be revoked on its own: its `client_id` is signed,
  not stored. Turn registration off or change `secret` to end them all.
- Reusing a refresh token fails, but doesn't end the other tokens of that account.
- An approved OAuth request makes an account at once, even if the client never redeems its code.
  It shows in `listAgents` and expires with the account.
- The demo's anyone-can-log-in page turns on when the app's origin is localhost and it isn't on
  Vercel. Set `APP_ORIGIN` on any other host.
- `postgresStore` assumes a server-side connection that owns the tables or is `service_role`.
- Demo previews use local memory or an optional app-owned Postgres table; the hosted demo requires shared storage for the demonstration. Guest fixture previews expire after 24 hours.

## Verification so far

- Unit tests, and end-to-end tests against the Next.js demo with the bundled client, the official MCP
  client and the Poppy SDK above. The MCP SDK's OAuth client in unit tests, and up to consent against
  the demo.
- The migrations and `postgresStore`, including approval, OAuth and restart, on local Postgres 16. Not yet
  run against a Supabase project.
- The approval page in Chromium.
- Not done: a real AI agent runtime, security review, PeakMV integration.
