# Changelog

All three packages share one version number.

## Unreleased

- `@canteio/core/install-links`: build "Add to Claude", "Add to Cursor" and "Add to VS Code" links
  and one-line CLI commands (Claude Code, Codex, Gemini CLI, VS Code) for your MCP endpoint.

## 0.3.1 (Jan 2, 2027)

Only `@canteio/core` changes.

- Fix: a refresh that hit the token quota spent the refresh token first, so the agent's retry
  looked like reuse and ended its sign-in. Scope and quota are now checked before the refresh
  token is used, and a refused refresh leaves it working.
- Every `429` now sends `Retry-After` (3600 seconds for hourly quotas).

## 0.3.0 (Dec 30, 2026)

Only `@canteio/core` changes. `@canteio/nextjs` and `@canteio/supabase` get the new version so the
three stay in step.

- `previousSecrets` lets you change `CANTE_SECRET` without signing every agent out.
- `npx @canteio/core check <url> [path]` signs up as a fresh agent, calls a protected route, signs
  out, and prints what passed. It never prints tokens.
- Agent client: `session.signOut()`. `session.fetch` now returns the 401 when the account is gone
  instead of throwing.
- Token and other JSON responses send `Pragma: no-cache` next to `Cache-Control: no-store`
  (RFC 6749 section 5.1).
- Core's tests now also run on Bun, Deno and Cloudflare Workers. See "Runtimes" in
  [protocol.md](docs/protocol.md) for what works on Workers.

## 0.2.0 (Dec 30, 2026)

- One-tap approval: the person checks the code on the page and taps Approve, nothing to type.
- Poppy sign-in, and device sign-in for MCP clients.
- Security fixes from a review of 0.1.0.

## 0.1.0 (Dec 29, 2026)

- First release on npm: auth.md anonymous sign-up, MCP OAuth sign-in, Poppy session checks, a
  Next.js adapter and a Postgres store.
