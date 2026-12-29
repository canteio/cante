import { randomBytes } from "node:crypto";
import { createCante, memoryStore, type Cante } from "@cante/core";
import { postgresStore } from "@cante/supabase";
import pg from "pg";

// Kept on globalThis so every route (and dev reload) shares one store.
const shared = globalThis as { cante?: Cante };

function build(): Cante {
  const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
  const local = new URL(origin).hostname === "localhost";
  const database = process.env.DATABASE_URL;
  // With a database, accounts outlive restarts, so the signing secret must too.
  const secret =
    process.env.CANTE_SECRET ?? (local && !database ? randomBytes(32).toString("hex") : "");
  return createCante({
    origin,
    secret,
    // Without DATABASE_URL (development only) every account is lost on restart.
    store: database ? postgresStore(new pg.Pool({ connectionString: database })) : memoryStore(),
    claim: {
      verificationPath: "/claim",
      scopes: { "owner:read": "See who approved you, and get a larger preview quota." },
    },
    serviceName: "Cante demo",
    scopes: {
      "product:read": "Read features and pricing.",
      "sandbox:preview": "Create and read your own sandbox previews (fixture output).",
    },
    apis: [
      { type: "mcp", path: "/mcp", description: "Product info and sandbox previews as MCP tools." },
      { type: "openapi", path: "/openapi.json", description: "The same operations over HTTP." },
    ],
    docs: `## MCP

\`${origin}/mcp\` (Streamable HTTP). Send the access token to unlock the preview tools.

## API

- \`GET ${origin}/api/product\` (product:read)
- \`POST ${origin}/api/previews\` with JSON \`{"prompt":"..."}\`, 500 characters at most (sandbox:preview)
- \`GET ${origin}/api/previews/{id}\` (sandbox:preview)
- \`GET ${origin}/api/me\` (owner:read, after approval)`,
  });
}

export const cante = (shared.cante ??= build());
