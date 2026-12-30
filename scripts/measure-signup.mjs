// Times a real agent sign-up against a running Cante app, the way the site describes it:
// read /auth.md, register, get a token, call an API. Nothing is mocked.
//
//   node scripts/measure-signup.mjs http://localhost:3000 20
const origin = process.argv[2] ?? "http://localhost:3000";
const runs = Number(process.argv[3] ?? 20);

async function signUp() {
  const steps = [];
  const time = async (label, run) => {
    const start = performance.now();
    const response = await run();
    if (!response.ok) throw new Error(`${label}: ${response.status} ${await response.text()}`);
    const body = label.startsWith("GET /auth.md") ? await response.text() : await response.json();
    steps.push({ label, status: response.status, ms: performance.now() - start });
    return body;
  };

  await time("GET /auth.md", () => fetch(`${origin}/auth.md`));
  const identity = await time("POST /agent/identity", () =>
    fetch(`${origin}/agent/identity`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "anonymous" }),
    }),
  );
  const token = await time("POST /oauth2/token", () =>
    fetch(`${origin}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: identity.identity_assertion,
      }),
    }),
  );
  await time("GET /api/product", () =>
    fetch(`${origin}/api/product`, { headers: { authorization: `Bearer ${token.access_token}` } }),
  );
  return { steps, scope: token.scope, total: steps.reduce((sum, s) => sum + s.ms, 0) };
}

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

await signUp(); // warm up the server's first compile
const results = [];
for (let i = 0; i < runs; i++) results.push(await signUp());

const round = (n) => Math.round(n * 10) / 10;
console.log(JSON.stringify({
  origin,
  runs,
  measuredAt: new Date().toISOString(),
  node: process.version,
  scope: results[0].scope,
  medianTotalMs: round(median(results.map((r) => r.total))),
  slowestTotalMs: round(Math.max(...results.map((r) => r.total))),
  medianStepMs: results[0].steps.map((s, i) => ({
    label: s.label,
    status: s.status,
    ms: round(median(results.map((r) => r.steps[i].ms))),
  })),
}, null, 2));
