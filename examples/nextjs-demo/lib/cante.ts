import { randomBytes } from "node:crypto";
import { createCante, memoryStore, type Cante } from "@cante/core";

// Kept on globalThis so every route (and dev reload) shares one store.
const shared = globalThis as { cante?: Cante };

function build(): Cante {
  const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
  const local = new URL(origin).hostname === "localhost";
  const secret = process.env.CANTE_SECRET ?? (local ? randomBytes(32).toString("hex") : "");
  return createCante({
    origin,
    secret,
    // Development only. Deployments need a durable store such as @cante/supabase.
    store: memoryStore(),
    serviceName: "Cante demo",
    scopes: {
      "product:read": "Read features and pricing.",
      "sandbox:preview": "Create and read your own sandbox previews (fixture output).",
    },
    docs: `## API

- \`GET ${origin}/api/product\` (product:read)
- \`POST ${origin}/api/previews\` with JSON \`{"prompt":"..."}\`, 500 characters at most (sandbox:preview)
- \`GET ${origin}/api/previews/{id}\` (sandbox:preview)`,
  });
}

export const cante = (shared.cante ??= build());
