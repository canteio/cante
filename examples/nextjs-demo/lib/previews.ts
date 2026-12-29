import { randomUUID } from "node:crypto";
import type { Agent } from "@cante/core";
import { cante } from "./cante";

export const product = {
  name: "Cante demo",
  features: ["sandbox previews (fixture output)"],
  pricing: [{ plan: "agent sandbox", usd: 0, previewsPerHour: 3 }],
};

interface Preview {
  id: string;
  owner: string;
  prompt: string;
  status: "complete";
  output: string;
}

const shared = globalThis as { previews?: Map<string, Preview> };
const previews = (shared.previews ??= new Map<string, Preview>());

const publicView = ({ owner: _, ...preview }: Preview) => preview;

/** Returns null when the preview quota is spent. */
export async function createPreview(agent: Agent, prompt: string) {
  const allowed = await cante.consumeBudget(agent, "preview", {
    perAccount: agent.ownerId ? 10 : 3,
    global: 50,
    windowSeconds: 3600,
  });
  if (!allowed) return null;
  const preview: Preview = {
    id: randomUUID(),
    owner: agent.accountId,
    prompt,
    status: "complete",
    output: `Fixture preview for: ${prompt}`,
  };
  previews.set(preview.id, preview);
  return publicView(preview);
}

/** Someone else's preview looks exactly like a missing one. */
export function getPreview(agent: Agent, id: string) {
  const preview = previews.get(id);
  return preview && preview.owner === agent.accountId ? publicView(preview) : null;
}
