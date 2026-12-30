// Node entry. On Bun, Deno or Workers, export createApp(...) instead; see README.md.
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
const secret = process.env.CANTE_SECRET;
if (!secret) throw new Error("Set CANTE_SECRET to 32+ random bytes, e.g. openssl rand -hex 32");

const port = Number(new URL(origin).port || 3000);
serve({ fetch: createApp({ origin, secret }).fetch, port });
console.log(`Agents can sign up at ${origin}/auth.md`);
