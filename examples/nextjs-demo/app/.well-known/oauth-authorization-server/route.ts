import { canteRoutes } from "@canteio/nextjs";
import { cante } from "../../../lib/cante";

export const dynamic = "force-dynamic";
export const { GET, POST } = canteRoutes(cante);
