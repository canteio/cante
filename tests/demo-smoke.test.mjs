import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { promisify } from "node:util";
import { test } from "node:test";

const run = promisify(execFile);

test("static fallback keeps installation separate from demo login", async () => {
  const home = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  const login = await readFile(new URL("../site/login.html", import.meta.url), "utf8");
  assert.match(home, /data-install-prompt/);
  assert.match(login, /live demo isn.t online/);
  assert.doesNotMatch(login, /data-install-prompt|Set up Cante for me/);
});

test("independent smoke client registers, uses its preview and revokes without revealing secrets", async (t) => {
  const assertion = "test-fixture-assertion";
  const access = "test-fixture-access";
  const calls = [];
  let origin;
  const app = createServer(async (request, response) => {
    const path = new URL(request.url, origin).pathname;
    calls.push(path);
    const send = (data, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(data));
    };
    switch (path) {
      case "/auth.md":
        response.end(`anonymous agent registration at ${origin}`); return;
      case "/.well-known/oauth-protected-resource":
        return send({ resource: origin, authorization_servers: [origin] });
      case "/.well-known/oauth-authorization-server":
        return send({ issuer: origin, token_endpoint: origin + "/token", revocation_endpoint: origin + "/revoke",
          agent_auth: { identity_types_supported: ["anonymous"], identity_endpoint: origin + "/identity" } });
      case "/identity":
        return send({ identity_assertion: assertion }, 201);
      case "/token":
        return send({ access_token: access, scope: "product:read sandbox:preview" });
      case "/api/product":
      case "/api/previews":
      case "/api/previews/test":
        if (request.headers.authorization !== `Bearer ${access}`) return send({}, 401);
        if (path === "/api/product") return send({ name: "Cante demo" });
        return send({ id: "test", output: "Fixture preview", status: "complete" }, path === "/api/previews" ? 201 : 200);
      case "/revoke":
        return send({});
      default:
        return send({}, 404);
    }
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  origin = `http://127.0.0.1:${app.address().port}`;
  const { stdout } = await run(process.execPath, ["scripts/smoke-agent.mjs", origin]);
  const result = JSON.parse(stdout);
  assert.equal(result.result, "pass");
  assert.equal(result.humanLoginRequired, false);
  assert.deepEqual(calls, ["/auth.md", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server",
    "/identity", "/token", "/api/product", "/api/previews", "/api/previews/test", "/revoke"]);
  assert.ok(!stdout.includes(assertion) && !stdout.includes(access));
});
