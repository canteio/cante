/**
 * A stand-in for your app's real human login, so the approval page can be tried.
 * It lets anyone in, so it only works on your own machine.
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { demoLoginConfigured } from "./cante";

const shared = globalThis as { humanKey?: Buffer };
const key = (shared.humanKey ??= randomBytes(32));
const mac = (id: string) => createHmac("sha256", key).update(id).digest("base64url");

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The setup has to allow it, and this request has to be addressed to this machine. */
export async function demoLoginAllowed(): Promise<boolean> {
  if (!demoLoginConfigured()) return false;
  const host = (await headers()).get("host") ?? "";
  return loopback.has(host.replace(/:\d+$/, "").toLowerCase());
}

export async function currentHuman(): Promise<string | null> {
  if (!(await demoLoginAllowed())) return null;
  const [id, signature] = (await cookies()).get("demo_human")?.value.split(".") ?? [];
  if (!id || !signature) return null;
  const expected = Buffer.from(mac(id));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

export async function signInDemoHuman(): Promise<void> {
  if (!(await demoLoginAllowed())) throw new Error("demo login is for localhost only");
  const id = `human_${randomUUID()}`;
  (await cookies()).set("demo_human", `${id}.${mac(id)}`, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
  });
}
