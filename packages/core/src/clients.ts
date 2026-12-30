import { BlockList, isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { lookup as dnsLookup } from "node:dns";
import {
  calculateJwkThumbprint,
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
  type JSONWebKeySet,
  type JWK,
} from "jose";

/**
 * Fetches a JSON document an agent pointed us at (client metadata, a JWKS).
 * Must refuse redirects and private addresses. Injectable for tests.
 */
export type FetchJson = (url: string) => Promise<unknown>;

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(net, bits, "ipv4");
// 6to4 (2002::/16) and Teredo (2001::/32) can carry any IPv4 address, private ones included.
for (const [net, bits] of [
  ["::", 127], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16],
  ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return isPublicAddress(mapped);
  const family = isIP(address);
  if (!family) return false;
  return !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

const MAX_BYTES = 64 * 1024;
const DEADLINE_MS = 5000;

/**
 * The default fetcher: HTTPS on port 443 only, no redirects, public addresses only (checked on the
 * address actually connected to), 5 seconds in total and 64 KB at most.
 */
export const safeFetchJson: FetchJson = (target) =>
  new Promise((resolve, reject) => {
    const url = new URL(target);
    if (url.protocol !== "https:" || url.port !== "" || isIP(url.hostname.replace(/^\[|\]$/g, ""))) {
      return reject(new Error("only https URLs with a host name and the default port"));
    }
    // A slow server can't hold the request open by sending a byte at a time.
    const deadline = setTimeout(() => req.destroy(new Error("timed out")), DEADLINE_MS);
    const req = httpsRequest(
      url,
      {
        method: "GET",
        headers: { accept: "application/json" },
        timeout: 5000,
        // Node may ask for every address (to try IPv4 and IPv6). Each one must be public.
        lookup(hostname, options, callback) {
          dnsLookup(hostname, { ...options, all: true }, (error, found) => {
            if (error) return callback(error, "", 4);
            if (!found.length || found.some((a) => !isPublicAddress(a.address))) {
              return callback(new Error("refusing a private address"), "", 4);
            }
            if (options.all) return (callback as unknown as (e: null, a: typeof found) => void)(null, found);
            callback(null, found[0]!.address, found[0]!.family);
          });
        },
      },
      (res) => {
        res.on("error", reject);
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`status ${res.statusCode}`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            req.destroy();
            reject(new Error("document too large"));
          } else chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            reject(new Error("not JSON"));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("close", () => clearTimeout(deadline));
    req.on("error", reject);
    req.end();
  });

/** A short cache in front of the fetcher, so one agent can't make us fetch on every request. */
export function cachedFetch(fetchJson: FetchJson, now: () => number, ttlMs = 5 * 60 * 1000): FetchJson {
  const cache = new Map<string, { at: number; value: Promise<unknown> }>();
  return (url) => {
    const hit = cache.get(url);
    if (hit && now() - hit.at < ttlMs) return hit.value;
    if (cache.size >= 500) cache.delete(cache.keys().next().value!);
    const value = fetchJson(url);
    cache.set(url, { at: now(), value });
    value.catch(() => cache.delete(url));
    return value;
  };
}

/** An https URL with a path, no credentials, query fragment or dot segments (CIMD section 3). */
export function isClientIdUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.href === value &&
    url.pathname !== "/" &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    !/\/\.\.?(\/|$)/.test(value.slice(url.origin.length))
  );
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Redirect URIs must be https or http on loopback (MCP communication security). */
export function isAllowedRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.hash) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname));
  } catch {
    return false;
  }
}

/** Exact match, except a loopback redirect may use any port (OAuth 2.1 section 8.4.2). */
export function redirectMatches(registered: string[], presented: string): boolean {
  if (registered.includes(presented)) return true;
  let p: URL;
  try {
    p = new URL(presented);
  } catch {
    return false;
  }
  if (p.protocol !== "http:" || !LOOPBACK.has(p.hostname)) return false;
  return registered.some((r) => {
    const u = new URL(r);
    if (u.protocol !== "http:" || u.hostname !== p.hostname) return false;
    u.port = p.port;
    return u.href === p.href;
  });
}

export interface ClientInfo {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  authMethod: "none" | "private_key_jwt";
  jwksUri?: string;
  jwks?: JSONWebKeySet;
}

/** Fetch and check a Client ID Metadata Document. Throws on anything off. */
export async function resolveClientMetadata(clientId: string, fetchJson: FetchJson): Promise<ClientInfo> {
  if (!isClientIdUrl(clientId)) throw new Error("client_id is not a valid metadata URL");
  const doc = (await fetchOrFail(fetchJson, clientId, "metadata")) as Record<string, unknown> | null;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("metadata is not an object");
  if (doc.client_id !== clientId) throw new Error("metadata client_id does not match its URL");
  if ("client_secret" in doc || "client_secret_expires_at" in doc) throw new Error("metadata holds a secret");
  if (typeof doc.client_name !== "string" || !doc.client_name.trim()) throw new Error("client_name is required");
  const redirects = doc.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || !redirects.every((r) => typeof r === "string" && isAllowedRedirect(r))) {
    throw new Error("redirect_uris must be https or loopback URLs");
  }
  const method = doc.token_endpoint_auth_method ?? "none";
  if (method !== "none" && method !== "private_key_jwt") throw new Error("unsupported token_endpoint_auth_method");
  const info: ClientInfo = {
    clientId,
    clientName: doc.client_name.trim().slice(0, 100),
    redirectUris: redirects as string[],
    authMethod: method,
  };
  if (typeof doc.jwks_uri === "string") {
    if (!sameHttpsHost(doc.jwks_uri, clientId)) throw new Error("jwks_uri must be https on the client_id host");
    info.jwksUri = doc.jwks_uri;
  } else if (doc.jwks && typeof doc.jwks === "object") {
    info.jwks = doc.jwks as JSONWebKeySet;
  }
  if (method === "private_key_jwt" && !info.jwksUri && !info.jwks) throw new Error("private_key_jwt needs keys");
  return info;
}

/** The fetch error itself stays here: it could tell a caller about networks it can't see. */
async function fetchOrFail(fetchJson: FetchJson, url: string, what: string): Promise<unknown> {
  try {
    return await fetchJson(url);
  } catch {
    throw new Error(`could not fetch the ${what} document`);
  }
}

function sameHttpsHost(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    return x.protocol === "https:" && x.host === new URL(b).host;
  } catch {
    return false;
  }
}

async function clientKeys(client: ClientInfo, fetchJson: FetchJson) {
  const set = client.jwks ?? (client.jwksUri ? ((await fetchOrFail(fetchJson, client.jwksUri, "jwks")) as JSONWebKeySet) : null);
  if (!set || !Array.isArray(set.keys)) throw new Error("no client keys");
  // Public keys only.
  if (set.keys.some((k) => "d" in k || k.kty === "oct")) throw new Error("client keys must be public");
  return createLocalJWKSet(set);
}

const CLIENT_ALGS = ["ES256", "PS384"];

/** RFC 7523 client authentication, audience pinned to the issuer only. Returns the jti. */
export async function verifyClientAssertion(
  assertion: string,
  client: ClientInfo,
  issuer: string,
  fetchJson: FetchJson,
  now: number,
): Promise<string> {
  const { payload } = await jwtVerify(assertion, await clientKeys(client, fetchJson), {
    algorithms: CLIENT_ALGS,
    issuer: client.clientId,
    subject: client.clientId,
    audience: issuer,
    requiredClaims: ["iat", "exp", "jti"],
    currentDate: new Date(now),
    maxTokenAge: "5m",
  });
  // Poppy 1.0 section 4.1: aud is the issuer as a single string, and exp at most 5 minutes after iat.
  if (typeof payload.aud !== "string") throw new Error("aud must be the issuer, as a single string");
  if (payload.exp! - payload.iat! > 300) throw new Error("the assertion lasts over 5 minutes");
  return payload.jti!;
}

export interface PoppySession {
  clientId: string;
  sid: string;
  sub: string;
  agentId?: string;
  jti: string;
  ath?: string;
}

export class PoppyError extends Error {
  constructor(readonly code: "invalid_session" | "version_unsupported", message: string) {
    super(message);
  }
}

const SESSION_TYP = "poppy-session+jwt";
const DELEGATION_TYP = "poppy-delegation+jwt";

/**
 * Check a Poppy 1.0 Session JWT and the delegation inside it (spec 5.2, 5.3).
 * `htu` is the request URL as the agent saw it, without query or fragment.
 */
export async function verifyPoppySession(
  jwt: string,
  expect: { audience: string; htm: string; htu: string },
  fetchJson: FetchJson,
  now: number,
): Promise<PoppySession> {
  const bad = (why: string) => new PoppyError("invalid_session", why);
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(jwt);
  } catch {
    throw bad("not a JWT");
  }
  if (header.typ !== SESSION_TYP || header.alg !== "ES256" || typeof header.kid !== "string") {
    throw bad("wrong session header");
  }
  const delegation = header.poppy_dlg;
  if (typeof delegation !== "string") throw bad("missing delegation");

  let unverified: ReturnType<typeof decodeJwt>;
  let dlgHeader: ReturnType<typeof decodeProtectedHeader>;
  try {
    unverified = decodeJwt(delegation);
    dlgHeader = decodeProtectedHeader(delegation);
  } catch {
    throw bad("delegation is not a JWT");
  }
  const clientId = unverified.iss;
  if (dlgHeader.typ !== DELEGATION_TYP || typeof dlgHeader.kid !== "string") throw bad("wrong delegation header");
  if (typeof clientId !== "string" || !isClientIdUrl(clientId)) throw bad("delegation iss is not a client_id URL");

  let client: ClientInfo;
  try {
    client = await resolveClientMetadata(clientId, fetchJson);
  } catch (error) {
    throw bad(`client metadata: ${(error as Error).message}`);
  }
  let cnf: JWK;
  try {
    const { payload } = await jwtVerify(delegation, await clientKeys(client, fetchJson), {
      algorithms: CLIENT_ALGS,
      typ: DELEGATION_TYP,
      issuer: clientId,
      requiredClaims: ["iat", "exp", "jti", "cnf"],
      currentDate: new Date(now),
    });
    if (payload.iat! > now / 1000 + 60) throw new Error("delegation iat is in the future");
    if (payload.exp! - payload.iat! > 24 * 3600) throw new Error("delegation lasts over 24 hours");
    cnf = (payload.cnf as { jwk?: JWK } | undefined)?.jwk as JWK;
    if (!cnf || cnf.kty !== "EC" || cnf.crv !== "P-256" || "d" in cnf) throw new Error("cnf.jwk must be a P-256 public key");
  } catch (error) {
    throw bad(`delegation: ${(error as Error).message}`);
  }
  if ((await calculateJwkThumbprint(cnf)) !== header.kid) throw bad("kid is not the delegated key");

  let claims: Record<string, unknown>;
  try {
    ({ payload: claims } = await jwtVerify(jwt, await importJWK(cnf, "ES256"), {
      algorithms: ["ES256"],
      typ: SESSION_TYP,
      issuer: clientId,
      requiredClaims: ["iat", "jti", "sid", "sub", "htm", "htu"],
      currentDate: new Date(now),
    }));
  } catch (error) {
    throw bad(`session: ${(error as Error).message}`);
  }
  if (claims.aud !== expect.audience) throw bad("aud must be exactly this service");
  if (claims.htm !== expect.htm || claims.htu !== expect.htu) throw bad("htm or htu does not match this request");
  if (Math.abs(now / 1000 - (claims.iat as number)) > 60) throw bad("iat is not recent");
  for (const name of ["sid", "sub", "jti"] as const) {
    if (typeof claims[name] !== "string" || !claims[name]) throw bad(`${name} must be a string`);
  }
  return {
    clientId,
    sid: claims.sid as string,
    sub: claims.sub as string,
    jti: claims.jti as string,
    ...(typeof claims.agent_id === "string" && { agentId: claims.agent_id }),
    ...(typeof claims.ath === "string" && { ath: claims.ath }),
  };
}
