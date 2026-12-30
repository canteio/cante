# Cante

Open-source auth for AI agents. Let AI agents sign up for your app and log in with their own
limited account, with no signup form, password or API key to copy. One tap from a person gives an
agent more. Free, MIT, and it runs inside your app next to the login you already have. There's no
Cante account or hosted service.

**[Watch it run in your browser](https://cante.io/playground)** · [cante.io](https://cante.io) ·
[Setup guide](docs/setup.md) · [Protocol and threat model](docs/protocol.md)

```sh
npm install @canteio/core
```

## How it works

1. An agent finds `/auth.md` on your app and signs itself up. Cante gives it an account of its own
   with only the scopes you hand every guest, like `notes:read`.
2. It swaps that for a short-lived key and calls your routes. Each route checks the key, the scope
   and a rate limit before your code runs.
3. Anything more, like seeing a person's data or spending money, needs a signed-in person to tap
   Approve on a page you own.

Cante speaks three existing standards rather than inventing one:

- **[auth.md](https://workos.com/auth-md/docs):** agents register on their own, and a person can
  approve one with one tap.
- **[MCP authorization](https://modelcontextprotocol.io/):**
  coding assistants and other MCP clients sign in for a person with OAuth, PKCE and Client ID
  Metadata Documents. Agents with no browser use device sign-in (RFC 8628).
- **[Poppy](https://personalagentprotocol.org/):** `poppy.json` discovery and signed
  `Poppy-Session` requests from personal agents.

All three are **experimental**: checked by hand against each spec and tested with the official MCP
and Poppy SDKs, not certified. No real AI agent host has been tested end to end yet.

## Try it

Watch an agent sign up in the [playground](https://cante.io/playground), which runs the real core in
your browser. Or run the demo app and paste its prompt into your own agent:

```sh
pnpm install
pnpm demo   # then open http://localhost:3000/login
```

## Add it to a Next.js app

```ts
// lib/cante.ts
import { createCante, memoryStore } from "@canteio/core";

export const cante = createCante({
  origin: process.env.APP_ORIGIN!, // your exact public origin
  secret: process.env.CANTE_SECRET!, // openssl rand -hex 32
  store: memoryStore(), // fine for trying it; use a real store in production
  serviceName: "Acme Notes",
  scopes: { "notes:read": "Read your own notes." },
});
```

```ts
// app/auth.md/route.ts, and the same for each path in docs/setup.md
import { canteRoutes } from "@canteio/nextjs";
import { cante } from "@/lib/cante";
export const { GET, POST } = canteRoutes(cante);
```

```ts
// app/api/notes/route.ts
import { withAgent } from "@canteio/nextjs";
import { cante } from "@/lib/cante";

export const GET = withAgent(cante, "notes:read", async (request, agent) =>
  Response.json(await notesFor(agent.accountId)),
);
```

Using Express or Hono? See [examples/express](examples/express) and [examples/hono](examples/hono).
Anything with web `Request`/`Response` can call `cante.handle(request)` directly. Tests run on Node, Bun, Deno and Cloudflare Workers,
with limits listed under [Runtimes](docs/protocol.md#runtimes). The [setup guide](docs/setup.md) walks a coding agent
through all of it, including approval, MCP sign-in and Poppy.

Building the agent side? `@canteio/core/client` signs in for you. See [agents.md](docs/agents.md).

## Packages

| Package | What it is |
|---|---|
| [`@canteio/core`](packages/core) | `createCante`, `memoryStore`, the protocol logic. One dependency (jose). |
| [`@canteio/nextjs`](packages/nextjs) | `canteRoutes` and `withAgent` for the App Router. |
| [`@canteio/supabase`](packages/supabase) | `postgresStore` for Supabase or any Postgres. |

You don't need a database to try Cante. In production, accounts and rate limits need a store
shared by every server: Postgres through `@canteio/supabase`, or your own `Store`.

What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

## What it defends

- Every agent route checks the key, scope, ownership and a per-account rate limit on the server.
- Sign-ups have a global hourly cap, since anonymous accounts are free to make.
- Tokens are stored as hashes. Reusing an old refresh token signs that agent out.
- Opening an approval link never approves anything. A signed-in person has to tap Approve.
- If the store fails, Cante refuses rather than lets anyone in.

The full list, and what it doesn't cover, is in [protocol.md](docs/protocol.md).

## Work on Cante

Node 22+ and pnpm:

```sh
pnpm install
pnpm test          # unit tests
pnpm test:static   # site, playground, Express example
pnpm test:sql      # migrations and the Postgres store on a local Postgres
pnpm test:e2e      # the Next.js demo, driven by a fresh client and a real browser
pnpm demo          # the demo at http://localhost:3000
```

Tests run on every push. To host the demo, see [deploy.md](docs/deploy.md).

## License

MIT. See [LICENSE](LICENSE).
