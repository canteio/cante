#!/usr/bin/env node
// npx @canteio/core check <app url> [protected path]
// Signs up as a fresh agent, calls a protected route, signs out, and says what passed.
// It never prints a token or an assertion.
import { connect } from "./client.js";

const [command, target, path] = process.argv.slice(2);
if (command !== "check" || !target) {
  console.log("Usage: npx @canteio/core check <app url> [protected path]");
  console.log("Example: npx @canteio/core check http://localhost:3000 /api/notes");
  process.exit(command ? 1 : 0);
}

let failed = false;
const pass = (line: string) => console.log(`  ok    ${line}`);
const fail = (line: string) => {
  console.log(`  FAIL  ${line}`);
  failed = true;
};

async function main() {
  const origin = new URL(target!).origin;
  console.log(`Checking ${origin}`);

  const authMd = await fetch(`${origin}/auth.md`, { redirect: "error" }).catch(() => {
    throw new Error(`couldn't reach ${origin}. Is the app running?`);
  });
  const text = authMd.ok ? await authMd.text() : "";
  if (!authMd.ok) fail(`/auth.md returned ${authMd.status}`);
  else if (!text.includes(origin)) fail("/auth.md doesn't name this origin; check APP_ORIGIN");
  else pass("/auth.md is there and names this origin");

  const session = await connect(origin);
  pass(`signed up and got a token (scopes: ${session.scopes.join(" ") || "none"})`);

  if (!path) {
    console.log("  skip  no protected path given, so no route was called");
  } else {
    const mine = await session.fetch(path);
    if (mine.ok) pass(`${path} answered ${mine.status} with the token`);
    else fail(`${path} answered ${mine.status} with the token`);

    const anonymous = await fetch(origin + path, { redirect: "manual" });
    if (anonymous.status !== 401) fail(`${path} answered ${anonymous.status} without a token, not 401`);
    else if (!anonymous.headers.get("www-authenticate")) fail(`${path} gave 401 without a WWW-Authenticate header`);
    else pass(`${path} refuses calls without a token`);
  }

  await session.signOut();
  if (path) {
    const after = await session.fetch(path);
    if (after.status === 401) pass("signing out ends the account");
    else fail(`${path} answered ${after.status} after signing out, not 401`);
  } else {
    pass("signed out");
  }
}

main()
  .catch((error: Error) => fail(error.message))
  .finally(() => {
    console.log(failed ? "Some checks failed." : "All checks passed.");
    process.exitCode = failed ? 1 : 0;
  });
