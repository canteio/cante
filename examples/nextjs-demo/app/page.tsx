import { cante } from "../lib/cante";
import { AgentButton } from "./agent-button";

export const dynamic = "force-dynamic";

const links = [
  ["llms.txt", "/llms.txt"],
  ["auth.md", "/auth.md"],
  ["OAuth JSON", "/.well-known/oauth-authorization-server"],
  ["poppy.json", "/.well-known/poppy.json"],
  ["OpenAPI", "/openapi.json"],
] as const;

export default function Login() {
  return (
    <main>
      <h1>Sign in to Cante demo</h1>
      <p className="muted">People and AI agents use separate doors.</p>

      <AgentButton prompt={`Read ${cante.origin}/auth.md, create your own account and make a preview.`} />

      <div className="or">or</div>
      <button disabled>Continue with Google</button>
      <button disabled>Continue with email</button>
      <p className="muted small">Placeholders: your app keeps its own human login here.</p>

      <nav>
        {links.map(([label, href]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
        <span>MCP: /mcp</span>
      </nav>
    </main>
  );
}
