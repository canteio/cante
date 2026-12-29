import { canteRoutes } from "@cante/nextjs";
import { cante } from "../../../lib/cante";

export const dynamic = "force-dynamic";
export const { GET, POST } = canteRoutes(cante);
