import express from "express";
import { createCante, memoryStore } from "@canteio/core";
import { send, toRequest } from "./web.js";

const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
const secret = process.env.CANTE_SECRET;
if (!secret) throw new Error("Set CANTE_SECRET to 32+ random bytes, e.g. openssl rand -hex 32");

const cante = createCante({
  origin,
  secret,
  // Memory is fine on one machine for testing. Use a real Store in production (see docs/setup.md).
  store: memoryStore(),
  serviceName: "Express example",
  scopes: { "todos:read": "Read your todos.", "todos:write": "Add todos." },
  docs: "GET /api/todos lists your todos. POST /api/todos with {\"title\"} adds one.",
});

const app = express();
app.disable("x-powered-by");

// Discovery, sign-up, tokens and sign-out. These are the only paths Cante answers.
const canteRoute = async (req, res) => send(res, await cante.handle(toRequest(req, origin)));
for (const path of Object.values(cante.paths)) app.all(path, canteRoute);

/** Only an agent holding `scope` gets past this. */
const agent = (scope) => async (req, res, next) => {
  const auth = await cante.authorize(toRequest(req, origin, { body: false }), scope);
  if (!auth.ok) return send(res, auth.response);
  req.agent = auth.agent;
  next();
};

// Your own routes. Each agent only ever sees its own todos.
const todos = new Map();
app.get("/api/todos", agent("todos:read"), (req, res) => {
  res.json({ todos: todos.get(req.agent.accountId) ?? [] });
});
app.post("/api/todos", agent("todos:write"), express.json({ limit: "4kb" }), (req, res) => {
  const mine = todos.get(req.agent.accountId) ?? [];
  if (mine.length >= 50) return res.status(429).json({ error: "too_many_todos" });
  const todo = { id: mine.length + 1, title: String(req.body?.title ?? "").slice(0, 200) };
  todos.set(req.agent.accountId, [...mine, todo]);
  res.status(201).json(todo);
});

const port = Number(new URL(origin).port || 3000);
app.listen(port, () => console.log(`Agents can sign up at ${origin}/auth.md`));
