import { randomUUID } from "node:crypto";
import { withAgent } from "@cante/nextjs";
import { cante } from "../../../lib/cante";
import { previews } from "../../../lib/previews";

export const POST = withAgent(cante, "sandbox:preview", async (request, agent) => {
  if (Number(request.headers.get("content-length") ?? Infinity) > 2048) {
    return Response.json({ error: "payload_too_large" }, { status: 413 });
  }
  const body = (await request.json().catch(() => null)) as { prompt?: unknown } | null;
  const prompt = body?.prompt;
  if (typeof prompt !== "string" || !prompt || prompt.length > 500) {
    return Response.json({ error: "prompt must be 1 to 500 characters" }, { status: 400 });
  }
  const allowed = await cante.consumeBudget(agent, "preview", {
    perAccount: 3,
    global: 50,
    windowSeconds: 3600,
  });
  if (!allowed) return Response.json({ error: "preview_quota_reached" }, { status: 429 });

  const preview = {
    id: randomUUID(),
    owner: agent.accountId,
    prompt,
    status: "complete" as const,
    output: `Fixture preview for: ${prompt}`,
  };
  previews.set(preview.id, preview);
  const { owner: _, ...result } = preview;
  return Response.json(result, { status: 201 });
});
