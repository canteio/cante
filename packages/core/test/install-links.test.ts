import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claudeConnectorLink,
  cursorInstallLink,
  mcpInstallCommands,
  mcpInstallLinks,
  mcpServerId,
  vscodeInstallLink,
} from "@canteio/core/install-links";

const server = { name: "Notes App", url: "https://notes.example.com/mcp" };

test("Claude link opens the add-connector dialog with name and encoded url", () => {
  const link = claudeConnectorLink(server);
  assert.equal(
    link,
    "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Notes%20App&connectorUrl=https%3A%2F%2Fnotes.example.com%2Fmcp",
  );
  const params = new URL(link).searchParams;
  assert.equal(params.get("connectorName"), "Notes App");
  assert.equal(params.get("connectorUrl"), server.url);
});

test("Cursor link carries a base64 config with the url", () => {
  const link = new URL(cursorInstallLink(server));
  assert.equal(link.protocol, "cursor:");
  assert.equal(link.host, "anysphere.cursor-deeplink");
  assert.equal(link.pathname, "/mcp/install");
  assert.equal(link.searchParams.get("name"), "notes-app");
  const config = JSON.parse(Buffer.from(link.searchParams.get("config")!, "base64").toString("utf8"));
  assert.deepEqual(config, { url: server.url });
});

test("VS Code link carries an http server entry", () => {
  const link = vscodeInstallLink(server);
  assert.ok(link.startsWith("vscode:mcp/install?"));
  const config = JSON.parse(decodeURIComponent(link.slice("vscode:mcp/install?".length)));
  assert.deepEqual(config, { name: "notes-app", type: "http", url: server.url });
});

test("mcpInstallLinks returns all three", () => {
  assert.deepEqual(Object.keys(mcpInstallLinks(server)), ["claude", "cursor", "vscode"]);
});

test("CLI commands use a safe id and quote only when needed", () => {
  assert.deepEqual(mcpInstallCommands(server), {
    claudeCode: "claude mcp add --transport http notes-app https://notes.example.com/mcp",
    codex: "codex mcp add notes-app --url https://notes.example.com/mcp",
    gemini: "gemini mcp add --transport http notes-app https://notes.example.com/mcp",
    vscode: `code --add-mcp '{"name":"notes-app","type":"http","url":"https://notes.example.com/mcp"}'`,
  });
  const odd = mcpInstallCommands({ name: "Tom's; rm -rf /", url: "https://x.example.com/mcp?a=1&b='2'" });
  assert.equal(odd.claudeCode, "claude mcp add --transport http tom-s-rm-rf 'https://x.example.com/mcp?a=1&b=%272%27'");
});

test("server ids are short and plain", () => {
  assert.equal(mcpServerId("PeakMV"), "peakmv");
  assert.equal(mcpServerId("Café Notes!"), "cafe-notes");
  assert.equal(mcpServerId("***"), "mcp");
  assert.ok(mcpServerId("a".repeat(80)).length <= 40);
});

test("refuses urls that are not safe to hand out", () => {
  for (const url of [
    "http://notes.example.com/mcp",
    "javascript:alert(1)",
    "not a url",
    "https://user:pass@notes.example.com/mcp",
  ]) {
    assert.throws(() => mcpInstallLinks({ name: "Notes", url }), TypeError, url);
  }
  assert.throws(() => mcpInstallLinks({ name: " ", url: server.url }), TypeError);
  assert.throws(() => mcpInstallLinks({ name: "a\nb", url: server.url }), TypeError);
  assert.doesNotThrow(() => mcpInstallLinks({ name: "Dev", url: "http://localhost:3000/mcp" }));
});
