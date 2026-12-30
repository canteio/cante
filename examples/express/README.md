# Cante with Express

A todo API that agents can sign up for and use, in about 50 lines. `web.js` turns Express's
`req`/`res` into the web `Request`/`Response` that `@canteio/core` uses.

```sh
pnpm install
pnpm build
cd examples/express
CANTE_SECRET=$(openssl rand -hex 32) node server.js
```

Then point an agent at http://localhost:3000/auth.md, or run the smoke check from the repo root:

```sh
node scripts/smoke-agent.mjs http://localhost:3000
```

The smoke check expects the Next.js demo's scopes, so against this example it stops at "Unexpected
scopes". `tests/express.test.mjs` walks the same sign-up against this server instead.

Things to keep:

- Don't put `express.json()` in front of the Cante routes. Cante reads the body itself, with a 64 KB cap.
- Build URLs from your own `APP_ORIGIN`, never from the Host header.
- The memory store forgets everything on restart and isn't shared between processes. Use a real
  Store in production (see `docs/setup.md`, step 6).
