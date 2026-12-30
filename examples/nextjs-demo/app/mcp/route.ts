import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Agent } from "@canteio/core";
import { z } from "zod";
import { cante } from "../../lib/cante";
import { createPreview, getPreview, product } from "../../lib/previews";

const reply = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  isError,
});

/** Signed out: product info only. With an agent token: that agent's sandbox too. */
function server(agent: Agent | null) {
  const mcp = new McpServer({ name: "cante-demo", version: "0.1.0" });
  mcp.registerTool(
    "get_product",
    { description: `Features and pricing. To create previews, register first: ${cante.origin}/auth.md` },
    async () => reply(product),
  );
  if (agent?.scopes.includes("sandbox:preview")) {
    mcp.registerTool(
      "create_preview",
      { description: "Create a sandbox preview.", inputSchema: { prompt: z.string().min(1).max(500) } },
      async ({ prompt }) => {
        const preview = await createPreview(agent, prompt);
        return preview ? reply(preview) : reply({ error: "preview_quota_reached" }, true);
      },
    );
    mcp.registerTool(
      "get_preview",
      { description: "Read one of your own previews.", inputSchema: { id: z.string() } },
      async ({ id }) => {
        const preview = await getPreview(agent, id);
        return preview ? reply(preview) : reply({ error: "not_found" }, true);
      },
    );
  }
  return mcp;
}

// Stateless: one server per request, no MCP session to hijack.
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? Infinity) > 8192) {
    return Response.json({ error: "payload_too_large" }, { status: 413 });
  }
  let agent: Agent | null = null;
  if (request.headers.has("authorization")) {
    const auth = await cante.authorize(request, "product:read");
    if (!auth.ok) return auth.response;
    agent = auth.agent;
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server(agent).connect(transport);
  return transport.handleRequest(request);
}
