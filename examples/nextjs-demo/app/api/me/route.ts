import { withAgent } from "@canteio/nextjs";
import { cante } from "../../../lib/cante";

export const GET = withAgent(cante, "owner:read", (_request, agent) =>
  Response.json({ accountId: agent.accountId, approvedBy: agent.ownerId }),
);
