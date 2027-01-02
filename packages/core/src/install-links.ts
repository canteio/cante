/**
 * Links and commands that add a remote MCP server to common AI apps in one step.
 *
 * Each link only pre-fills the app's own "add server" screen. The person still confirms there,
 * and then signs in through the server's normal OAuth flow. Nothing here grants access.
 *
 * Formats, as documented by each app:
 * - Claude: https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=…&connectorUrl=…
 * - Cursor: cursor://anysphere.cursor-deeplink/mcp/install?name=…&config=<base64 JSON>
 * - VS Code: vscode:mcp/install?<URL-encoded JSON with name, type and url>
 * - CLIs: `claude mcp add`, `codex mcp add`, `gemini mcp add`, `code --add-mcp`
 */

export interface McpServer {
  /** Name people see, e.g. "PeakMV". */
  name: string;
  /** The MCP endpoint, e.g. "https://peakmv.com/mcp". Must be https (http only for localhost). */
  url: string;
}

export interface McpInstallLinks {
  claude: string;
  cursor: string;
  vscode: string;
}

export interface McpInstallCommands {
  claudeCode: string;
  codex: string;
  gemini: string;
  vscode: string;
}

/** Checks the server and returns its URL as a string. Throws on anything unsafe to hand out. */
function checkServer({ name, url }: McpServer): string {
  if (typeof name !== "string" || !name.trim()) throw new TypeError("MCP server name is required");
  if (name.length > 100) throw new TypeError("MCP server name is too long");
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new TypeError("MCP server name has control characters");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TypeError("MCP server url is not a valid URL");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new TypeError("MCP server url must use https");
  }
  if (parsed.username || parsed.password) throw new TypeError("MCP server url must not hold credentials");
  return parsed.href;
}

/** A short id for config files and CLIs: "PeakMV Ads" becomes "peakmv-ads". */
export function mcpServerId(name: string): string {
  const id = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return id || "mcp";
}

function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Quotes a shell argument only when it needs it. */
function shellArg(value: string): string {
  return /^[A-Za-z0-9_./:@%+=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Opens Claude's "Add custom connector" dialog with the name and URL filled in. */
export function claudeConnectorLink(server: McpServer): string {
  const url = checkServer(server);
  const query = new URLSearchParams({
    modal: "add-custom-connector",
    connectorName: server.name.trim(),
    connectorUrl: url,
  });
  return `https://claude.ai/customize/connectors?${query.toString().replace(/\+/g, "%20")}`;
}

/** Opens Cursor's MCP install prompt for a remote server. */
export function cursorInstallLink(server: McpServer): string {
  const url = checkServer(server);
  const query = new URLSearchParams({
    name: mcpServerId(server.name),
    config: base64(JSON.stringify({ url })),
  });
  return `cursor://anysphere.cursor-deeplink/mcp/install?${query}`;
}

/** The server entry VS Code expects, shared by its install link and `code --add-mcp`. */
function vscodeConfig(server: McpServer): string {
  const url = checkServer(server);
  return JSON.stringify({ name: mcpServerId(server.name), type: "http", url });
}

/** Opens VS Code's MCP install prompt for a remote HTTP server. */
export function vscodeInstallLink(server: McpServer): string {
  return `vscode:mcp/install?${encodeURIComponent(vscodeConfig(server))}`;
}

/** All three install links at once. */
export function mcpInstallLinks(server: McpServer): McpInstallLinks {
  return {
    claude: claudeConnectorLink(server),
    cursor: cursorInstallLink(server),
    vscode: vscodeInstallLink(server),
  };
}

/** One-line commands for coding agents and terminals. */
export function mcpInstallCommands(server: McpServer): McpInstallCommands {
  const url = shellArg(checkServer(server));
  const id = mcpServerId(server.name);
  return {
    claudeCode: `claude mcp add --transport http ${id} ${url}`,
    codex: `codex mcp add ${id} --url ${url}`,
    gemini: `gemini mcp add --transport http ${id} ${url}`,
    vscode: `code --add-mcp ${shellArg(vscodeConfig(server))}`,
  };
}
