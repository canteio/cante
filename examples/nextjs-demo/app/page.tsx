import { CopyPrompt } from "./agent-button";
import { Brand } from "./brand";
import { installPrompt } from "./demo-prompts";

const repo = "https://github.com/canteio/cante";

const snippet = `import { createCante, memoryStore } from "@canteio/core";
import { withAgent } from "@canteio/nextjs";

export const cante = createCante({
  origin: "https://yourapp.com",
  secret: process.env.CANTE_SECRET,
  store: memoryStore(),
  serviceName: "Your app",
  scopes: { "notes:read": "Read public notes." },
});

// app/api/notes/route.ts
export const GET = withAgent(cante, "notes:read", (request, agent) =>
  Response.json({ notes: [], agent: agent.accountId })
);`;

export default function Home() {
  return (
    <div className="site-shell">
      <header className="site-header">
        <Brand />
        <nav>
          <a href={`${repo}/tree/main/docs`}>Docs</a>
          <a href={repo}>GitHub</a>
          <a href="/login">Log in</a>
        </nav>
      </header>

      <main>
        <div className="hero">
          <h1>Let AI agents sign up for your app.</h1>
          <p className="lead">
            Cante is a free kit you install in your own app. AI agents can then make their own account with
            limited permissions, or sign in for a person, with no signup form. One install speaks auth.md, MCP
            and Poppy.
          </p>
          <div className="actions">
            <a className="button primary" href="/login">Try it with your agent</a>
            <a className="button" href="#add">Add it to your app</a>
          </div>
        </div>

        <section>
          <h2>How it works</h2>
          <ol className="steps">
            <li>Your app publishes a short file, <code>/auth.md</code>, that tells agents how to sign up.</li>
            <li>An agent reads it and gets its own account, limited to what you allow.</li>
            <li>If it needs more, a person approves it by typing a 6-digit code.</li>
          </ol>
        </section>

        <section>
          <h2>One install, three ways in</h2>
          <ul className="facts">
            <li><strong>auth.md:</strong> agents sign up on their own with a limited account.</li>
            <li><strong>MCP:</strong> clients like coding assistants sign in for a person with OAuth and a consent page.</li>
            <li><strong>Poppy:</strong> personal agents find your tools, and Cante checks their signed requests.</li>
          </ul>
          <p className="muted">
            All three are early and checked by hand against each spec, not certified.{" "}
            <a href={`${repo}/blob/main/docs/protocol.md`}>What works and what doesn&apos;t.</a>
          </p>
        </section>

        <section>
          <h2>What it looks like</h2>
          <p>One file sets it up. Then you wrap the routes agents are allowed to use:</p>
          <pre><code>{snippet}</code></pre>
        </section>

        <section>
          <h2>Why not just use WorkOS?</h2>
          <p>
            WorkOS wrote auth.md. If your app already runs on WorkOS, use theirs. Cante is for everyone else:
            it&apos;s free, it runs inside your own app, and it works next to whatever login you already have.
          </p>
        </section>

        <section id="add">
          <h2>Add Cante to your app</h2>
          <p>Paste this into your coding agent, like Claude Code or Cursor:</p>
          <CopyPrompt prompt={installPrompt} />
          <p className="muted">
            Your agent follows <a href={`${repo}/blob/main/docs/setup.md`}>the setup guide</a> and installs{" "}
            <a href="https://www.npmjs.com/package/@canteio/core">@canteio/core</a> from npm.
          </p>
        </section>

        <section>
          <h2>Good to know</h2>
          <ul className="facts">
            <li>It runs inside your app. No Cante account, no Cante servers.</li>
            <li>You keep your own login and database. Agents get a separate door.</li>
            <li>Built on auth.md, MCP and OAuth, not a new protocol.</li>
            <li>Free and open source under MIT. Early preview.</li>
          </ul>
        </section>
      </main>

      <footer className="site-footer">
        <span>Cante</span>
        <a href={repo}>GitHub</a>
        <a href={`${repo}/tree/main/docs`}>Docs</a>
        <a href={`${repo}/blob/main/LICENSE`}>MIT license</a>
      </footer>
    </div>
  );
}
