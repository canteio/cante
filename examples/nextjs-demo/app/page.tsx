import { CopyPrompt } from "./agent-button";
import { installPrompt } from "./demo-prompts";

export default function Home() {
  return (
    <div className="site-shell">
      <header className="site-header">
        <a className="logo" href="/">cante</a>
        <nav aria-label="Main navigation">
          <a href="https://github.com/canteio/cante">GitHub</a>
          <a href="https://github.com/canteio/cante/tree/main/docs">Docs</a>
          <a className="site-button" href="/login">Log in</a>
        </nav>
      </header>
      <main className="site-main">
        <h1>Let AI agents sign up for your app.</h1>
        <p className="lead">Give AI agents their own limited accounts, without asking people for an email,
          password or API key. When a real app needs more permissions, the user approves them.</p>
        <a className="site-button primary-link" href="/login">Try it with your agent</a>
        <ul className="points">
          <li><b>Bring your own backend.</b> Runs in your app with your existing auth and data. No Cante account or hosted dependency.</li>
          <li><b>Built on open standards.</b> Experimental auth.md registration and OAuth.</li>
          <li><b>Limited by design.</b> Scopes, quotas and revocation on the server.</li>
        </ul>
      </main>
      <footer className="site-footer">
        <p><b>Developers: add Cante to your app</b></p>
        <CopyPrompt prompt={installPrompt} />
        <p className="muted small">Early developer preview. Nothing is published to npm yet; see the repository for local integration.</p>
      </footer>
    </div>
  );
}
