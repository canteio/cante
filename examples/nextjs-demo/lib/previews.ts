import { randomUUID } from "node:crypto";
import type { Agent } from "@canteio/core";
import { cante, demoPool } from "./cante";

export const product = {
  name: "Cante demo",
  features: ["sandbox previews (fixture output)"],
  pricing: [{ plan: "agent sandbox", usd: 0, previewsPerHour: 3 }],
};

interface Preview {
  id: string;
  owner: string;
  prompt: string;
  expiresAt: number;
}

const shared = globalThis as { previews?: Map<string, Preview> };
const previews = (shared.previews ??= new Map<string, Preview>());

const view = (id: string, prompt: string) => ({
  id, prompt, status: "complete" as const, output: `Fixture preview for: ${prompt}`,
});

/** Returns null when the preview quota is spent. No paid rendering or calls. */
export async function createPreview(agent: Agent, prompt: string) {
  const allowed = await cante.consumeBudget(agent, "preview", {
    perAccount: agent.ownerId ? 10 : 3,
    global: 50,
    windowSeconds: 3600,
  });
  if (!allowed) return null;
  const id = randomUUID();
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const pool = demoPool();
  if (pool) {
    // Shared storage is required for serverless instances. Never key on the caller's input.
    await pool.query("delete from public.cante_demo_previews where expires_at <= now()");
    await pool.query(
      "insert into public.cante_demo_previews (id, account_id, prompt, expires_at) values ($1, $2, $3, $4)",
      [id, agent.accountId, prompt, new Date(expiresAt)],
    );
  } else {
    for (const [key, preview] of previews) if (preview.expiresAt <= Date.now()) previews.delete(key);
    previews.set(id, { id, owner: agent.accountId, prompt, expiresAt });
  }
  return view(id, prompt);
}

/** Someone else's preview looks exactly like a missing one. */
export async function getPreview(agent: Agent, id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const pool = demoPool();
  if (pool) {
    const { rows } = await pool.query(
      "select id, prompt from public.cante_demo_previews where id = $1 and account_id = $2 and expires_at > now()",
      [id, agent.accountId],
    );
    return rows[0] ? view(rows[0].id, rows[0].prompt) : null;
  }
  const preview = previews.get(id);
  return preview && preview.owner === agent.accountId && preview.expiresAt > Date.now()
    ? view(preview.id, preview.prompt) : null;
}
