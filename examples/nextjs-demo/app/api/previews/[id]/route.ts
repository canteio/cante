import { withAgent } from "@canteio/nextjs";
import { cante } from "../../../../lib/cante";
import { getPreview } from "../../../../lib/previews";

export const GET = withAgent<{ params: Promise<{ id: string }> }>(
  cante,
  "sandbox:preview",
  async (_request, agent, { params }) => {
    const preview = await getPreview(agent, (await params).id);
    return preview ? Response.json(preview) : Response.json({ error: "not_found" }, { status: 404 });
  },
);
