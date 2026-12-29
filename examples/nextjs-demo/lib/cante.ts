import { randomBytes } from "node:crypto";
import { createCante, memoryStore, type Cante } from "@cante/core";
import { postgresStore } from "@cante/supabase";
import pg from "pg";

// Kept on globalThis so every route (and dev reload) shares one store.
const shared = globalThis as { cante?: Cante };

/** APP_ORIGIN wins; otherwise the stable Vercel URL for this environment. */
function publicOrigin() {
  if (process.env.APP_ORIGIN) return process.env.APP_ORIGIN;
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_BRANCH_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}

function pool(connectionString: string) {
  const ca = process.env.DATABASE_CA;
  // Supabase signs with its own CA. Without it the connection would not be verifiably encrypted.
  if (!ca && /\.supabase\.(co|com)$/.test(new URL(connectionString).hostname)) {
    throw new Error("set DATABASE_CA to your Supabase project's SSL certificate");
  }
  return new pg.Pool({ connectionString, ssl: ca ? { ca } : undefined, max: 3 });
}

function build(): Cante {
  const origin = publicOrigin();
  const local = new URL(origin).hostname === "localhost";
  const database = process.env.DATABASE_URL;
  // Serverless copies do not share memory, so a hosted app cannot use the memory store.
  if (process.env.VERCEL && !database) throw new Error("set DATABASE_URL and CANTE_SECRET");
  // With a database, accounts outlive restarts, so the signing secret must too.
  const secret =
    process.env.CANTE_SECRET ?? (local && !database ? randomBytes(32).toString("hex") : "");
  return createCante({
    origin,
    secret,
    // Vercel's proxy sets this header. It only feeds a rate limit, never identity.
    clientKey: process.env.VERCEL ? (request) => request.headers.get("x-real-ip") : undefined,
    // Without DATABASE_URL (development only) every account is lost on restart.
    store: database ? postgresStore(pool(database)) : memoryStore(),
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

// Built on first use, so `next build` does not need the runtime secrets.
export const cante = new Proxy({} as Cante, {
  get: (_, property) => (shared.cante ??= build())[property as keyof Cante],
});
