"use server";

// Next.js rejects cross-origin Server Action posts, which covers CSRF here.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cante } from "../../lib/cante";
import { currentHuman, signInDemoHuman } from "../../lib/human";

const digits = (value: FormDataEntryValue | null) => String(value ?? "").replace(/\D/g, "").slice(0, 6);
const back = (code: string) => (code ? `/claim?code=${code}` : "/claim");

export async function signIn(form: FormData) {
  await signInDemoHuman();
  redirect(back(digits(form.get("code"))));
}

// Only this form post approves. Opening the link just shows the code to check.
export async function decide(form: FormData) {
  const code = digits(form.get("code"));
  const person = await currentHuman();
  if (!person) redirect(back(code));
  const approve = form.get("decision") === "approve";
  const done = await cante.decideClaim(code, person, approve);
  redirect(`/claim?result=${done ? (approve ? "approved" : "declined") : "invalid"}`);
}

export async function revoke(form: FormData) {
  const person = await currentHuman();
  if (person) await cante.revokeOwnedAgent(person, String(form.get("accountId")));
  revalidatePath("/claim");
}

export async function review(form: FormData) {
  redirect(back(digits(form.get("code"))));
}
