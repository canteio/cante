# Launch checklist

What's left before Cante is public. Everything here needs the founder's own accounts or money,
so nothing in this list has been done for you.

## 1. Publish to npm

The packages are ready at 0.1.0 (`pnpm --filter "./packages/*" pack` builds clean tarballs).

1. Sign in: `npm login`
2. Make the `@cante` scope yours at https://www.npmjs.com/org/create (org name `cante`, free plan).
   The three package names were free on Dec 29, 2026.
3. From the repo root on a clean `main`:

   ```sh
   pnpm install --frozen-lockfile
   pnpm test
   pnpm -r publish --access public
   ```

   pnpm turns `workspace:*` into `0.1.0` on publish.
4. Then change the site's "aren't on npm yet" line and step 2 of `docs/setup.md` to plain
   `npm install @cante/core @cante/nextjs`.

## 2. Host the live demo

Follow [deploy.md](deploy.md). In short: a second Vercel project with Root Directory
`examples/nextjs-demo`, a Postgres database with both SQL files applied, and `DATABASE_URL`,
`DATABASE_CA`, `CANTE_SECRET` and `APP_ORIGIN` set. The free tiers of Supabase or Neon are enough.

Once it works, send the static site's Log in page to it by adding this to the root `vercel.json`
(replace the host):

```json
"redirects": [{ "source": "/login", "destination": "https://demo.yourdomain.com/login" }]
```

## 3. Domain

Buy one, add it to the Vercel project in Domains, and set `APP_ORIGIN` to the exact
`https://` origin. Agents use that origin, so pick it before you share the demo.

## 4. 20-second demo video

Screen-record one take, no voice needed:

1. (0 to 3s) The home page.
2. (3 to 6s) Click Log in, then Log in with AI agent, then Copy.
3. (6 to 16s) Paste into Claude Code or another agent and let it run. It reads `/auth.md`,
   signs up and makes a sandbox preview. Speed this part up.
4. (16 to 20s) The agent's last message: it worked without a human login.

Record it against the hosted demo, not localhost, so viewers can try the same thing.
