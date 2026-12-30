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

MIT
