# Protocol and threat model

## Chosen protocol

The anonymous registration flow of [auth.md](https://github.com/workos/auth.md) on OAuth metadata
(RFC 8414, RFC 9728), JWT-bearer exchange (RFC 7523) and revocation (RFC 7009).

**Experimental.** When this was written the specification could not be read directly. Endpoint and
field names follow search summaries and third-party client packages that track auth.md v0.6.0.
Do not claim conformance until it has been checked against the specification.

| Path | Purpose |
|---|---|
| `/.well-known/oauth-protected-resource` | Resource metadata |
| `/.well-known/oauth-authorization-server` | Server metadata with the `agent_auth` block |
| `/auth.md` | Instructions an agent can read |
| `POST /agent/identity` | `{"type":"anonymous"}` returns `identity_assertion` |
| `POST /oauth2/token` | Assertion to short-lived access token; repeat to reauthenticate |
| `POST /oauth2/revoke` | A token ends that token; an assertion closes the account |

Not implemented: the claim ceremony, ID-JAG and `service_auth` registration, events, proof of
possession, MCP, Poppy, and a browser sign-in button.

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

## Verification so far

- Unit tests, and an end-to-end test with the bundled client against the Next.js demo.
- The SQL migration on local Postgres 16. The Supabase JavaScript adapter is type-checked only; it
  has not run against a Supabase project.
- Not done: a real AI agent runtime, security review, PeakMV integration.
