"use server";

// Next.js rejects cross-origin Server Action posts, which covers CSRF here.
import { redirect } from "next/navigation";
import { cante } from "../../lib/cante";
import { currentHuman, signInDemoHuman } from "../../lib/human";

const again = (ticket: string) => `/consent?request=${encodeURIComponent(ticket)}`;

export async function signIn(form: FormData) {
  await signInDemoHuman();
  redirect(again(String(form.get("request") ?? "")));
}

export async function decide(form: FormData) {
  const ticket = String(form.get("request") ?? "");
  const person = await currentHuman();
  if (!person) redirect(again(ticket));
  const target = await cante.decideAuthorization(ticket, person, form.get("decision") === "approve");
  // Back to the app that asked, with a code or with access_denied.
  redirect(target ?? "/consent?expired=1");
}
