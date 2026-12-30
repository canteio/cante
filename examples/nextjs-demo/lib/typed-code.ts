/**
 * Remembers the code a person just typed, between the form and the Approve screen.
 * It lives in a cookie only our own form can set, so a link can never arrive with a code filled in.
 */
import { cookies } from "next/headers";

export async function rememberCode(name: string, code: string) {
  (await cookies()).set(name, code, { httpOnly: true, sameSite: "strict", path: "/", maxAge: 600 });
}

export async function typedCode(name: string) {
  return (await cookies()).get(name)?.value ?? "";
}

export async function forgetCode(name: string) {
  (await cookies()).delete(name);
}
