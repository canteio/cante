# Launch checklist

Where launch stands. What's left needs the founder's own accounts or money.

- Done: npm, the cante.io site, a launch video and the ad.
- Left: the hosted demo, and a screen recording against it.

## 1. Publish to npm

Done on Dec 29, 2026: `@canteio/core`, `@canteio/nextjs` and `@canteio/supabase` 0.1.0 are on npm
with provenance (the `@cante` scope was taken). 0.2.0 followed on Dec 30, with the security fixes,
Poppy and device sign-in, and one-tap approval. 0.3.0 the same day added the check
command, secret rotation and signOut. `NPM_TOKEN` is a granular token with read and write
on all packages, saved in the repo's Actions secrets.

1. On GitHub, open **Actions**, then **Publish to npm**, then **Run workflow**. Leave **dry run**
   ticked the first time and read the list of files in the log.
2. Run it again with dry run unticked. It runs the type check and tests first, publishes with npm
   provenance, and skips any version that's already on npm. pnpm turns `workspace:*` into the real
   version.

To ship a new version, bump `version` in all three `package.json` files and run it again.

## 2. Host the live demo

Follow [deploy.md](deploy.md). In short: a second Vercel project with Root Directory
`examples/nextjs-demo`, a Postgres database with the SQL files applied, and `DATABASE_URL`,
`DATABASE_CA`, `CANTE_SECRET` and `APP_ORIGIN` set. The free tiers of Supabase or Neon are enough.

Once it works, send the static site's Log in page to it by adding this to the root `vercel.json`
(replace the host):

```json
"redirects": [{ "source": "/login", "destination": "https://demo.yourdomain.com/login" }]
```

## 3. Domain

cante.io serves the static site. For the demo, add a subdomain such as `demo.cante.io` to the demo's
Vercel project in Domains, and set `APP_ORIGIN` to that exact `https://` origin. Agents use that
origin, so pick it before you share the demo.

## 4. 20-second demo video

`site/media/cante-launch.mp4` is an animated launch video, and `cante-ad.mp4` is the ad on the home
page. Still to do: a real screen recording, one take, no voice needed:

1. (0 to 3s) The home page.
2. (3 to 6s) Click Log in, then Log in with AI agent, then Copy.
3. (6 to 16s) Paste into Claude Code or another agent and let it run. It reads `/auth.md`,
   signs up and makes a sandbox preview. Speed this part up.
4. (16 to 20s) The agent's last message: it worked without a human login.

Record it against the hosted demo, not localhost, so viewers can try the same thing.
