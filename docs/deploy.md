# Deploy the Cante demo

Cante is a library, not a centralized identity provider. The SDK works in an adopter's existing
backend. The public demonstration is just one adopter and needs a trusted server to issue tokens and
enforce access. Supabase is **not** a requirement.

## Local: no database or account

From the repository root, with Node 22+ and pnpm:

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open http://localhost:3000/login. Copy the **demo** prompt into an agent with HTTP access to your
local server, or run `node scripts/smoke-agent.mjs http://localhost:3000` from a separate terminal.
The local memory store loses accounts on restart. It is not a serverless production store. The
localhost-only approval flow is a stand-in for an adopter's real human sign-in.

## Hosted: one ordinary web app with its own store

The root Vercel configuration intentionally serves the static fallback at `site/`. It does not
issue credentials or pretend to be a working login. When ready to serve the real demo, use the
Next.js app as the deployment root (a new preview project first, or change the existing project
after testing). It includes the same marketing page and a distinct agent-login experience:

1. Set **Root Directory** to `examples/nextjs-demo`, framework to **Next.js**, with access to files
   outside the root directory enabled. Use the default install/output settings; the app's
   `vercel.json` builds the workspace packages before Next.js.
2. Use any dedicated PostgreSQL database (Supabase is an optional host). From a secure database
   connection, apply the files in `packages/supabase/sql/` in order (skip any already applied), followed
   by `examples/nextjs-demo/sql/001_previews.sql`. The second table is only for the demo app's
   fixture results; it is not part of the SDK.
3. Set these secrets in the **demo project's** environment (preview first):
   - `DATABASE_URL`: server-only PostgreSQL connection string with appropriate table permissions.
   - `DATABASE_CA`: the provider's CA certificate when required, including Supabase's.
   - `CANTE_SECRET`: at least 32 bytes of random secret, e.g. `openssl rand -hex 32`.
   - `APP_ORIGIN`: the exact canonical public HTTPS origin agents should use (no path; use
     `https://www.cante.io` if that is the actual domain).
   Never commit or share these values with agents. Do not reuse production app data.
4. Deploy the branch as a preview. Use an intentionally public sandbox URL agents can access
   without Vercel account login. Keep unrelated deployments protected.
5. Check `/login`, `/auth.md`, `/.well-known/oauth-protected-resource` and
   `/.well-known/oauth-authorization-server` on the canonical origin; then run the smoke client
   from a separate machine. Verify the login prompt actually works in a fresh independent agent.

Without the demo configuration the homepage still loads, and login explains that the demo is not
available. The hosted sandbox provides only anonymous product and fixture-preview scopes; no
approval grant is advertised until a real human-auth integration is present. There is no paid
generation, external publishing, human browser login, or privileged account access. Guest results
expire after 24 hours and are saved in the same demo database so separate serverless requests can
retrieve them; deprovision expired accounts/counters using the core store cleanup operation.

## For your own app

Integrate the SDK into the backend you already run. Use its store interface with your existing
database, or a supported adapter; do not run the Cante demo backend as a dependency of your app.
See [integration](integration.md). A published library/release is separate from hosting the public
demonstration. Do not publish or deploy before reviewing the tests and your project's configuration.
