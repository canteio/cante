# For agent builders: sign in to apps that use Cante

Any app with Cante serves `/auth.md`, which tells an agent how to sign up in plain words, so an
agent with HTTP access can follow it with no code from us. If you're writing the agent in
TypeScript, `@canteio/core/client` does the same steps for you.

```ts
import { connect } from "@canteio/core/client";

const session = await connect("https://notes.example.com");
console.log(session.scopes); // what this app gives a new agent, e.g. ["notes:read"]

const response = await session.fetch("/api/notes"); // key attached and renewed for you
```

## Keep the credential

`session.credential` is the agent's account. Save it somewhere protected (never in logs, prompts
or chat history) and pass it back next time, so the agent stays the same account instead of
signing up again:

```ts
const session = await connect("https://notes.example.com", savedCredential);
```

If `session.fetch` still returns 401, the account is gone (signed out, revoked or expired).
Connect again without the saved credential to start over.

## Ask a person for more access

Some apps let a signed-in person approve an agent for more scopes. Show them the link and the
code, then wait:

```ts
const approval = await session.requestApproval();
tell(user, `Open ${approval.verificationUri} and check it shows ${approval.userCode}`);
await approval.wait(); // resolves when they tap Approve, throws if they decline
console.log(session.scopes); // now includes what they approved
```

Opening the link never approves anything by itself. The person has to sign in and tap Approve.

## Sign out

```ts
await session.signOut(); // the saved credential stops working
```

## What the client refuses

- Plain `http` for anything except localhost.
- Any endpoint in the discovery documents that points to another origin, and any redirect. A
  document can't send your credential somewhere else.
- `session.fetch` to another origin.
- A saved credential from a different origin.

MCP clients sign in with standard OAuth instead (see [protocol.md](protocol.md)), so they don't
need this client.
