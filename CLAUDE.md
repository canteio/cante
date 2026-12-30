# Cante — agent instructions

`AGENTS.md` is a symlink to this file; edit this file rather than replacing that link.

Cante is an open-source toolkit that lets AI agents register with and use an existing app under a
restricted account. [README](README.md) holds the product spec; [docs/protocol.md](docs/protocol.md)
holds what is actually implemented, the threat model and what is verified.

The earlier U.S. trade-compliance product was removed in the pivot. It remains in git history;
do not restore or extend it.

## Code map

| Area | Location |
|---|---|
| Registration, tokens, approval, scopes, quotas, store interface | `packages/core/` |
| Agent-side discovery client | `packages/core/src/client.ts` |
| Client metadata fetching (SSRF-safe), client assertions, Poppy session checks | `packages/core/src/clients.ts` |
| Next.js Route Handler adapter | `packages/nextjs/` |
| Postgres store (Supabase or any Postgres) and SQL migration | `packages/supabase/` |
| Demo app: login page at `/login`, MCP at `/mcp`, OAuth consent at `/consent`, OpenAPI | `examples/nextjs-demo/` |
| End-to-end test | `tests/e2e/` |

## Commands

`pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, `pnpm test:sql`, `pnpm demo`.

## Rules

- Use existing standards and libraries. Do not invent endpoints and call them compliant; keep the
  experimental label until checked against the specification.
- A guest agent is not a verified identity. Never treat IP, user agent or model name as proof.
- Never log or store bearer tokens or assertions in plain text.
- Every agent operation checks scope, ownership and quota server-side. Costly ones have a global cap.
- Fail closed when the store fails.
- Approval needs a signed-in person and CSRF protection. Opening a link never approves: the person
  sees the code, checks it matches, and taps Approve on a POST form. Keep the demo login restricted
  to localhost.
- Core must stay free of PeakMV-specific code and of any dependency on a Cante-hosted service.
- Report tested agent hosts exactly. Compatibility is measured, not assumed.
- The founder selected MIT for the open-source core. Preserve its license and third-party notices; future commercial modules, if approved, must be separately identified.
- Do not publish packages or deploy without approval.
