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
        <h1>Try it with your agent</h1>
        <p className="muted">
          Your agent makes its own restricted account and does a small test task. You don&apos;t log in.
        </p>
        {configured ? (
          <AgentButton prompt={demoPrompt(publicOrigin())} />
        ) : (
          <>
            <div className="notice" role="status">
              <b>The live demo isn&apos;t set up on this server.</b>
              <p>You can run it on your computer with no account or database.</p>
            </div>
            <a className="button primary" href="https://github.com/canteio/cante#try-it">Get the code</a>
          </>
        )}
        {configured && (
          <nav aria-label="For agents">
            <a href="/auth.md">auth.md</a>
            <a href="/llms.txt">llms.txt</a>
            <a href="/openapi.json">OpenAPI</a>
          </nav>
        )}
      </main>
      <a className="back-link muted" href="/">Back to Cante</a>
    </div>
  );
}
