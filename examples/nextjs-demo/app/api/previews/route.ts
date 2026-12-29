import { withAgent } from "@canteio/nextjs";
import { cante } from "../../../lib/cante";
import { createPreview } from "../../../lib/previews";

export const POST = withAgent(cante, "sandbox:preview", async (request, agent) => {
  if (Number(request.headers.get("content-length") ?? Infinity) > 2048) {
    return Response.json({ error: "payload_too_large" }, { status: 413 });
  }
  const body = (await request.json().catch(() => null)) as { prompt?: unknown } | null;
  const prompt = body?.prompt;
  if (typeof prompt !== "string" || !prompt || prompt.length > 500) {
    return Response.json({ error: "prompt must be 1 to 500 characters" }, { status: 400 });
  }
  const preview = await createPreview(agent, prompt);
  if (!preview) return Response.json({ error: "preview_quota_reached" }, { status: 429 });
  return Response.json(preview, { status: 201 });
});
