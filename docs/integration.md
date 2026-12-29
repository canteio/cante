# Integrate Cante into an existing app

Cante's core is a TypeScript library, not a cloud account. You keep your user login, app routes,
database and business logic. A compatible agent receives a separate restricted principal. The
public demo uses a guest sandbox; your application decides which capabilities and scopes to expose.

## Try the source locally

The workspace packages are currently private and unreleased. Clone the repository, run
`pnpm install --frozen-lockfile`, then `pnpm build` and `pnpm demo` from the root. Use workspace
dependencies when experimenting from a local app rather than installing a nonexistent npm package.

The actual exports today are `createCante`, `memoryStore`, `canteRoutes`, `withAgent` and the
optional `postgresStore`. The [example app](../examples/nextjs-demo) contains their working
integration with Next.js route handlers.

1. Create one server-side Cante instance with a canonical origin, a strong signing secret, store
   and explicit guest scopes. For local testing only, the built-in memory store is sufficient.
2. Expose the protocol's discovery, registration, token and revoke routes with `canteRoutes`.
   The exact paths are listed in [protocol.md](protocol.md); see the example's `app/` directory.
3. Wrap **only** the safe routes you want guest agents to call with `withAgent`. Always enforce
   ownership of the specific data or resources; spend global as well as per-account quotas for
   costly calls. Do not expose administrator or existing user data by default.
4. Keep the same database and user authentication your app already uses. For production, provide
   a durable Store that supports atomic limits across processes. PostgreSQL is one adapter, not a
   requirement; a different database requires implementing and testing the Store interface.
5. If more access needs user authorization, connect your genuine signed-in user and CSRF-protected
   approval flow. Never implement the localhost demo login in production.

The agent-side test harness can use the service's HTTPS URL alone. Follow the advertised
`auth.md` and OAuth discovery, store credentials securely, and verify actual capability success in
an independent runtime. The protocol is experimental and not certified conformant.

## Release checklist (not published)

- MIT license selected for the core; preserve the notices in distributed packages.
- Complete unit, end-to-end, database and security/conformance checks.
- Verify a fresh external agent against a configured sandbox and at least one independent app.
- Build and inspect package artifacts; remove private flags only on packages intended for release,
  choose a real version, verify license metadata, package names, scope ownership and dependencies.
- Publish only with the maintainer's release approval. No mandatory Cante-hosted service or
  telemetry is required to use the SDK.
