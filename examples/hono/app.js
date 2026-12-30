import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createCante, memoryStore } from "@canteio/core";

/** A notes API agents can sign up for. Hono hands Cante the web Request as is, so no adapter. */
export function createApp({ origin, secret, store = memoryStore() }) {
  const cante = createCante({
    origin,
    secret,
    // Memory is fine on one machine for testing. Use a real Store in production (see docs/setup.md).
    store,
    serviceName: "Hono example",
    scopes: { "notes:read": "Read your notes.", "notes:write": "Add notes." },
    docs: "GET /api/notes lists your notes. POST /api/notes with {\"text\"} adds one.",
  });

  const app = new Hono();

  // Discovery, sign-up, tokens and sign-out. These are the only paths Cante answers.
  for (const path of Object.values(cante.paths)) app.all(path, (c) => cante.handle(c.req.raw));

  /** Only an agent holding `scope` gets past this. */
  const agent = (scope) => async (c, next) => {
    const auth = await cante.authorize(c.req.raw, scope);
    if (!auth.ok) return auth.response;
    c.set("agent", auth.agent);
    await next();
  };

  // Your own routes. Each agent only ever sees its own notes.
  const notes = new Map();
  app.get("/api/notes", agent("notes:read"), (c) =>
    c.json({ notes: notes.get(c.get("agent").accountId) ?? [] }),
  );
  const small = bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "too_large" }, 413) });
  app.post("/api/notes", agent("notes:write"), small, async (c) => {
    const id = c.get("agent").accountId;
    const mine = notes.get(id) ?? [];
    if (mine.length >= 50) return c.json({ error: "too_many_notes" }, 429);
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "invalid_json" }, 400);
    const note = { id: mine.length + 1, text: String(body.text ?? "").slice(0, 200) };
    notes.set(id, [...mine, note]);
    return c.json(note, 201);
  });

  return app;
}
