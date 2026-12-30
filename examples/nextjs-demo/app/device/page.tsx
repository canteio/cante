import { cante } from "../../lib/cante";
import { currentHuman, demoLoginAllowed } from "../../lib/human";
import { decide, review, signIn } from "./actions";

export const dynamic = "force-dynamic";

const messages: Record<string, string> = {
  approved: "Done. Go back to your agent, it will pick this up by itself.",
  declined: "Declined. The agent got nothing.",
  invalid: "That code is wrong, used or expired. Ask your agent for a new one.",
};

export default async function Device({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; result?: string }>;
}) {
  const { code = "", result } = await searchParams;
  const person = await currentHuman();
  if (!person) {
    return (
      <main>
        <h1>Sign in an agent</h1>
        {(await demoLoginAllowed()) ? (
          <form action={signIn}>
            <p className="muted">Sign in first. This demo login stands in for your real one.</p>
            <input type="hidden" name="code" value={code} />
            <button className="primary">Continue as demo human</button>
          </form>
        ) : (
          <p className="muted">Connect your app&apos;s own login here.</p>
        )}
      </main>
    );
  }

  const pending = code ? await cante.lookupDevice(code, person) : null;
  const message = result ? messages[result] : code && !pending ? messages.invalid : null;

  return (
    <main>
      <h1>Sign in an agent</h1>
      {message && <p role="status">{message}</p>}

      {pending ? (
        <form action={decide}>
          <p className="muted">Check your agent shows this same code:</p>
          <p className="code">{code.toUpperCase()}</p>
          <p>
            <strong>{pending.clientHost ?? "An app that didn't prove its website"}</strong> wants to
            sign in as you. It calls itself &ldquo;{pending.clientName}&rdquo;.
          </p>
          <p>It will be able to:</p>
          <ul>
            {Object.values(pending.scopes).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="muted small">Only approve if your own agent just showed you this code.</p>
          <input type="hidden" name="code" value={code} />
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
          <input id="code" name="code" autoComplete="off" autoCapitalize="characters" maxLength={9} required />
          <button className="primary">Continue</button>
        </form>
      )}
    </main>
  );
}
