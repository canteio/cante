# Add Cante to an app (for coding agents)

You are adding a separate sign-in for AI agents to someone's existing app. Their own login, users
and data stay exactly as they are. Follow these steps in order and ask the person before you
change anything they didn't ask for, add a database, or deploy.

Cante is an early preview. The protocol is the experimental anonymous flow of auth.md. Tell the
person that, and don't call the result certified or conformant.

## 1. Check the app

- **Next.js App Router:** use `@canteio/core` and `@canteio/nextjs` as below.
- **Anything with web `Request`/`Response` on Node 22+ (Hono, Remix, SvelteKit):** use
  `@canteio/core` only and send the Cante paths in step 4 to `cante.handle(request)`. See
  "Runtimes" in `docs/protocol.md` for what's tested where. Vercel Edge and Deno Deploy are
  untested, so say so before relying on one.
- **Hono:** `@canteio/core` only. Copy the pattern in `examples/hono/app.js`.
- **Express:** use `@canteio/core` and copy the small adapter in `examples/express/web.js`. Ask
  the person before adding it. Don't put `express.json()` in front of the Cante routes.

Ask the person which features an agent should reach without a human login. Start with one
read-only thing. Never expose admin routes or another user's data.

## 2. Install

```sh
npm install @canteio/core @canteio/nextjs
```

## 3. Create one Cante instance

`lib/cante.ts`:

```ts
import { createCante, memoryStore } from "@canteio/core";

export const cante = createCante({
  origin: process.env.APP_ORIGIN ?? "http://localhost:3000", // exact public origin, no path
  secret: process.env.CANTE_SECRET!, // 32+ random bytes: openssl rand -hex 32
  store: memoryStore(), // local only; see step 6 for production
  serviceName: "Their app name",
  scopes: {
    "notes:read": "Read public notes.", // what a new agent may do, in plain words
  },
});
```

Put `CANTE_SECRET` in their environment, never in code or git. To change it without signing every
agent out, pass the old one as `previousSecrets: [oldSecret]` for a day, then remove it.

## 4. Add the Cante routes

Each of these paths needs a route that hands the request to Cante. In Next.js, every one is the
same two lines in `app/<path>/route.ts`:

```ts
import { canteRoutes } from "@canteio/nextjs";
import { cante } from "@/lib/cante";

export const dynamic = "force-dynamic";
export const { GET, POST } = canteRoutes(cante);
```

Paths:

- `/.well-known/oauth-protected-resource`
- `/.well-known/oauth-authorization-server`
- `/auth.md`
- `/llms.txt`
- `/agent/identity`
- `/oauth2/token`
- `/oauth2/revoke`
- `/.well-known/poppy.json` only if you pass `apis`
- `/agent/identity/claim` only if you set up approval (step 7)
- `/oauth2/authorize` and `/oauth2/register` only if you set up MCP sign-in (step 8)
- `/oauth2/device_authorization` only if you set up device sign-in (step 8)

## 5. Protect the features agents may use

Wrap only those routes. Cante checks the token, scope and rate limit before your code runs:

```ts
import { withAgent } from "@canteio/nextjs";
import { cante } from "@/lib/cante";

export const GET = withAgent(cante, "notes:read", async (request, agent) => {
  // agent.accountId is the agent's own account. Key any data it creates on this.
  return Response.json(await listPublicNotes());
});
```

Anything that costs money (AI generation, email, storage) also needs a global cap in their code.

## 6. Use a real store in production

`memoryStore()` loses everything on restart and does not work on serverless hosts. For production,
ask the person which database to use:

- **Postgres (Supabase, Neon, RDS and others):** install `@canteio/supabase` and `pg`, run
  the files in `packages/supabase/sql/` in order, then `store: postgresStore(pool)` with a server-only
  connection string. On Supabase also pass its CA certificate.
- **Another database:** implement the `Store` interface in `@canteio/core`. Its `consume` must be
  atomic across servers, and every method must throw when the database fails.

## 7. Optional: let a person approve an agent

Only add this if the app has a real login. Set `claim` in step 3, add the `/agent/identity/claim`
route, and build a page at `claim.verificationPath` that only signed-in users can reach. The
agent's link opens it with `?code=`, so it's one tap: show the code big, ask the person to check
it matches their agent, and show the scopes from `cante.lookupClaim(code, userId)`. Only the
Approve or Decline button, a CSRF-protected form post, calls `cante.decideClaim(code, userId, approve)`.
Opening the page must never approve. Without `?code=`, let them type it. See
`examples/nextjs-demo/app/claim` for a working page.

## 8. Optional: let MCP clients sign in for a person

Only add this if the app has a real login. MCP clients such as coding assistants then sign in with
OAuth (authorization code with PKCE, Client ID Metadata Documents, or legacy registration). Set
`oauth: { consentPath: "/consent" }` in step 3, add the two routes from step 4, and build a page at
`consentPath` that only signed-in users can reach:

1. Read `request` from the query and call `cante.lookupAuthorization(request, userId)`. Show
   `clientHost` in bold as who is asking (`clientName` is the client's own claim), the `scopes`,
   `redirectHost`, and a warning when `localRedirect` is true.
2. On Approve or Decline, from a CSRF-protected form, call
   `cante.decideAuthorization(request, userId, approve)` and redirect the browser to the URL it returns.

Send `X-Frame-Options: DENY` (or `Content-Security-Policy: frame-ancestors 'none'`) on this page and
the approval page, so no other site can frame them and trick a click (the demo's `next.config.ts`
does). See `examples/nextjs-demo/app/consent`. Older clients without a metadata document use
`/oauth2/register`; set `dynamicRegistration: false` to turn that off.

For agents with no browser, also set `devicePath: "/device"` in `oauth` and add the
`/oauth2/device_authorization` route. Build that page the same way as the approval page, with
`cante.lookupDevice(code, userId)` and `cante.decideDevice(code, userId, approve)`. See
`examples/nextjs-demo/app/device`. To cut off one client for good, call `cante.revokeClient(clientId)`.

## 9. Optional: Poppy

Pass `apis` and add `/.well-known/poppy.json` (step 4). If a route uses who the Poppy user is, check
the session first:

```ts
const poppy = await cante.poppySession(request);
if (poppy && !poppy.ok) return poppy.response;
// poppy?.session.sub tells this agent's users apart. Null means no Poppy header was sent.
```

## 10. Check it works

Run the app, then from the Cante repo:

```sh
curl -s http://localhost:3000/auth.md
curl -s -X POST http://localhost:3000/agent/identity -H 'content-type: application/json' -d '{"type":"anonymous"}'
```

The first prints instructions that name their origin. The second returns an `identity_assertion`.
Exchange it at `/oauth2/token` as `auth.md` describes, call the protected route with
`Authorization: Bearer <access_token>`, and check that calling it without a token returns 401.
Don't print tokens or assertions in logs or to the person.

Then tell the person what you added, which scopes an agent gets, and what's left before deploy
(secret, store, `APP_ORIGIN`).
