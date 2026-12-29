/**
 * A stand-in for your app's real human login, so the approval page can be tried.
 * It lets anyone in, so it works on localhost only.
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { publicOrigin } from "./cante";

const shared = globalThis as { humanKey?: Buffer };
const key = (shared.humanKey ??= randomBytes(32));
const mac = (id: string) => createHmac("sha256", key).update(id).digest("base64url");

export const demoLoginAllowed = () => !process.env.VERCEL && new URL(publicOrigin()).hostname === "localhost";

export async function currentHuman(): Promise<string | null> {
  if (!demoLoginAllowed()) return null;
  const [id, signature] = (await cookies()).get("demo_human")?.value.split(".") ?? [];
  if (!id || !signature) return null;
  const expected = Buffer.from(mac(id));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

export async function signInDemoHuman(): Promise<void> {
  if (!demoLoginAllowed()) throw new Error("demo login is for localhost only");
  const id = `human_${randomUUID()}`;
  (await cookies()).set("demo_human", `${id}.${mac(id)}`, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
  });
}
