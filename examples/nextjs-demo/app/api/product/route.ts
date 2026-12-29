import { withAgent } from "@canteio/nextjs";
import { cante } from "../../../lib/cante";
import { product } from "../../../lib/previews";

export const GET = withAgent(cante, "product:read", () => Response.json(product));
