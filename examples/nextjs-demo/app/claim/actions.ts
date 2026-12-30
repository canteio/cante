"use server";

// Next.js rejects cross-origin Server Action posts, which covers CSRF here.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cante } from "../../lib/cante";
import { currentHuman, signInDemoHuman } from "../../lib/human";
import { forgetCode, rememberCode, typedCode } from "../../lib/typed-code";

export async function signIn() {
  await signInDemoHuman();
  redirect("/claim");
}

export async function decide(form: FormData) {
  const person = await currentHuman();
  if (!person) redirect("/claim");
  const approve = form.get("decision") === "approve";
  const done = await cante.decideClaim(await typedCode("claim_code"), person, approve);
  await forgetCode("claim_code");
  redirect(`/claim?result=${done ? (approve ? "approved" : "declined") : "invalid"}`);
}

export async function revoke(form: FormData) {
  const person = await currentHuman();
  if (person) await cante.revokeOwnedAgent(person, String(form.get("accountId")));
  revalidatePath("/claim");
}

export async function review(form: FormData) {
  const code = String(form.get("code")).replace(/\D/g, "").slice(0, 6);
  await rememberCode("claim_code", code);
  redirect("/claim?step=review");
}
