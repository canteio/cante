# @canteio/nextjs

Next.js App Router helpers for [Cante](https://github.com/canteio/cante).

```ts
export const { GET, POST } = canteRoutes(cante); // in each Cante route.ts
export const GET = withAgent(cante, "notes:read", (request, agent) => Response.json({ ok: true }));
```

Setup steps: https://github.com/canteio/cante/blob/main/docs/setup.md

MIT
