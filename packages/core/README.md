# @canteio/core

Let AI agents sign up for your app. An agent reads `/auth.md`, gets its own account with only the
scopes you allow, and a person can approve it later with one tap. MCP clients can also sign in
for a person with OAuth, and Poppy agents' signed requests can be checked. Early preview of the
anonymous flow in [auth.md](https://github.com/workos/auth.md), MCP authorization (2026-07-28) and
Poppy 1.0.

```sh
npm install @canteio/core
```

Setup steps: https://github.com/canteio/cante/blob/main/docs/setup.md

Building an agent? `import { connect } from "@canteio/core/client"`. See
https://github.com/canteio/cante/blob/main/docs/agents.md

Check a running app (from 0.3.0): `npx @canteio/core check http://localhost:3000 /api/notes`. It
signs up as a new agent, calls the route, signs out, and prints what passed, never the tokens.

Let people add your MCP server in one tap:

```ts
import { mcpInstallLinks, mcpInstallCommands } from "@canteio/core/install-links";

const server = { name: "Notes", url: "https://notes.example.com/mcp" };
mcpInstallLinks(server);    // { claude, cursor, vscode } links
mcpInstallCommands(server); // { claudeCode, codex, gemini, vscode } commands
```

Each link only fills in the app's own add screen. The person confirms there, then signs in
with OAuth as usual.

MIT
