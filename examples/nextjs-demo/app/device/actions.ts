"use server";

// Next.js rejects cross-origin Server Action posts, which covers CSRF here.
import { redirect } from "next/navigation";
import { cante } from "../../lib/cante";
import { currentHuman, signInDemoHuman } from "../../lib/human";

const letters = (value: FormDataEntryValue | null) =>
  String(value ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8);
const back = (code: string) => (code ? `/device?code=${code.slice(0, 4)}-${code.slice(4)}` : "/device");

export async function signIn(form: FormData) {
  await signInDemoHuman();
  redirect(back(letters(form.get("code"))));
}

export async function review(form: FormData) {
  redirect(back(letters(form.get("code"))));
}

// Only this form post approves. Opening the link just shows the code to check.
export async function decide(form: FormData) {
  const code = letters(form.get("code"));
  const person = await currentHuman();
  if (!person) redirect(back(code));
  const approve = form.get("decision") === "approve";
  const done = await cante.decideDevice(code, person, approve);
  redirect(`/device?result=${done ? (approve ? "approved" : "declined") : "invalid"}`);
}
