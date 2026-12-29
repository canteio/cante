import { withAgent } from "@cante/nextjs";
import { cante } from "../../../lib/cante";

export const GET = withAgent(cante, "product:read", () =>
  Response.json({
    name: "Cante demo",
    features: ["sandbox previews (fixture output)"],
    pricing: [{ plan: "agent sandbox", usd: 0, previewsPerHour: 3 }],
  }),
);
