import { withAgent } from "@cante/nextjs";
import { cante } from "../../../../lib/cante";
import { previews } from "../../../../lib/previews";

export const GET = withAgent<{ params: Promise<{ id: string }> }>(
  cante,
  "sandbox:preview",
  async (_request, agent, { params }) => {
    const preview = previews.get((await params).id);
    // Someone else's preview looks exactly like a missing one.
    if (!preview || preview.owner !== agent.accountId) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    const { owner: _, ...result } = preview;
    return Response.json(result);
  },
);
