import { AgentButton } from "../agent-button";
import { demoPrompt } from "../demo-prompts";
import { demoConfigured, publicOrigin } from "../../lib/cante";

export const dynamic = "force-dynamic";

export default function Login() {
  const configured = demoConfigured();
  return (
    <main>
      <a className="logo" href="/">cante</a>
      <h1>Try agent login</h1>
      <p className="muted">Your agent can create its own restricted account and try a sandbox task. No personal login needed.</p>
      {configured ? <AgentButton prompt={demoPrompt(publicOrigin())} /> : (
        <p role="status">The hosted sandbox is not configured on this deployment. <a href="https://github.com/canteio/cante/blob/main/docs/deploy.md">Run the demo locally</a>.</p>
      )}
      <p className="muted small">This sandbox uses fixture data and no paid generation. It does not sign the human into a browser or grant elevated permissions.</p>
      {configured && <nav aria-label="Agent discovery">
        <a href="/auth.md">auth.md</a><a href="/llms.txt">llms.txt</a><a href="/openapi.json">OpenAPI</a>
      </nav>}
    </main>
  );
}
