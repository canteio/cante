"use server";

// Next.js rejects cross-origin Server Action posts, which covers CSRF here.
import { redirect } from "next/navigation";
import { cante } from "../../lib/cante";
import { currentHuman, signInDemoHuman } from "../../lib/human";
import { forgetCode, rememberCode, typedCode } from "../../lib/typed-code";

const clean = (value: FormDataEntryValue | null) =>
  String(value ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8);

export async function signIn() {
  await signInDemoHuman();
  redirect("/device");
}

// The code goes through the form, never the link, so opening a link approves nothing.
export async function review(form: FormData) {
  const person = await currentHuman();
  if (!person) redirect("/device");
  const code = clean(form.get("code"));
  const pending = await cante.lookupDevice(code, person);
  if (!pending) redirect("/device?result=invalid");
  await rememberCode("device_code", code);
  redirect("/device");
}

export async function decide(form: FormData) {
  const person = await currentHuman();
  if (!person) redirect("/device");
  const approve = form.get("decision") === "approve";
  const done = await cante.decideDevice(await typedCode("device_code"), person, approve);
  await forgetCode("device_code");
  redirect(`/device?result=${done ? (approve ? "approved" : "declined") : "invalid"}`);
}
