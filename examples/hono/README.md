# Hono example

A notes API that agents can sign up for, on [Hono](https://hono.dev). Hono passes Cante the web
`Request` as is, so there's no adapter.

```sh
CANTE_SECRET=$(openssl rand -hex 32) pnpm start
```

Then point an agent at `http://localhost:3000/auth.md`.

`app.js` has nothing Node-specific. Its tests run on Node, Bun and Deno on every push. Workers is
untested for this example. See "Runtimes" in [protocol.md](../../docs/protocol.md)
for what core itself is tested on, and what Workers turns off.

The notes live in memory, so they're gone on restart. Swap `memoryStore()` for a real store before
anyone else uses it.
