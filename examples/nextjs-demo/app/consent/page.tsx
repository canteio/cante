import { cante } from "../../lib/cante";
import { currentHuman, demoLoginAllowed } from "../../lib/human";
import { decide, signIn } from "./actions";

export const dynamic = "force-dynamic";

export default async function Consent({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>;
}) {
  const { request: ticket = "" } = await searchParams;
  const person = await currentHuman();
  if (!person) {
    return (
      <main>
        <h1>Connect an app</h1>
        {(await demoLoginAllowed()) ? (
          <form action={signIn}>
            <p className="muted">Sign in first. This demo login stands in for your real one.</p>
            <input type="hidden" name="request" value={ticket} />
            <button className="primary">Continue as demo human</button>
          </form>
        ) : (
          <p className="muted">Connect your app&apos;s own login here.</p>
        )}
      </main>
    );
  }

  const pending = ticket ? await cante.lookupAuthorization(ticket, person) : null;
  if (!pending) {
    return (
      <main>
        <h1>Connect an app</h1>
        <p>This request is wrong, used or expired. Start again from your app.</p>
      </main>
    );
  }

  return (
    <main>
      <h1>Connect an app</h1>
      <p>
        <strong>{pending.clientHost ?? "An app that didn't prove its website"}</strong> wants to use
        your account. It calls itself &ldquo;{pending.clientName}&rdquo;.
      </p>
      <p>It will be able to:</p>
      <ul>
        {Object.values(pending.scopes).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      <p className="muted small">After this you go back to {pending.redirectHost}.</p>
      {pending.localRedirect && (
        <p role="alert" className="small">
          The answer goes to a program on this computer. Only approve if you just started this from an
          app you trust.
        </p>
      )}
      <form action={decide}>
        <input type="hidden" name="request" value={ticket} />
        <button className="primary" name="decision" value="approve">
          Approve
        </button>
        <button name="decision" value="decline">
          Decline
        </button>
      </form>
    </main>
  );
}
