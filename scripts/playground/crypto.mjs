// Browser stand-in for the few node:crypto calls @canteio/core makes.
// Only used to build the playground bundle, never shipped in the npm package.
import { sha256 } from "./sha256.mjs";

const enc = new TextEncoder();

function encode(bytes, format) {
  if (format === "hex") return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  if (format === "base64url") {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  throw new Error(`playground: no ${format} encoding`);
}

const wrap = (bytes) => ({ toString: (format) => encode(bytes, format) });

export function createHash(algorithm) {
  if (algorithm !== "sha256") throw new Error(`playground: no ${algorithm}`);
  let data = "";
  return {
    update(value) { data += value; return this; },
    digest: (format) => encode(sha256(enc.encode(data)), format),
  };
}

export function randomBytes(size) {
  return wrap(crypto.getRandomValues(new Uint8Array(size)));
}

// Rejection sampling, so every value is equally likely.
export function randomInt(min, max) {
  if (max === undefined) [min, max] = [0, min];
  const range = max - min;
  const limit = Math.floor(2 ** 32 / range) * range;
  const one = new Uint32Array(1);
  do crypto.getRandomValues(one); while (one[0] >= limit);
  return min + (one[0] % range);
}

export const randomUUID = () => crypto.randomUUID();
