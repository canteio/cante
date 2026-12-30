import { cante } from "../../lib/cante";
import { currentHuman, demoLoginAllowed } from "../../lib/human";
import { typedCode } from "../../lib/typed-code";
import { decide, review, revoke, signIn } from "./actions";

export const dynamic = "force-dynamic";

const messages: Record<string, string> = {
  approved: "Approved. Your agent can continue.",
  declined: "Declined. The agent got nothing extra.",
  invalid: "That code is wrong, used or expired. Ask your agent for a new one.",
};

export default async function Claim({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; result?: string }>;
}) {
  const person = await currentHuman();
  if (!person) {
    return (
      <main>
        <h1>Approve an agent</h1>
        {(await demoLoginAllowed()) ? (
          <form action={signIn}>
            <p className="muted">Sign in first. This demo login stands in for your real one.</p>
            <button className="primary">Continue as demo human</button>
          </form>
        ) : (
          <p className="muted">Connect your app&apos;s own login here.</p>
        )}
      </main>
    );
  }

  const { step, result } = await searchParams;
  // Only our own form sets this cookie, so a shared link can't arrive with a code already in.
  const code = step === "review" ? await typedCode("claim_code") : "";
  const pending = code ? await cante.lookupClaim(code, person) : null;
  const agents = await cante.listAgents(person);
  const message = result ? messages[result] : code && !pending ? messages.invalid : null;

  return (
    <main>
      <h1>Approve an agent</h1>
      {message && <p role="status">{message}</p>}

      {pending ? (
        <form action={decide}>
          <p>This agent will act for you and can:</p>
          <ul>
            {Object.values(pending.scopes).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="muted small">Only approve if you asked your own agent to do this.</p>
          <button className="primary" name="decision" value="approve">
            Approve
          </button>
          <button name="decision" value="decline">
            Decline
          </button>
        </form>
      ) : (
        <form action={review}>
          <label htmlFor="code">Code from your agent</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="off" maxLength={7} required />
          <button className="primary">Continue</button>
        </form>
      )}

      {agents.length > 0 && (
        <section>
          <h2>Your agents</h2>
          {agents.map((agent) => (
            <form action={revoke} key={agent.accountId}>
              <input type="hidden" name="accountId" value={agent.accountId} />
              <span>{agent.accountId.slice(0, 14)}</span>
              <button>Revoke</button>
            </form>
          ))}
        </section>
      )}
    </main>
  );
}
