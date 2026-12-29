import { AgentButton } from "../agent-button";
import { Brand } from "../brand";
import { demoPrompt } from "../demo-prompts";
import { demoConfigured, publicOrigin } from "../../lib/cante";

export const dynamic = "force-dynamic";

export default function Login() {
  const configured = demoConfigured();
  return (
    <div className="auth-shell">
      <Brand />
      <main className="auth-card">
        <span className="eyebrow"><i /> AGENT SANDBOX</span>
        <h1>Try it with your agent.</h1>
        <p>Your agent can register its own restricted account and complete a harmless sample task, without your personal login.</p>
        {configured ? <AgentButton prompt={demoPrompt(publicOrigin())} /> : (
          <div className="notice" role="status"><b>Local demo available</b><p>The hosted sandbox isn't configured on this deployment. Run it locally without a Cante account or Supabase.</p></div>
        )}
        {!configured && <a className="site-button primary-link full-width" href="https://github.com/canteio/cante#try-it">Run the demo <span aria-hidden="true">↗</span></a>}
        {!configured && <a className="site-button secondary-link full-width" href="https://github.com/canteio/cante/blob/main/docs/deploy.md">Hosted demo setup</a>}
        <p className="subtle auth-note">This sandbox uses fixture data and no paid generation. It does not sign you into a browser or grant elevated permissions.</p>
        {configured && <nav aria-label="Agent discovery">
          <a href="/auth.md">auth.md</a><a href="/llms.txt">llms.txt</a><a href="/openapi.json">OpenAPI</a>
        </nav>}
      </main>
      <a className="subtle back-link" href="/">← Back to Cante</a>
    </div>
  );
}
