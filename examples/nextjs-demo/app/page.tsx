import { CopyPrompt } from "./agent-button";
import { installPrompt } from "./demo-prompts";

import { Brand } from "./brand";

export default function Home() {
  return (
    <div className="site-shell">
      <header className="site-header">
        <Brand />
        <nav aria-label="Main navigation">
          <a href="https://github.com/canteio/cante/tree/main/docs">Docs</a>
          <a href="https://github.com/canteio/cante">GitHub <span aria-hidden="true">↗</span></a>
          <a className="site-button small-button" href="/login">Try it <span aria-hidden="true">→</span></a>
        </nav>
      </header>
      <main className="site-main">
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow"><i /> MIT licensed <span className="eyebrow-separator" /> EARLY PREVIEW</span>
            <h1>The front door<br className="desktop-break" /> for <em>AI agents.</em></h1>
            <p className="lead">Let AI agents sign up for your app, get their own limited credentials and do useful work without asking a person to create an account.</p>
            <div className="hero-actions">
              <a className="site-button primary-link" href="/login">Try it with your agent <span aria-hidden="true">→</span></a>
              <a className="site-button secondary-link" href="#developers">Add to your app</a>
            </div>
            <p className="subtle">No Cante account. No mandatory cloud or database provider.</p>
          </div>
          <aside className="flow" aria-label="Illustration of agent registration">
            <div className="flow-header"><span className="mono">AGENT FLOW</span><span className="flow-tag">Illustrative</span></div>
            <div className="flow-body">
              <div className="flow-row"><span className="step">01</span><div><b>Discover</b><p>Agent reads your app&apos;s <code>/auth.md</code>.</p></div><span className="flow-mark" aria-hidden="true">↗</span></div>
              <div className="flow-row"><span className="step">02</span><div><b>Register</b><p>Receives a restricted account.</p></div><span className="flow-mark" aria-hidden="true">+</span></div>
              <div className="flow-row"><span className="step">03</span><div><b>Act</b><p>Uses approved, scoped capabilities.</p></div><span className="flow-mark" aria-hidden="true">→</span></div>
              <div className="flow-output"><span className="output-dot" /><code>scope: product:read</code><span className="flow-footnote">Guest access</span></div>
            </div>
            <div className="flow-footer"><span>01 URL</span><span className="flow-line" /><span>01 task</span></div>
          </aside>
        </section>
        <div className="principles" aria-label="Cante principles">
          <div><span className="principle-icon" aria-hidden="true">↳</span><b>Bring your own backend</b><p>Runs inside your app and works with your existing data and auth.</p></div>
          <div><span className="principle-icon" aria-hidden="true">{"{ }"}</span><b>Open standards</b><p>Experimental auth.md registration and OAuth, not another proprietary protocol.</p></div>
          <div><span className="principle-icon" aria-hidden="true">⊙</span><b>Limited by design</b><p>Scopes, quotas and revocation are enforced on your server.</p></div>
        </div>
        <section id="developers" className="developer-section">
          <div>
            <span className="section-label mono">FOR DEVELOPERS</span>
            <h2>One integration.<br /> Your existing app.</h2>
            <p className="lead small-lead">Keep your human login and existing backend. Add a separate guest-agent door for the capabilities you choose.</p>
            <a className="text-link" href="https://github.com/canteio/cante/blob/main/docs/integration.md">Read the integration guide <span aria-hidden="true">↗</span></a>
          </div>
          <div className="prompt-card">
            <div className="prompt-heading"><span className="mono">ADD CANTE TO YOUR APP</span><span className="prompt-status">For your coding agent</span></div>
            <CopyPrompt prompt={installPrompt} />
            <p className="subtle">Early developer preview. Packages aren&apos;t published to npm yet.</p>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <Brand />
        <span className="subtle">Built for the agentic web. Open source under MIT.</span>
        <a href="https://github.com/canteio/cante">GitHub ↗</a>
      </footer>
    </div>
  );
}
