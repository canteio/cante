# Protocol and threat model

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

## Poppy (discovery only)

Poppy is from Sierra and Meta. We publish `poppy.json` with sign-in disabled. **Not implemented:**
verifying `Poppy-Session` headers, user sign-in, DPoP, conversations and browser join. The shape was
read from the community SDK `@descope/poppy-agent` 2.0.0, which the end-to-end test uses to discover
the demo and list its MCP tools signed out. That is not a conformance result.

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
- `postgresStore` assumes a server-side connection that owns the tables or is `service_role`.
- Demo previews use local memory or an optional app-owned Postgres table; the hosted demo requires shared storage for the demonstration. Guest fixture previews expire after 24 hours.

## Verification so far

- Unit tests, and end-to-end tests against the Next.js demo with the bundled client, the official MCP
  client and the Poppy SDK above.
- The migration and `postgresStore`, including approval and restart, on local Postgres 16. Not yet
  run against a Supabase project.
- The approval page in Chromium.
- Not done: a real AI agent runtime, security review, PeakMV integration.
