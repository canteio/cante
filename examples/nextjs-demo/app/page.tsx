import { CopyPrompt } from "./agent-button";
import { Brand } from "./brand";
import { installPrompt } from "./demo-prompts";

const repo = "https://github.com/canteio/cante";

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
            Cante is an open-source library you add to your app. An AI agent can then make its own account
            with limited permissions, without a person filling in a signup form.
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

        <section id="add">
          <h2>Add Cante to your app</h2>
          <p>Paste this into your coding agent, like Claude Code or Cursor:</p>
          <CopyPrompt prompt={installPrompt} />
          <p className="muted">
            The packages aren&apos;t on npm yet, so for now it works from GitHub.{" "}
            <a href={`${repo}/blob/main/docs/integration.md`}>Read the guide</a>.
          </p>
        </section>

        <section>
          <h2>Good to know</h2>
          <ul className="facts">
            <li>It runs inside your app. No Cante account, no Cante servers.</li>
            <li>You keep your own login and database. Agents get a separate door.</li>
            <li>Built on auth.md and OAuth, not a new protocol.</li>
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
