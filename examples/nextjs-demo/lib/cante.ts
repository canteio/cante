import { randomBytes } from "node:crypto";
import { createCante, memoryStore, type Cante } from "@canteio/core";
import { postgresStore } from "@canteio/supabase";
import pg from "pg";

// Kept on globalThis so every route (and dev reload) shares one store.
const shared = globalThis as { cante?: Cante; cantePool?: pg.Pool };

/** APP_ORIGIN wins; otherwise the stable Vercel URL for this environment. */
export function publicOrigin() {
  if (process.env.APP_ORIGIN) return new URL(process.env.APP_ORIGIN).origin;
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
  return (shared.cantePool ??= new pg.Pool({ connectionString, ssl: ca ? { ca } : undefined, max: 3 }));
}

/**
 * The fake demo login lets anyone in, so it needs all of these: a localhost origin,
 * not Vercel, and either `next dev` or CANTE_DEMO_LOGIN=1 said out loud.
 */
export function demoLoginConfigured(): boolean {
  if (process.env.VERCEL) return false;
  if (new URL(publicOrigin()).hostname !== "localhost") return false;
  return process.env.NODE_ENV !== "production" || process.env.CANTE_DEMO_LOGIN === "1";
}

/** The SDK has no mandatory database; the hosted sample needs one shared store. */
export function demoPool(): pg.Pool | null {
  return process.env.DATABASE_URL ? pool(process.env.DATABASE_URL) : null;
}

/** Render the marketing page even when the optional demo is not configured. */
export function demoConfigured(): boolean {
  const origin = new URL(publicOrigin());
  const local = origin.hostname === "localhost";
  const hasDatabase = Boolean(process.env.DATABASE_URL);
  const hasSecret = Buffer.byteLength(process.env.CANTE_SECRET ?? "") >= 32;
  const testMemory = !process.env.VERCEL && process.env.CANTE_EPHEMERAL_DEMO === "1" && hasSecret;
  return (local && !process.env.VERCEL && !hasDatabase) || testMemory || (hasDatabase && hasSecret);
}

function build(): Cante {
  const origin = publicOrigin();
  const local = new URL(origin).hostname === "localhost";
  const database = process.env.DATABASE_URL;
  // Serverless copies do not share memory, so a hosted app cannot use the memory store.
  if (!demoConfigured()) throw new Error("Configure the demo store and signing secret before enabling agent access");
  // With a database, accounts outlive restarts, so the signing secret must too.
  const secret =
    process.env.CANTE_SECRET ?? (local && !database ? randomBytes(32).toString("hex") : "");
  return createCante({
    origin,
    secret,
    // Vercel's proxy sets this header. It only feeds a rate limit, never identity.
    clientKey: process.env.VERCEL ? (request) => request.headers.get("x-real-ip") : undefined,
    // Without DATABASE_URL (development only) every account is lost on restart.
    store: database ? postgresStore(demoPool()!) : memoryStore(),
    // Never advertise approval when this demo has no human login to approve with.
    ...(demoLoginConfigured() ? {
      claim: {
        verificationPath: "/claim",
        scopes: { "owner:read": "See who approved you, and get a larger preview quota." },
      },
      // MCP clients and personal agents sign in with OAuth: in the browser at /consent,
      // or from a device with no browser by typing a code at /device.
      oauth: { consentPath: "/consent", devicePath: "/device" },
      scopeHints: {
        "product:read": { changes: "none", personal_data: false },
        "sandbox:preview": { changes: "reversible", personal_data: false },
        "owner:read": { changes: "none", personal_data: true },
      },
    } : {}),
    serviceName: "Cante demo",
    accountTtlSeconds: 24 * 3600,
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
