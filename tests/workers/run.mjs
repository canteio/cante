// Runs core inside workerd, the Workers runtime, with Miniflare. Needs no Cloudflare account.
// node tests/workers/run.mjs, after pnpm build and npm install in this folder.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

await build({
  entryPoints: [here("worker.mjs")],
  outfile: here("dist/worker.js"),
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  external: ["node:*"],
  alias: { "@canteio/core": here("../../packages/core/dist/index.js") },
  nodePaths: [here("../../packages/core/node_modules")],
  logLevel: "warning",
});

const mf = new Miniflare({
  modules: true,
  scriptPath: here("dist/worker.js"),
  compatibilityDate: "2025-09-01",
  compatibilityFlags: ["nodejs_compat"],
});

const origin = "https://app.example.com";
const call = (path, init) => mf.dispatchFetch(origin + path, init);

try {
  assert.equal((await call("/.well-known/oauth-authorization-server")).status, 200);

  const identity = await call("/agent/identity", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "anonymous" }),
  });
  assert.equal(identity.status, 200);
  const { identity_assertion } = await identity.json();

  const token = await call("/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: identity_assertion,
      resource: origin,
    }),
  });
  assert.equal(token.status, 200);
  const { access_token } = await token.json();

  const me = await call("/api/me", { headers: { authorization: `Bearer ${access_token}` } });
  assert.equal(me.status, 200);
  assert.equal((await call("/api/me")).status, 401);

  // The default fetcher can't pin DNS on Workers, so it refuses everything rather than guess.
  assert.match(await (await call("/fetch-check")).text(), /not implemented/);

  console.log("ok: core runs on workerd with nodejs_compat");
} finally {
  await mf.dispose();
}
